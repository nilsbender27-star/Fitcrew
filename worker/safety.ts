import type { Hono } from "hono";
import type { AppEnv, Env, User } from "./env";
import type { Helpers } from "./features";
import { revokeApple } from "./login";
import { disconnect } from "./strava";

// Was Apple von Apps mit Inhalten anderer Leute verlangt: melden, blockieren, Konto löschen.

/** Alle, die ich blockiert habe oder die mich blockiert haben. */
export async function blockedIds(db: D1Database, me: number): Promise<Set<number>> {
  const { results } = await db
    .prepare("SELECT blocked_id AS id FROM blocks WHERE user_id = ?1 UNION SELECT user_id AS id FROM blocks WHERE blocked_id = ?1")
    .bind(me)
    .all<{ id: number }>();
  return new Set(results.map((r) => r.id));
}

/** Löst alles, was zwei Leute direkt verbindet: Freundschaft, Freigaben, gemeinsame Pläne und Termine. */
export function unfriendStatements(db: D1Database, me: number, other: number): D1PreparedStatement[] {
  const both = (sql: string) => [db.prepare(sql).bind(me, other), db.prepare(sql).bind(other, me)];
  return [
    ...both("DELETE FROM friendships WHERE requester_id = ?1 AND addressee_id = ?2"),
    ...both("DELETE FROM shares WHERE owner_id = ?1 AND viewer_id = ?2"),
    ...both("DELETE FROM plan_members WHERE user_id = ?2 AND plan_id IN (SELECT id FROM plans WHERE owner_id = ?1)"),
    ...both("DELETE FROM meetup_participants WHERE user_id = ?2 AND meetup_id IN (SELECT id FROM meetups WHERE creator_id = ?1)"),
  ];
}

export const isAdmin = (env: Env, u: User) => !!env.ADMIN_EMAIL && u.email === env.ADMIN_EMAIL.toLowerCase();

export function registerSafety(app: Hono<AppEnv>, h: Pick<Helpers, "HttpError" | "body" | "str" | "push" | "visibleOwners">) {
  const { HttpError, body, str, push, visibleOwners } = h;

  app.get("/blocks", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT u.id, u.name FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? ORDER BY u.name")
      .bind(c.get("user").id)
      .all();
    return c.json({ blocked: results });
  });

  app.post("/blocks/:id", async (c) => {
    const me = c.get("user").id;
    const other = Number(c.req.param("id"));
    const db = c.env.DB;
    if (other === me) throw new HttpError(400, "Dich selbst kannst du nicht blockieren");
    if (!(await db.prepare("SELECT id FROM users WHERE id = ?").bind(other).first())) throw new HttpError(404, "Person nicht gefunden");
    const both = (sql: string) => [db.prepare(sql).bind(me, other), db.prepare(sql).bind(other, me)];
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)").bind(me, other),
      ...unfriendStatements(db, me, other),
      // Auch aus den eigenen gemeinsamen Kalendern und Challenges der jeweils anderen Person raus
      ...both("UPDATE meetups SET calendar_id = NULL WHERE creator_id = ?2 AND calendar_id IN (SELECT id FROM calendars WHERE owner_id = ?1)"),
      ...both("DELETE FROM calendar_members WHERE user_id = ?2 AND calendar_id IN (SELECT id FROM calendars WHERE owner_id = ?1)"),
      ...both("DELETE FROM friend_challenge_members WHERE user_id = ?2 AND challenge_id IN (SELECT id FROM friend_challenges WHERE creator_id = ?1)"),
    ]);
    return c.json({ ok: true });
  });

  app.delete("/blocks/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?").bind(c.get("user").id, Number(c.req.param("id"))).run();
    return c.json({ ok: true });
  });

  app.post("/reports", async (c) => {
    const b = await body(c);
    const me = c.get("user");
    const db = c.env.DB;
    const id = Number(b.id);
    const reason = str(b.reason, "Grund", 500, false);
    // Melden kann man nur, was man auch sieht
    const owners = await visibleOwners(db, me.id, "activities");
    let target: { user_id: number; content: string } | null = null;
    if (b.kind === "comment") {
      const r = await db.prepare("SELECT c.user_id, c.text AS content, a.user_id AS owner FROM comments c JOIN activities a ON a.id = c.activity_id WHERE c.id = ?")
        .bind(id).first<{ user_id: number; content: string; owner: number }>();
      if (r && owners.includes(r.owner)) target = r;
    } else if (b.kind === "activity") {
      const r = await db.prepare("SELECT user_id, title AS content FROM activities WHERE id = ? AND owner_only = 0").bind(id).first<{ user_id: number; content: string }>();
      if (r && owners.includes(r.user_id)) target = r;
    } else if (b.kind === "user") {
      const r = await db.prepare("SELECT id AS user_id, name AS content FROM users WHERE id = ?1 AND EXISTS (SELECT 1 FROM friendships WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1))")
        .bind(id, me.id).first<{ user_id: number; content: string }>();
      target = r;
    } else throw new HttpError(400, "Art der Meldung ist ungültig");
    if (!target) throw new HttpError(404, "Inhalt nicht gefunden");
    if (target.user_id === me.id) throw new HttpError(400, "Das ist von dir selbst");
    await db.prepare(
      `INSERT INTO reports (reporter_id, target_user_id, kind, ref_id, content, reason) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (reporter_id, kind, ref_id) DO UPDATE SET content = excluded.content, reason = excluded.reason, resolved_at = NULL`,
    ).bind(me.id, target.user_id, b.kind, id, target.content, reason).run();
    if (c.env.ADMIN_EMAIL) {
      const admin = await db.prepare("SELECT id FROM users WHERE email = ?").bind(c.env.ADMIN_EMAIL.toLowerCase()).first<{ id: number }>();
      if (admin) push(c, admin.id, { title: "Neue Meldung", body: "In FitCrew wurde ein Inhalt gemeldet", url: "/#profile", tag: "report" });
    }
    return c.json({ ok: true });
  });

  app.get("/reports", async (c) => {
    if (!isAdmin(c.env, c.get("user"))) throw new HttpError(403, "Nur für den Betreiber");
    const { results } = await c.env.DB.prepare(
      `SELECT r.id, r.kind, r.content, r.reason, r.created_at AS createdAt, t.name AS target, p.name AS reporter
       FROM reports r JOIN users t ON t.id = r.target_user_id JOIN users p ON p.id = r.reporter_id WHERE r.resolved_at IS NULL ORDER BY r.created_at LIMIT 100`,
    ).all();
    return c.json({ reports: results });
  });

  /** Meldung abschließen, auf Wunsch mit Löschen des Kommentars oder der Aktivität. */
  app.post("/reports/:id/resolve", async (c) => {
    if (!isAdmin(c.env, c.get("user"))) throw new HttpError(403, "Nur für den Betreiber");
    const db = c.env.DB;
    const b = await body(c);
    const r = await db.prepare("SELECT * FROM reports WHERE id = ?").bind(Number(c.req.param("id"))).first<{ kind: string; ref_id: number }>();
    if (!r) throw new HttpError(404, "Meldung nicht gefunden");
    const stmts = [db.prepare("UPDATE reports SET resolved_at = datetime('now') WHERE kind = ? AND ref_id = ?").bind(r.kind, r.ref_id)];
    if (b.remove && r.kind === "comment") stmts.push(db.prepare("DELETE FROM comments WHERE id = ?").bind(r.ref_id));
    if (b.remove && r.kind === "activity") stmts.push(db.prepare("DELETE FROM activities WHERE id = ?").bind(r.ref_id));
    await db.batch(stmts);
    return c.json({ ok: true });
  });

  /** Konto endgültig löschen. Alle Tabellen hängen per ON DELETE CASCADE an users. */
  app.delete("/me", async (c) => {
    const b = await body(c);
    if (b.confirm !== "LÖSCHEN") throw new HttpError(400, "Bitte LÖSCHEN eintippen");
    const u = c.get("user");
    await disconnect(c.env, u); // widerruft auch den Zugriff bei Strava
    await revokeApple(c.env, u);
    await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id).run();
    return c.json({ ok: true });
  });
}
