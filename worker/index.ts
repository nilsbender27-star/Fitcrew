import { Hono } from "hono";
import {
  SHARE_CATEGORIES, SHARE_DEFAULTS, activeDays, addDays, badges, bestEfforts, coachSuggestion, isoDate, leaderboard,
  addMonths, monthOverview, monthStart, periodStats, weekOverview, recovery, simplifyRoute, streak, sumBy, weekStart,
  type ActivityLite, type DailyMetrics, type SessionLite, type ShareCategory,
} from "../shared/logic";
import { requireUser } from "./auth";
import { encrypt } from "./crypto";
import type { AppEnv, Env, User } from "./env";
import { GarminError, backfillUser, exchangeKey, syncAll, syncUser } from "./garmin";
import { isPushEndpoint, notifyUser, pushEnabled, type PushMessage } from "./push";
import { checkinOf, hourly, registerFeatures, sendReminders, settingsOf } from "./features";
import { checkinHint, combineRecovery } from "../shared/checkin";
import { backupStatus, backupStep } from "./backup";
import { createSeries, extendSeries, type SeriesRow } from "./series";
import { FREQ_LABEL, SERIES_FREQS, dayDiff, type SeriesFreq } from "../shared/series";
import { StravaError, authorizeUrl, backfillStrava, connect as connectStrava, disconnect as disconnectStrava, stravaEnabled, syncStravaAll, syncStravaUser } from "./strava";
import { hookStatements, newHookToken, parseHookBody, sha256Hex } from "./healthHook";
import { LIBRARY, pausedBy } from "../shared/library";
import { calendarScope, memberCalendars, scopeWhere } from "./calendars";
import { DEFAULT_DURATION, canonicalName, localParts } from "../shared/features";
import { togetherSlots, type PersonDay } from "../shared/together";

const app = new Hono<AppEnv>().basePath("/api");
export const REMINDER_CRON = "*/15 * * * *";
// Der Kurzbefehl für Apple Health meldet sich mit seinem geheimen Link an, nicht über Cloudflare Access.
const HOOK_PREFIX = "/api/hook/";
app.use("*", (c, next) => (c.req.path.startsWith(HOOK_PREFIX) ? next() : requireUser(c, next)));

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  if (err instanceof StravaError) {
    console.error("Strava:", err.message, err.status ?? "");
    return c.json({ error: err.message }, 502);
  }
  if (err instanceof GarminError) {
    console.error("Garmin:", err.message, err.status ?? "");
    return c.json({ error: err.message }, 502);
  }
  console.error(err);
  return c.json({ error: "Serverfehler" }, 500);
});

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const today = () => isoDate(new Date());
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown, field: string, max = 200, required = true): string | null {
  if (v == null || v === "") {
    if (required) throw new HttpError(400, `${field} fehlt`);
    return null;
  }
  if (typeof v !== "string") throw new HttpError(400, `${field} ist ungültig`);
  const t = v.trim();
  if (required && !t) throw new HttpError(400, `${field} fehlt`);
  return t.slice(0, max);
}
function date(v: unknown, field = "Datum"): string {
  if (typeof v !== "string" || !DATE_RE.test(v)) throw new HttpError(400, `${field} ist ungültig`);
  return v;
}
function numIn(v: unknown, field: string, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${field} ist ungültig`);
  return n;
}
async function body(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, "Ungültige Anfrage");
  }
}

// ---------- Sichtbarkeit ----------

async function friendIds(db: D1Database, userId: number): Promise<number[]> {
  const { results } = await db
    .prepare(
      `SELECT CASE WHEN requester_id = ?1 THEN addressee_id ELSE requester_id END AS id
       FROM friendships WHERE status = 'accepted' AND (requester_id = ?1 OR addressee_id = ?1)`,
    )
    .bind(userId)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

/** Ob `viewer` die Kategorie von `owner` sehen darf. */
async function canSee(db: D1Database, ownerId: number, viewerId: number, cat: ShareCategory): Promise<boolean> {
  if (ownerId === viewerId) return true;
  const friends = await friendIds(db, viewerId);
  if (!friends.includes(ownerId)) return false;
  const row = await db
    .prepare("SELECT allowed FROM shares WHERE owner_id = ? AND viewer_id = ? AND category = ?")
    .bind(ownerId, viewerId, cat)
    .first<{ allowed: number }>();
  return row ? !!row.allowed : SHARE_DEFAULTS[cat];
}

/** Alle Nutzer, deren Kategorie `viewer` sehen darf (inkl. sich selbst). */
async function visibleOwners(db: D1Database, viewerId: number, cat: ShareCategory): Promise<number[]> {
  const friends = await friendIds(db, viewerId);
  if (!friends.length) return [viewerId];
  const { results } = await db
    .prepare(`SELECT owner_id, allowed FROM shares WHERE viewer_id = ? AND category = ? AND owner_id IN (${friends.map(() => "?").join(",")})`)
    .bind(viewerId, cat, ...friends)
    .all<{ owner_id: number; allowed: number }>();
  const explicit = new Map(results.map((r) => [r.owner_id, !!r.allowed]));
  return [viewerId, ...friends.filter((f) => explicit.get(f) ?? SHARE_DEFAULTS[cat])];
}

const inList = (ids: number[]) => ids.map(() => "?").join(",");

async function usersById(db: D1Database, ids: number[]): Promise<Map<number, { id: number; name: string }>> {
  if (!ids.length) return new Map();
  const { results } = await db.prepare(`SELECT id, name FROM users WHERE id IN (${inList(ids)})`).bind(...ids).all<{ id: number; name: string }>();
  return new Map(results.map((u) => [u.id, u]));
}

// ---------- Ich ----------

app.get("/me", (c) => {
  const u = c.get("user");
  return c.json({
    id: u.id,
    email: u.email,
    name: u.name,
    inviteCode: u.invite_code,
    garmin: { connected: !!u.garmin_key_enc, lastSync: u.garmin_last_sync, lastError: u.garmin_last_error },
    strava: { available: stravaEnabled(c.env), connected: !!u.strava_refresh_enc, lastSync: u.strava_last_sync, lastError: u.strava_last_error },
    healthHook: { active: !!u.health_hook_hash, last: u.health_hook_last },
  });
});

// ---------- Strava ----------
// Verbinden per OAuth: /api/strava/connect leitet zu Strava, Strava springt zu /api/strava/callback zurück.
// Beide Aufrufe laufen hinter Cloudflare Access, die Person ist also bekannt. state schützt vor untergeschobenen Codes.

const stravaRedirect = (c: { req: { url: string } }) => new URL(c.req.url).origin + "/api/strava/callback";

app.get("/strava/connect", async (c) => {
  if (!stravaEnabled(c.env)) throw new HttpError(400, "Strava ist auf diesem Server nicht eingerichtet");
  const state = crypto.randomUUID();
  await c.env.DB.prepare("UPDATE users SET strava_state = ? WHERE id = ?").bind(state, c.get("user").id).run();
  return c.redirect(authorizeUrl(c.env, stravaRedirect(c), state));
});

app.get("/strava/callback", async (c) => {
  const u = c.get("user");
  const back = (result: string) => c.redirect(`/?strava=${result}#profile`);
  const code = c.req.query("code");
  const scope = c.req.query("scope") ?? "";
  if (c.req.query("error") || !code) return back("abgebrochen");
  if (!u.strava_state || c.req.query("state") !== u.strava_state) return back("ungueltig");
  if (!/activity:read/.test(scope)) return back("ohne-aktivitaeten");
  try {
    await connectStrava(c.env, u.id, code);
    const fresh = (await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(u.id).first<User>())!;
    await syncStravaUser(c.env, fresh, 30).catch((e) => console.warn("Strava erster Sync", e));
    features.recordsLater(c);
    return back("ok");
  } catch (e) {
    console.error("Strava connect", e);
    return back("fehler");
  }
});

app.post("/me/strava/sync", async (c) => {
  const u = c.get("user");
  if (!u.strava_refresh_enc) throw new HttpError(400, "Strava ist nicht verbunden");
  const r = await syncStravaUser(c.env, u, 7);
  features.recordsLater(c);
  return c.json(r);
});

app.post("/me/strava/backfill", async (c) => {
  const u = c.get("user");
  if (!u.strava_refresh_enc) throw new HttpError(400, "Strava ist nicht verbunden");
  const b = await body(c);
  const r = await backfillStrava(c.env, u, typeof b.page === "number" ? b.page : 1);
  if (r.next === null) {
    await c.env.DB.prepare("UPDATE users SET strava_last_sync = datetime('now'), strava_last_error = NULL WHERE id = ?").bind(u.id).run();
    features.recordsLater(c);
  }
  return c.json(r);
});

app.delete("/me/strava", async (c) => {
  await disconnectStrava(c.env, c.get("user"));
  return c.json({ ok: true });
});

// ---------- Apple Health per Kurzbefehl ----------

/** Neuen geheimen Link erzeugen. Der alte hört sofort auf zu gehen. Der Link wird nur dieses eine Mal gezeigt. */
app.post("/me/health-hook", async (c) => {
  const token = newHookToken();
  await c.env.DB.prepare("UPDATE users SET health_hook_hash = ?, health_hook_last = NULL WHERE id = ?").bind(await sha256Hex(token), c.get("user").id).run();
  return c.json({ url: `${new URL(c.req.url).origin}${HOOK_PREFIX}health/${token}` });
});

app.delete("/me/health-hook", async (c) => {
  await c.env.DB.prepare("UPDATE users SET health_hook_hash = NULL, health_hook_last = NULL WHERE id = ?").bind(c.get("user").id).run();
  return c.json({ ok: true });
});

app.post("/hook/health/:token", async (c) => {
  const token = c.req.param("token");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return c.json({ error: "Link ungültig" }, 404);
  const u = await c.env.DB.prepare("SELECT * FROM users WHERE health_hook_hash = ?").bind(await sha256Hex(token)).first<User>();
  if (!u) return c.json({ error: "Link ungültig oder ersetzt" }, 404);
  const b = await body(c);
  const tz = (await settingsOf(c.env.DB, u.id)).tz;
  const day = parseHookBody(b, tz);
  if (day.date > addDays(today(), 1) || day.date < addDays(today(), -400)) throw new HttpError(400, "Datum ist ungültig");
  await c.env.DB.batch(hookStatements(c.env.DB, u.id, !!u.garmin_key_enc, day));
  c.set("user", u);
  features.recordsLater(c);
  const got = [day.steps != null && `${day.steps} Schritte`, day.restingHr != null && `Ruhepuls ${day.restingHr}`,
    day.sleepS != null && `${Math.round(day.sleepS / 360) / 10} h Schlaf`.replace(".", ","), day.weightKg != null && `${String(day.weightKg).replace(".", ",")} kg`,
    day.bodyFatPct != null && `${String(day.bodyFatPct).replace(".", ",")} % Fett`].filter(Boolean);
  // Diesen Text zeigt der Kurzbefehl an, wenn man ihn von Hand startet.
  return c.json({ ok: true, date: day.date, saved: got, text: got.length ? `FitCrew: ${got.join(", ")} für ${day.date} gespeichert` : "FitCrew: keine Werte erkannt" });
});

app.patch("/me", async (c) => {
  const b = await body(c);
  const name = str(b.name, "Name", 40)!;
  await c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, c.get("user").id).run();
  return c.json({ ok: true });
});

app.put("/me/garmin", async (c) => {
  const b = await body(c);
  const key = str(b.apiKey, "Garmin-Schlüssel", 2000)!;
  const u = c.get("user");
  const { token, exp } = await exchangeKey(c.env, key); // prüft den Schlüssel sofort
  await c.env.DB.prepare("UPDATE users SET garmin_key_enc = ?, garmin_token_enc = ?, garmin_token_exp = ?, garmin_last_error = NULL WHERE id = ?")
    .bind(await encrypt(c.env.ENCRYPTION_KEY, key), await encrypt(c.env.ENCRYPTION_KEY, token), exp, u.id)
    .run();
  const fresh = (await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(u.id).first<User>())!;
  const result = await syncUser(c.env, fresh, 7).catch((e) => ({ error: String(e?.message ?? e) }));
  return c.json({ ok: true, sync: result });
});

app.delete("/me/garmin", async (c) => {
  await c.env.DB.prepare("UPDATE users SET garmin_key_enc = NULL, garmin_token_enc = NULL, garmin_token_exp = NULL WHERE id = ?")
    .bind(c.get("user").id)
    .run();
  return c.json({ ok: true });
});

app.post("/me/garmin/sync", async (c) => {
  const u = c.get("user");
  if (!u.garmin_key_enc) throw new HttpError(400, "Garmin ist nicht verbunden");
  return c.json(await syncUser(c.env, u, 3));
});

app.post("/me/garmin/backfill", async (c) => {
  const u = c.get("user");
  if (!u.garmin_key_enc) throw new HttpError(400, "Garmin ist nicht verbunden");
  const b = await body(c);
  const kind = b.kind === "days" ? "days" : "activities";
  const cursor = typeof b.cursor === "number" || typeof b.cursor === "string" ? b.cursor : null;
  const r = await backfillUser(c.env, u, kind, cursor);
  if (r.next === null) await c.env.DB.prepare("UPDATE users SET garmin_last_sync = datetime('now'), garmin_last_error = NULL WHERE id = ?").bind(u.id).run();
  return c.json(r);
});

// ---------- Push-Mitteilungen ----------

/** Schickt die Mitteilung im Hintergrund, die Antwort an die App wartet nicht darauf. */
function push(c: { env: Env; req: { url: string }; executionCtx: { waitUntil(p: Promise<unknown>): void } }, userId: number, msg: PushMessage) {
  if (!pushEnabled(c.env)) return;
  c.executionCtx.waitUntil(notifyUser(c.env, userId, msg, new URL(c.req.url).origin).catch((e) => console.warn(e)));
}

app.get("/push", async (c) => {
  return c.json({ enabled: pushEnabled(c.env), publicKey: pushEnabled(c.env) ? c.env.VAPID_PUBLIC_KEY : null });
});

app.post("/push/subscribe", async (c) => {
  if (!pushEnabled(c.env)) throw new HttpError(400, "Push ist auf dem Server nicht eingerichtet");
  const b = await body(c);
  const endpoint = str(b.endpoint, "Endpoint", 1000)!;
  if (!isPushEndpoint(endpoint)) throw new HttpError(400, "Unbekannter Push-Dienst");
  const keys = (b.keys ?? {}) as Record<string, unknown>;
  const p256dh = str(keys.p256dh, "Schlüssel", 200)!;
  const auth = str(keys.auth, "Schlüssel", 100)!;
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  )
    .bind(endpoint, c.get("user").id, p256dh, auth)
    .run();
  return c.json({ ok: true });
});

app.post("/push/unsubscribe", async (c) => {
  const b = await body(c);
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(str(b.endpoint, "Endpoint", 1000), c.get("user").id).run();
  return c.json({ ok: true });
});

app.post("/push/test", async (c) => {
  if (!pushEnabled(c.env)) throw new HttpError(400, "Push ist auf dem Server nicht eingerichtet");
  const sent = await notifyUser(c.env, c.get("user").id, { title: "FitCrew", body: "Mitteilungen funktionieren 💪", url: "/#profile", tag: "test" }, new URL(c.req.url).origin);
  if (!sent) throw new HttpError(502, "Keine Mitteilung zugestellt");
  return c.json({ ok: true, sent });
});

// ---------- Freunde ----------

app.get("/friends", async (c) => {
  const u = c.get("user");
  const db = c.env.DB;
  const { results } = await db
    .prepare(
      `SELECT f.id AS fid, f.status, f.requester_id, u.id, u.name, u.garmin_key_enc IS NOT NULL AS garmin
       FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = ?1 THEN f.addressee_id ELSE f.requester_id END
       WHERE f.requester_id = ?1 OR f.addressee_id = ?1`,
    )
    .bind(u.id)
    .all<{ fid: number; status: string; requester_id: number; id: number; name: string; garmin: number }>();
  const { results: shares } = await db
    .prepare("SELECT viewer_id, category, allowed FROM shares WHERE owner_id = ?")
    .bind(u.id)
    .all<{ viewer_id: number; category: ShareCategory; allowed: number }>();
  const shareMap = (viewer: number) =>
    Object.fromEntries(
      SHARE_CATEGORIES.map((cat) => {
        const r = shares.find((s) => s.viewer_id === viewer && s.category === cat);
        return [cat, r ? !!r.allowed : SHARE_DEFAULTS[cat]];
      }),
    );
  return c.json({
    inviteCode: u.invite_code,
    friends: results.filter((r) => r.status === "accepted").map((r) => ({ id: r.id, name: r.name, garmin: !!r.garmin, shares: shareMap(r.id) })),
    incoming: results.filter((r) => r.status === "pending" && r.requester_id !== u.id).map((r) => ({ id: r.id, name: r.name })),
    outgoing: results.filter((r) => r.status === "pending" && r.requester_id === u.id).map((r) => ({ id: r.id, name: r.name })),
  });
});

app.post("/friends/request", async (c) => {
  const b = await body(c);
  const code = str(b.code, "Code", 20)!.toUpperCase();
  const u = c.get("user");
  const other = await c.env.DB.prepare("SELECT id, name FROM users WHERE invite_code = ?").bind(code).first<{ id: number; name: string }>();
  if (!other) throw new HttpError(404, "Diesen Code gibt es nicht");
  if (other.id === u.id) throw new HttpError(400, "Das ist dein eigener Code");
  const existing = await c.env.DB.prepare(
    "SELECT * FROM friendships WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1)",
  )
    .bind(u.id, other.id)
    .first<{ id: number; status: string; requester_id: number }>();
  if (existing) {
    // Hat die andere Person schon angefragt, gilt die eigene Anfrage als Annahme.
    if (existing.status === "pending" && existing.requester_id === other.id) {
      await c.env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE id = ?").bind(existing.id).run();
      push(c, other.id, { title: "Neuer Freund", body: `${u.name} und du seid jetzt befreundet`, url: "/#friends", tag: "friends" });
      return c.json({ ok: true, status: "accepted", name: other.name });
    }
    return c.json({ ok: true, status: existing.status, name: other.name });
  }
  await c.env.DB.prepare("INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')").bind(u.id, other.id).run();
  push(c, other.id, { title: "Freundschaftsanfrage", body: `${u.name} möchte mit dir trainieren`, url: "/#friends", tag: "friends" });
  return c.json({ ok: true, status: "pending", name: other.name });
});

app.post("/friends/:id/accept", async (c) => {
  const other = Number(c.req.param("id"));
  const r = await c.env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'")
    .bind(other, c.get("user").id)
    .run();
  if (!r.meta.changes) throw new HttpError(404, "Keine offene Anfrage");
  push(c, other, { title: "Anfrage angenommen", body: `${c.get("user").name} hat deine Anfrage angenommen`, url: "/#friends", tag: "friends" });
  return c.json({ ok: true });
});

app.delete("/friends/:id", async (c) => {
  const other = Number(c.req.param("id"));
  const me = c.get("user").id;
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM friendships WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1)").bind(me, other),
    c.env.DB.prepare("DELETE FROM shares WHERE (owner_id = ?1 AND viewer_id = ?2) OR (owner_id = ?2 AND viewer_id = ?1)").bind(me, other),
    c.env.DB.prepare("DELETE FROM plan_members WHERE user_id = ?2 AND plan_id IN (SELECT id FROM plans WHERE owner_id = ?1)").bind(me, other),
    c.env.DB.prepare("DELETE FROM plan_members WHERE user_id = ?1 AND plan_id IN (SELECT id FROM plans WHERE owner_id = ?2)").bind(me, other),
    c.env.DB.prepare("DELETE FROM meetup_participants WHERE user_id = ?2 AND meetup_id IN (SELECT id FROM meetups WHERE creator_id = ?1)").bind(me, other),
    c.env.DB.prepare("DELETE FROM meetup_participants WHERE user_id = ?1 AND meetup_id IN (SELECT id FROM meetups WHERE creator_id = ?2)").bind(me, other),
  ]);
  return c.json({ ok: true });
});

app.put("/friends/:id/shares", async (c) => {
  const other = Number(c.req.param("id"));
  const b = await body(c);
  const cat = b.category as ShareCategory;
  if (!SHARE_CATEGORIES.includes(cat)) throw new HttpError(400, "Kategorie ist ungültig");
  const me = c.get("user").id;
  if (!(await friendIds(c.env.DB, me)).includes(other)) throw new HttpError(404, "Nicht befreundet");
  await c.env.DB.prepare(
    "INSERT INTO shares (owner_id, viewer_id, category, allowed) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id, viewer_id, category) DO UPDATE SET allowed = excluded.allowed",
  )
    .bind(me, other, cat, b.allowed ? 1 : 0)
    .run();
  return c.json({ ok: true });
});

// ---------- Feed, Reaktionen, Kommentare ----------

type ActivityRow = ActivityLite & {
  id: number; source: string; title: string; device: string | null; avg_hr: number | null; calories: number | null; route: string | null;
  external_id: string | null; owner_only: number;
};

app.get("/feed", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const owners = await visibleOwners(db, me, "activities");
  // Neueste zuerst, ohne Zeitgrenze. „Mehr laden“ in der App erhöht limit.
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 20, 1), 200);
  const { results: rows } = await db
    .prepare(`SELECT * FROM activities WHERE user_id IN (${inList(owners)}) AND (owner_only = 0 OR user_id = ?) ORDER BY start_time DESC LIMIT ?`)
    .bind(...owners, me, limit + 1)
    .all<ActivityRow>();
  const hasMore = rows.length > limit;
  const acts = rows.slice(0, limit);
  const ids = acts.map((a) => a.id);
  const users = await usersById(db, owners);
  let reactions: { activity_id: number; user_id: number; kind: string }[] = [];
  let comments: { id: number; activity_id: number; user_id: number; text: string; created_at: string }[] = [];
  if (ids.length) {
    reactions = (await db.prepare(`SELECT * FROM reactions WHERE activity_id IN (${inList(ids)})`).bind(...ids).all<(typeof reactions)[number]>()).results;
    comments = (await db.prepare(`SELECT * FROM comments WHERE activity_id IN (${inList(ids)}) ORDER BY created_at`).bind(...ids).all<(typeof comments)[number]>()).results;
  }
  const commenterIds = [...new Set(comments.map((x) => x.user_id))].filter((id) => !users.has(id));
  const more = await usersById(db, commenterIds);
  const nameOf = (id: number) => users.get(id)?.name ?? more.get(id)?.name ?? "Jemand";

  // Wochenrückblick: letzte volle Woche (Mo bis So)
  const lastWeekStart = addDays(weekStart(today()), -7);
  const lastWeekEnd = addDays(lastWeekStart, 6);
  const { results: weekActs } = await db
    .prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id IN (${inList(owners)}) AND start_time >= ? AND start_time < ? AND owner_only = 0`)
    .bind(...owners, lastWeekStart, addDays(lastWeekEnd, 1))
    .all<ActivityLite>();
  const km = sumBy(weekActs, lastWeekStart, lastWeekEnd, "distance_m");
  const hm = sumBy(weekActs, lastWeekStart, lastWeekEnd, "elevation_gain_m");
  const totalKm = [...km.values()].reduce((a, b) => a + b, 0) / 1000;
  const topKm = leaderboard(owners, km)[0];
  const topHm = leaderboard(owners, hm)[0];

  return c.json({
    recap: weekActs.length
      ? {
          from: lastWeekStart,
          to: lastWeekEnd,
          totalKm: Math.round(totalKm),
          count: weekActs.length,
          topKm: topKm && topKm.value > 0 ? { name: nameOf(topKm.user_id), km: Math.round(topKm.value / 1000) } : null,
          topHm: topHm && topHm.value > 0 ? { name: nameOf(topHm.user_id), hm: Math.round(topHm.value) } : null,
        }
      : null,
    more: hasMore,
    activities: acts.map((a) => ({
      id: a.id,
      user: { id: a.user_id, name: nameOf(a.user_id) },
      mine: a.user_id === me,
      source: a.source,
      type: a.type,
      title: a.title,
      device: a.device,
      ownerOnly: !!a.owner_only,
      stravaUrl: a.external_id?.startsWith("sv:") ? `https://www.strava.com/activities/${a.external_id.slice(3)}` : null,
      startTime: a.start_time,
      durationS: a.duration_s,
      distanceM: a.distance_m,
      elevationM: a.elevation_gain_m,
      avgHr: a.avg_hr,
      route: a.route ? JSON.parse(a.route) : null,
      reactions: ["kudos", "strong", "respect"].map((kind) => ({
        kind,
        count: reactions.filter((r) => r.activity_id === a.id && r.kind === kind).length,
        mine: reactions.some((r) => r.activity_id === a.id && r.kind === kind && r.user_id === me),
      })),
      comments: comments.filter((x) => x.activity_id === a.id).map((x) => ({ id: x.id, name: nameOf(x.user_id), mine: x.user_id === me, text: x.text })),
    })),
  });
});

async function visibleActivity(c: { env: Env; get: (k: "user") => User }, id: number): Promise<ActivityRow> {
  const a = await c.env.DB.prepare("SELECT * FROM activities WHERE id = ?").bind(id).first<ActivityRow>();
  const me = c.get("user").id;
  if (!a || (a.owner_only && a.user_id !== me) || !(await canSee(c.env.DB, a.user_id, me, "activities"))) throw new HttpError(404, "Aktivität nicht gefunden");
  return a;
}

app.post("/activities", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const type = str(b.type, "Art", 20)!;
  if (!["run", "ride", "swim", "strength", "walk", "hike", "other"].includes(type)) throw new HttpError(400, "Art ist ungültig");
  const start = new Date(String(b.startTime));
  if (isNaN(start.getTime())) throw new HttpError(400, "Startzeit ist ungültig");
  let route: string | null = null;
  if (Array.isArray(b.route) && b.route.length > 1) {
    const pts = (b.route as unknown[])
      .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && typeof p[0] === "number" && typeof p[1] === "number")
      .map(([la, lo]) => [la, lo] as [number, number]);
    route = JSON.stringify(simplifyRoute(pts, 200));
  }
  const source = b.source === "upload" ? "upload" : "manual";
  const res = await c.env.DB.prepare(
    `INSERT INTO activities (user_id, source, external_id, type, title, device, start_time, duration_s, distance_m, elevation_gain_m, avg_hr, route)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(
      me, source, crypto.randomUUID(), type, str(b.title, "Titel", 120)!, str(b.device, "Gerät", 60, false),
      start.toISOString(),
      b.durationS == null ? null : Math.round(numIn(b.durationS, "Dauer", 0, 7 * 86400)),
      b.distanceM == null ? null : numIn(b.distanceM, "Distanz", 0, 2_000_000),
      b.elevationM == null ? null : numIn(b.elevationM, "Höhenmeter", 0, 20_000),
      b.avgHr == null ? null : Math.round(numIn(b.avgHr, "Puls", 20, 250)),
      route,
    )
    .first<{ id: number }>();
  features.recordsLater(c);
  return c.json({ id: res!.id });
});

app.delete("/activities/:id", async (c) => {
  const r = await c.env.DB.prepare("DELETE FROM activities WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
  if (!r.meta.changes) throw new HttpError(404, "Aktivität nicht gefunden");
  return c.json({ ok: true });
});

app.post("/activities/:id/reactions", async (c) => {
  const a = await visibleActivity(c, Number(c.req.param("id")));
  const b = await body(c);
  const kind = String(b.kind);
  if (!["kudos", "strong", "respect"].includes(kind)) throw new HttpError(400, "Reaktion ist ungültig");
  const me = c.get("user").id;
  const del = await c.env.DB.prepare("DELETE FROM reactions WHERE activity_id = ? AND user_id = ? AND kind = ?").bind(a.id, me, kind).run();
  if (!del.meta.changes) {
    await c.env.DB.prepare("INSERT INTO reactions (activity_id, user_id, kind) VALUES (?, ?, ?)").bind(a.id, me, kind).run();
    if (a.user_id !== me) {
      const what = { kudos: "gibt dir Kudos", strong: "findet stark", respect: "zollt Respekt für" }[kind];
      push(c, a.user_id, { title: "FitCrew", body: `${c.get("user").name} ${what} „${a.title}“`, url: "/#feed", tag: `act-${a.id}` });
    }
  }
  return c.json({ ok: true, on: !del.meta.changes });
});

app.post("/activities/:id/comments", async (c) => {
  const a = await visibleActivity(c, Number(c.req.param("id")));
  const b = await body(c);
  const text = str(b.text, "Kommentar", 500)!;
  const u = c.get("user");
  await c.env.DB.prepare("INSERT INTO comments (activity_id, user_id, text) VALUES (?, ?, ?)").bind(a.id, u.id, text).run();
  if (a.user_id !== u.id) {
    push(c, a.user_id, { title: `${u.name} zu „${a.title}“`, body: text.length > 120 ? text.slice(0, 119) + "…" : text, url: "/#feed", tag: `act-${a.id}` });
  }
  return c.json({ ok: true });
});

app.delete("/comments/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM comments WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
  return c.json({ ok: true });
});

// ---------- Garmin-Werte, Schlaf, Erholung ----------

async function metricsFor(db: D1Database, userId: number, days: number): Promise<DailyMetrics[]> {
  const { results } = await db
    .prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? ORDER BY date")
    .bind(userId, addDays(today(), -(days - 1)))
    .all<DailyMetrics>();
  return results;
}

app.get("/health", async (c) => {
  const me = c.get("user").id;
  const metrics = await metricsFor(c.env.DB, me, 56);
  const latest = metrics.length ? metrics[metrics.length - 1] : null;
  const hrvHist = metrics.slice(-15, -1).map((m) => m.hrv_avg ?? 0);
  const { results: acts } = await c.env.DB.prepare("SELECT start_time, distance_m, type FROM activities WHERE user_id = ? AND type = 'run' AND start_time >= ?")
    .bind(me, addDays(weekStart(today()), -49))
    .all<{ start_time: string; distance_m: number | null }>();
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = addDays(weekStart(today()), -7 * (7 - i));
    const to = addDays(from, 6);
    return { from, km: Math.round(acts.filter((a) => a.start_time.slice(0, 10) >= from && a.start_time.slice(0, 10) <= to).reduce((s, a) => s + (a.distance_m ?? 0), 0) / 100) / 10 };
  });
  return c.json({ latest, recovery: recovery(latest, hrvHist, metrics.slice(-15, -1).map((m) => m.resting_hr ?? 0)), nights: metrics.slice(-7), weeks });
});

// Monatsüberblick: Summen, Durchschnitte und Vergleich zum Vormonat, dazu ein Halbjahresverlauf
app.get("/health/month", async (c) => {
  const me = c.get("user").id;
  const t = today();
  const q = c.req.query("m");
  const month = q && /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : t.slice(0, 7);
  if (month > t.slice(0, 7)) throw new HttpError(400, "Monat liegt in der Zukunft");
  const histFrom = addMonths(month, -5) + "-01";
  const end = addMonths(month, 1) + "-01";
  const [{ results: acts }, { results: metrics }] = await Promise.all([
    c.env.DB.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m, calories FROM activities WHERE user_id = ? AND start_time >= ? AND start_time < ?")
      .bind(me, histFrom, end)
      .all<ActivityLite & { calories: number | null }>(),
    c.env.DB.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? AND date < ? ORDER BY date")
      .bind(me, histFrom, end)
      .all<DailyMetrics>(),
  ]);
  const overview = monthOverview(month, t, acts, metrics);
  const history = Array.from({ length: 6 }, (_, i) => {
    const m = addMonths(month, i - 5);
    const s = periodStats(m + "-01", addDays(addMonths(m, 1) + "-01", -1), acts, metrics);
    return { month: m, distance_m: s.activities.distance_m, count: s.activities.count, sleep_s: s.sleep.avg_s, steps: s.steps.avg };
  });
  return c.json({ ...overview, history, firstMonth: (await c.env.DB.prepare("SELECT MIN(m) AS m FROM (SELECT MIN(substr(start_time, 1, 7)) AS m FROM activities WHERE user_id = ? UNION ALL SELECT MIN(substr(date, 1, 7)) FROM daily_metrics WHERE user_id = ?)").bind(me, me).first<{ m: string | null }>())?.m ?? null });
});

// Wochenüberblick: wie der Monatsüberblick, Woche Mo bis So, dazu 8 Wochen Verlauf
app.get("/health/week", async (c) => {
  const me = c.get("user").id;
  const t = today();
  const q = c.req.query("w");
  const week = weekStart(q && DATE_RE.test(q) && !isNaN(Date.parse(q)) ? q : t);
  if (week > weekStart(t)) throw new HttpError(400, "Woche liegt in der Zukunft");
  const histFrom = addDays(week, -7 * 7);
  const end = addDays(week, 7);
  const [{ results: acts }, { results: metrics }] = await Promise.all([
    c.env.DB.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m, calories FROM activities WHERE user_id = ? AND start_time >= ? AND start_time < ?")
      .bind(me, histFrom, end)
      .all<ActivityLite & { calories: number | null }>(),
    c.env.DB.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? AND date < ? ORDER BY date")
      .bind(me, histFrom, end)
      .all<DailyMetrics>(),
  ]);
  const overview = weekOverview(week, t, acts, metrics);
  const history = Array.from({ length: 8 }, (_, i) => {
    const w = addDays(week, -7 * (7 - i));
    const s = periodStats(w, addDays(w, 6), acts, metrics);
    return { from: w, distance_m: s.activities.distance_m, count: s.activities.count, sleep_s: s.sleep.avg_s, steps: s.steps.avg };
  });
  const first = await c.env.DB.prepare("SELECT MIN(d) AS d FROM (SELECT MIN(substr(start_time, 1, 10)) AS d FROM activities WHERE user_id = ? UNION ALL SELECT MIN(date) FROM daily_metrics WHERE user_id = ?)").bind(me, me).first<{ d: string | null }>();
  return c.json({ ...overview, history, firstWeek: first?.d ? weekStart(first.d) : null });
});

// ---------- Profil eines Freundes ----------

app.get("/users/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const me = c.get("user").id;
  const db = c.env.DB;
  if (id !== me && !(await friendIds(db, me)).includes(id)) throw new HttpError(404, "Nicht gefunden");
  const u = await db.prepare("SELECT id, name, garmin_key_enc IS NOT NULL AS garmin FROM users WHERE id = ?").bind(id).first<{ id: number; name: string; garmin: number }>();
  const see = Object.fromEntries(await Promise.all(SHARE_CATEGORIES.map(async (cat) => [cat, await canSee(db, id, me, cat)] as const)));
  const year = today().slice(0, 4);
  const out: Record<string, unknown> = { id, name: u!.name, garmin: !!u!.garmin, visible: see };
  if (see.activities) {
    const { results: acts } = await db.prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ?${id === me ? "" : " AND owner_only = 0"}`).bind(id).all<ActivityLite>();
    const metrics = see.garmin || see.sleep ? await metricsFor(db, id, 365) : [];
    const yearActs = acts.filter((a) => a.start_time.startsWith(year));
    out.stats = {
      yearKm: Math.round(yearActs.reduce((s, a) => s + (a.distance_m ?? 0), 0) / 1000),
      yearCount: yearActs.length,
      streak: streak(activeDays(acts, metrics), today()),
    };
    out.best = bestEfforts(acts);
    out.badges = badges(acts, metrics);
  }
  if (see.garmin || see.sleep) {
    const m = await metricsFor(db, id, 15);
    const latest = m.length ? m[m.length - 1] : null;
    out.health = {
      recovery: see.garmin ? recovery(latest, m.slice(0, -1).map((x) => x.hrv_avg ?? 0), m.slice(0, -1).map((x) => x.resting_hr ?? 0)) : null,
      latest: latest && {
        date: latest.date,
        ...(see.garmin ? { steps: latest.steps, resting_hr: latest.resting_hr, body_battery_high: latest.body_battery_high, hrv_avg: latest.hrv_avg } : {}),
        ...(see.sleep ? { sleep_s: latest.sleep_s, sleep_score: latest.sleep_score } : {}),
      },
    };
  }
  if (see.plan) {
    const ws = weekStart(today());
    out.sessions = (await db.prepare("SELECT id, date, kind, title, detail, done FROM sessions WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date").bind(id, ws, addDays(ws, 6)).all()).results;
  }
  if (see.strength) {
    out.exercises = (await db.prepare("SELECT date, name, sets, reps, weight_kg, done_sets FROM exercises WHERE user_id = ? AND date >= ? ORDER BY date DESC LIMIT 20").bind(id, addDays(today(), -14)).all()).results;
  }
  return c.json(out);
});

// ---------- Plan, Einheiten, Coach ----------

app.get("/plan", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const ws = weekStart(c.req.query("week") && DATE_RE.test(c.req.query("week")!) ? c.req.query("week")! : today());
  const we = addDays(ws, 6);
  const { results: sessions } = await db
    .prepare("SELECT * FROM sessions WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, id")
    .bind(me, ws, we)
    .all<SessionLite & { plan_id: number | null; coach_note: string | null }>();
  const { results: plans } = await db
    .prepare(
      `SELECT p.* FROM plans p WHERE p.owner_id = ?1
       UNION SELECT p.* FROM plans p JOIN plan_members m ON m.plan_id = p.id WHERE m.user_id = ?1 ORDER BY id DESC`,
    )
    .bind(me)
    .all<{ id: number; owner_id: number; title: string; goal: string | null; goal_date: string | null }>();
  const planOut = [];
  for (const p of plans) {
    const { results: members } = await db
      .prepare(`SELECT u.id, u.name FROM users u WHERE u.id = ?1 OR u.id IN (SELECT user_id FROM plan_members WHERE plan_id = ?2)`)
      .bind(p.owner_id, p.id)
      .all<{ id: number; name: string }>();
    const { results: prog } = await db
      .prepare("SELECT user_id, COUNT(*) AS total, SUM(done) AS done FROM sessions WHERE plan_id = ? AND date >= ? AND date <= ? GROUP BY user_id")
      .bind(p.id, ws, we)
      .all<{ user_id: number; total: number; done: number }>();
    planOut.push({
      ...p,
      mine: p.owner_id === me,
      members: members.map((m) => {
        const pr = prog.find((x) => x.user_id === m.id);
        return { id: m.id, name: m.name, done: pr?.done ?? 0, total: pr?.total ?? 0 };
      }),
    });
  }
  const metrics = await metricsFor(db, me, 15);
  const coach = coachSuggestion(today(), metrics, sessions, metrics.slice(0, -1).map((m) => m.hrv_avg ?? 0));
  // Erholungs-Hinweis für heute aus Schlaf, Ruhepuls, HRV, Body Battery und Stress
  const latest = metrics.at(-1)?.date === today() ? metrics.at(-1)! : null;
  const ci = await checkinOf(db, me, today());
  const rec = combineRecovery(recovery(latest, metrics.slice(0, -1).map((m) => m.hrv_avg ?? 0), metrics.slice(0, -1).map((m) => m.resting_hr ?? 0)), ci);
  const hint = latest || ci ? { ...checkinHint(rec, ci, sessions.filter((s) => s.date === today())), score: rec.score } : null;
  return c.json({ weekStart: ws, sessions, plans: planOut, coach, hint });
});

function sessionTime(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !TIME_RE.test(v)) throw new HttpError(400, "Uhrzeit ist ungültig");
  return v;
}

app.post("/sessions", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  let planId: number | null = null;
  if (b.planId != null) {
    planId = Number(b.planId);
    const ok = await c.env.DB.prepare("SELECT 1 FROM plans WHERE id = ?1 AND (owner_id = ?2 OR id IN (SELECT plan_id FROM plan_members WHERE user_id = ?2))").bind(planId, me).first();
    if (!ok) throw new HttpError(404, "Plan nicht gefunden");
  }
  const r = await c.env.DB.prepare("INSERT INTO sessions (user_id, plan_id, date, kind, title, detail, time, duration_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(me, planId, date(b.date), str(b.kind, "Art", 20), str(b.title, "Titel", 120), str(b.detail, "Details", 300, false),
      sessionTime(b.time), b.durationMin == null || b.durationMin === "" ? null : Math.round(numIn(b.durationMin, "Dauer", 5, 600)))
    .first<{ id: number }>();
  return c.json({ id: r!.id });
});

app.patch("/sessions/:id", async (c) => {
  const b = await body(c);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("done" in b) (sets.push("done = ?"), vals.push(b.done ? 1 : 0));
  if ("title" in b) (sets.push("title = ?"), vals.push(str(b.title, "Titel", 120)));
  if ("detail" in b) (sets.push("detail = ?"), vals.push(str(b.detail, "Details", 300, false)));
  if ("date" in b) (sets.push("date = ?"), vals.push(date(b.date)));
  if ("kind" in b) (sets.push("kind = ?"), vals.push(str(b.kind, "Art", 20)));
  if ("time" in b) (sets.push("time = ?"), vals.push(sessionTime(b.time)));
  if ("durationMin" in b) (sets.push("duration_min = ?"), vals.push(b.durationMin == null || b.durationMin === "" ? null : Math.round(numIn(b.durationMin, "Dauer", 5, 600))));
  if ("note" in b) (sets.push("note = ?"), vals.push(str(b.note, "Notiz", 2000, false)));
  if (!sets.length) throw new HttpError(400, "Nichts zu ändern");
  const r = await c.env.DB.prepare(`UPDATE sessions SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).bind(...vals, Number(c.req.param("id")), c.get("user").id).run();
  if (!r.meta.changes) throw new HttpError(404, "Einheit nicht gefunden");
  return c.json({ ok: true });
});

app.delete("/sessions/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
  return c.json({ ok: true });
});

app.post("/coach/apply", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const ws = weekStart(today());
  const { results: sessions } = await db.prepare("SELECT * FROM sessions WHERE user_id = ? AND date >= ? AND date <= ?").bind(me, ws, addDays(ws, 13)).all<SessionLite & { plan_id: number | null }>();
  const metrics = await metricsFor(db, me, 15);
  const s = coachSuggestion(today(), metrics, sessions, metrics.slice(0, -1).map((m) => m.hrv_avg ?? 0));
  if (!s) throw new HttpError(409, "Gerade gibt es keinen Vorschlag");
  const planId = sessions.find((x) => x.id === s.sessionId)?.plan_id ?? null;
  await db.batch([
    db.prepare("UPDATE sessions SET date = ?, coach_note = 'vom Coach verschoben' WHERE id = ? AND user_id = ?").bind(s.moveTo, s.sessionId, me),
    db.prepare("INSERT INTO sessions (user_id, plan_id, date, kind, title, detail, coach_note) VALUES (?, ?, ?, ?, ?, ?, 'vom Coach eingefügt')")
      .bind(me, planId, s.easy.date, s.easy.kind, s.easy.title, s.easy.detail),
  ]);
  return c.json({ ok: true });
});

app.post("/plans", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const members = Array.isArray(b.memberIds) ? (b.memberIds as unknown[]).map(Number) : [];
  const friends = await friendIds(c.env.DB, me);
  if (members.some((m) => !friends.includes(m))) throw new HttpError(400, "Nur Freunde können mitmachen");
  const p = await c.env.DB.prepare("INSERT INTO plans (owner_id, title, goal, goal_date) VALUES (?, ?, ?, ?) RETURNING id")
    .bind(me, str(b.title, "Titel", 120), str(b.goal, "Ziel", 200, false), b.goalDate ? date(b.goalDate, "Zieldatum") : null)
    .first<{ id: number }>();
  if (members.length) await c.env.DB.batch(members.map((m) => c.env.DB.prepare("INSERT INTO plan_members (plan_id, user_id) VALUES (?, ?)").bind(p!.id, m)));
  return c.json({ id: p!.id });
});

app.delete("/plans/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const me = c.get("user").id;
  const r = await c.env.DB.prepare("DELETE FROM plans WHERE id = ? AND owner_id = ?").bind(id, me).run();
  if (!r.meta.changes) await c.env.DB.prepare("DELETE FROM plan_members WHERE plan_id = ? AND user_id = ?").bind(id, me).run();
  return c.json({ ok: true });
});

// ---------- Feste Trainingspläne (Vorlagen) ----------
// Ein Plan speichert Übungen mit Sätzen, Wiederholungen und Gewicht. Starten legt eine Einheit an
// und kopiert die Übungen vorausgefüllt in den Kraft-Log. Ändert man dort Gewicht oder Wiederholungen,
// merkt sich der Plan die neuen Werte fürs nächste Mal.

const TEMPLATE_KINDS = ["strength", "run", "ride", "swim", "mobility"];
type TemplateExercise = { name: string; sets: number; reps: number; weightKg: number };

function templateBody(b: Record<string, unknown>) {
  const kind = str(b.kind ?? "strength", "Art", 20)!;
  if (!TEMPLATE_KINDS.includes(kind)) throw new HttpError(400, "Art ist ungültig");
  const raw = Array.isArray(b.exercises) ? (b.exercises as unknown[]) : [];
  if (raw.length > 30) throw new HttpError(400, "Höchstens 30 Übungen pro Plan");
  const exercises: TemplateExercise[] = raw.map((x) => {
    const e = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return {
      name: str(e.name, "Übung", 80)!,
      sets: Math.round(numIn(e.sets, "Sätze", 1, 30)),
      reps: Math.round(numIn(e.reps, "Wiederholungen", 1, 500)),
      weightKg: numIn(e.weightKg ?? 0, "Gewicht", 0, 1000),
    };
  });
  if (kind === "strength" && !exercises.length) throw new HttpError(400, "Füge mindestens eine Übung hinzu");
  return { name: str(b.name, "Name", 80)!, kind, note: str(b.note, "Notiz", 300, false), exercises };
}

function insertTemplateExercises(db: D1Database, templateId: number, exercises: TemplateExercise[]) {
  return exercises.map((e, i) =>
    db.prepare("INSERT INTO template_exercises (template_id, position, name, sets, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(templateId, i, e.name, e.sets, e.reps, e.weightKg),
  );
}

app.get("/templates", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const [{ results: templates }, { results: exercises }] = await Promise.all([
    db.prepare("SELECT id, name, kind, note, last_used FROM templates WHERE user_id = ? ORDER BY COALESCE(last_used, '') DESC, id DESC").bind(me).all<{ id: number }>(),
    db.prepare("SELECT e.template_id, e.name, e.sets, e.reps, e.weight_kg FROM template_exercises e JOIN templates t ON t.id = e.template_id WHERE t.user_id = ? ORDER BY e.template_id, e.position")
      .bind(me).all<{ template_id: number; name: string; sets: number; reps: number; weight_kg: number }>(),
  ]);
  return c.json({
    templates: templates.map((t) => ({
      ...t,
      exercises: exercises.filter((e) => e.template_id === t.id).map((e) => ({ name: e.name, sets: e.sets, reps: e.reps, weightKg: e.weight_kg })),
    })),
  });
});

app.post("/templates", async (c) => {
  const t = templateBody(await body(c));
  const db = c.env.DB;
  const r = await db.prepare("INSERT INTO templates (user_id, name, kind, note) VALUES (?, ?, ?, ?) RETURNING id")
    .bind(c.get("user").id, t.name, t.kind, t.note).first<{ id: number }>();
  if (t.exercises.length) await db.batch(insertTemplateExercises(db, r!.id, t.exercises));
  return c.json({ id: r!.id });
});

app.put("/templates/:id", async (c) => {
  const t = templateBody(await body(c));
  const id = Number(c.req.param("id"));
  const db = c.env.DB;
  const r = await db.prepare("UPDATE templates SET name = ?, kind = ?, note = ? WHERE id = ? AND user_id = ?").bind(t.name, t.kind, t.note, id, c.get("user").id).run();
  if (!r.meta.changes) throw new HttpError(404, "Plan nicht gefunden");
  await db.batch([db.prepare("DELETE FROM template_exercises WHERE template_id = ?").bind(id), ...insertTemplateExercises(db, id, t.exercises)]);
  return c.json({ ok: true });
});

app.delete("/templates/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM templates WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
  return c.json({ ok: true });
});

app.post("/templates/:id/start", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const id = Number(c.req.param("id"));
  const d = b.date == null ? today() : date(b.date);
  const db = c.env.DB;
  const t = await db.prepare("SELECT id, name, kind, note FROM templates WHERE id = ? AND user_id = ?").bind(id, me)
    .first<{ id: number; name: string; kind: string; note: string | null }>();
  if (!t) throw new HttpError(404, "Plan nicht gefunden");
  // Schon an diesem Tag gestartet: dieselbe Einheit weiterführen statt doppelt anlegen
  const existing = await db.prepare("SELECT id, (SELECT COUNT(*) FROM exercises WHERE session_id = sessions.id) AS n FROM sessions WHERE user_id = ? AND template_id = ? AND date = ?").bind(me, id, d)
    .first<{ id: number; n: number }>();
  const { results: allEx } = await db.prepare("SELECT name, sets, reps, weight_kg FROM template_exercises WHERE template_id = ? ORDER BY position").bind(id)
    .all<{ name: string; sets: number; reps: number; weight_kg: number }>();
  // Übungen, die wegen einer Verletzung pausieren, kommen nicht in den Kraft-Log
  const { results: inj } = await db.prepare("SELECT area, exercises FROM injuries WHERE user_id = ? AND end_date IS NULL").bind(me).all<{ area: string; exercises: string }>();
  const injuries = inj.map((i) => ({ area: i.area, exercises: JSON.parse(i.exercises) as string[] }));
  const ex = allEx.filter((e) => !pausedBy(e.name, injuries));
  const skipped = allEx.filter((e) => pausedBy(e.name, injuries)).map((e) => e.name);
  // Schon eingeplant (z. B. vom Plan-Generator), aber noch ohne Übungen: jetzt befüllen
  if (existing && existing.n === 0 && ex.length) {
    await db.batch(ex.map((e) => db.prepare("INSERT INTO exercises (user_id, session_id, date, name, sets, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(me, existing.id, d, e.name, e.sets, e.reps, e.weight_kg)));
  }
  if (existing) return c.json({ sessionId: existing.id, date: d, kind: t.kind, existing: existing.n > 0, skipped });
  const detail = ex.length ? `${ex.length} Übung${ex.length === 1 ? "" : "en"}` + (t.note ? ` · ${t.note}` : "") : t.note;
  const s = await db.prepare("INSERT INTO sessions (user_id, date, kind, title, detail, template_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(me, d, t.kind, t.name, detail?.slice(0, 300) ?? null, id).first<{ id: number }>();
  await db.batch([
    db.prepare("UPDATE templates SET last_used = ? WHERE id = ? AND (last_used IS NULL OR last_used < ?)").bind(d, id, d),
    ...ex.map((e) =>
      db.prepare("INSERT INTO exercises (user_id, session_id, date, name, sets, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(me, s!.id, d, e.name, e.sets, e.reps, e.weight_kg),
    ),
  ]);
  return c.json({ sessionId: s!.id, date: d, kind: t.kind, existing: false, skipped });
});

// ---------- Kalender ----------
// Termine liegen in der Tabelle meetups.
//   ohne Kalender (calendar_id NULL): mein eigener Kalender, sehen nur ich und wen ich zum Termin einlade
//   mit Kalender: gemeinsamer Kalender, alle Mitglieder sehen den Termin und können mitmachen
// Freunde sehen Termine nicht mehr automatisch. In einen gemeinsamen Kalender kommt man nur per Einladung.
// Eingeladene sehen einen Termin immer ganz.

const MEETUP_KINDS = ["run", "strength", "ride", "swim", "mobility", "walk", "hike", "appointment", "work", "social", "other"];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

type MeetupRow = {
  id: number; creator_id: number; date: string; time: string | null; end_time: string | null; kind: string; title: string;
  place: string | null; note: string | null; calendar_id: number | null; series_id: number | null;
};
type PartRow = { meetup_id: number; user_id: number; status: "invited" | "yes" | "no" };
type CalRow = { id: number; owner_id: number; name: string };

function time(v: unknown, field = "Uhrzeit"): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !TIME_RE.test(v)) throw new HttpError(400, `${field} ist ungültig`);
  return v;
}

/** Prüft Uhrzeiten eines Termins: Ende nur mit Start und nach dem Start. */
function timeRange(start: string | null, end: string | null): [string | null, string | null] {
  if (!start) return [null, null];
  if (end && toMin(end) <= toMin(start)) throw new HttpError(400, "Das Ende muss nach dem Beginn liegen");
  return [start, end];
}

async function participantsOf(db: D1Database, ids: number[]): Promise<PartRow[]> {
  if (!ids.length) return [];
  return (await db.prepare(`SELECT meetup_id, user_id, status FROM meetup_participants WHERE meetup_id IN (${inList(ids)})`).bind(...ids).all<PartRow>()).results;
}

/** Darf `me` den Termin sehen: angelegt, eingeladen oder Mitglied im Kalender des Termins. */
function canSeeMeetup(m: MeetupRow, me: number, memberOf: number[], parts: PartRow[]): boolean {
  return m.creator_id === me || parts.some((p) => p.meetup_id === m.id && p.user_id === me) || (m.calendar_id != null && memberOf.includes(m.calendar_id));
}

function meetupOut(
  m: MeetupRow, me: number, memberOf: number[], parts: PartRow[], names: Map<number, { name: string }>, cals: Map<number, string>,
  series: Map<number, Pick<SeriesRow, "freq" | "until">> = new Map(),
) {
  const mineParts = parts.filter((p) => p.meetup_id === m.id && p.user_id !== m.creator_id);
  const myStatus = m.creator_id === me ? "yes" : mineParts.find((p) => p.user_id === me)?.status ?? null;
  const inCal = m.calendar_id != null && memberOf.includes(m.calendar_id);
  return {
    type: "event" as const, id: m.id, ownerId: m.creator_id, owner: names.get(m.creator_id)?.name ?? "?", date: m.date, start: m.time, end: m.end_time,
    mine: m.creator_id === me, busy: false,
    title: m.title, kind: m.kind, place: m.place, note: m.note,
    calendarId: m.calendar_id, calendarName: m.calendar_id != null ? cals.get(m.calendar_id) ?? null : null,
    seriesId: m.series_id, repeat: m.series_id != null ? series.get(m.series_id)?.freq ?? null : null,
    repeatUntil: m.series_id != null ? series.get(m.series_id)?.until ?? null : null,
    myStatus,
    canJoin: m.creator_id !== me && (inCal || myStatus !== null),
    participants: [
      { id: m.creator_id, name: names.get(m.creator_id)?.name ?? "?", status: "yes" },
      ...mineParts.map((p) => ({ id: p.user_id, name: names.get(p.user_id)?.name ?? "?", status: p.status })),
    ],
    others: 0,
  };
}

type SessionCal = { id: number; user_id: number; date: string; kind: string; title: string; detail: string | null; done: number; time: string | null; duration_min: number | null };

const sessionEnd = (t: string, min: number) => {
  const e = Math.min(toMin(t) + min, 23 * 60 + 59);
  return `${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`;
};

async function seriesInfo(db: D1Database, rows: { series_id: number | null }[]): Promise<Map<number, Pick<SeriesRow, "freq" | "until">>> {
  const ids = [...new Set(rows.flatMap((r) => (r.series_id != null ? [r.series_id] : [])))];
  if (!ids.length) return new Map();
  const { results } = await db.prepare(`SELECT id, freq, until FROM meetup_series WHERE id IN (${inList(ids)})`).bind(...ids).all<{ id: number; freq: SeriesFreq; until: string | null }>();
  return new Map(results.map((r) => [r.id, r]));
}

async function calendarNames(db: D1Database, ids: number[]): Promise<Map<number, string>> {
  const u = [...new Set(ids)];
  if (!u.length) return new Map();
  const { results } = await db.prepare(`SELECT id, name FROM calendars WHERE id IN (${inList(u)})`).bind(...u).all<{ id: number; name: string }>();
  return new Map(results.map((r) => [r.id, r.name]));
}

/** Termine und Trainingseinheiten im gewählten Kalender: ?cal=all (Standard), me oder eine Kalender-ID. */
app.get("/calendar", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const from = date(c.req.query("from") ?? today(), "Von");
  const to = date(c.req.query("to") ?? addDays(from, 41), "Bis");
  if (to < from || to > addDays(from, 62)) throw new HttpError(400, "Zeitraum ist zu lang");
  const scope = await calendarScope(db, me, c.req.query("cal"));
  const where = scopeWhere(scope, me, 3);
  const { results: rows } = await db
    .prepare(`SELECT * FROM meetups m WHERE m.date >= ?1 AND m.date <= ?2 AND ${where.sql} ORDER BY m.date, COALESCE(m.time, '00:00'), m.id LIMIT 500`)
    .bind(from, to, ...where.args)
    .all<MeetupRow>();
  const parts = await participantsOf(db, rows.map((m) => m.id));
  // Trainingseinheiten: meine immer, die der anderen Mitglieder, wenn sie mir ihren Plan zeigen
  const planOk = new Set(await visibleOwners(db, me, "plan"));
  const sessionOwners = [me, ...scope.members.filter((id) => planOk.has(id))];
  const { results: sessions } = await db
    .prepare(`SELECT id, user_id, date, kind, title, detail, done, time, duration_min FROM sessions WHERE user_id IN (${inList(sessionOwners)}) AND date >= ? AND date <= ? AND kind != 'rest' ORDER BY date, id`)
    .bind(...sessionOwners, from, to)
    .all<SessionCal>();
  const people = [me, ...scope.members];
  const names = await usersById(db, [...new Set([...people, ...rows.map((m) => m.creator_id), ...parts.map((p) => p.user_id)])]);
  const cals = await calendarNames(db, rows.flatMap((m) => (m.calendar_id != null ? [m.calendar_id] : [])));
  const series = await seriesInfo(db, rows);
  const events = rows.filter((m) => canSeeMeetup(m, me, scope.memberOf, parts)).map((m) => meetupOut(m, me, scope.memberOf, parts, names, cals, series));
  const extra = [...new Set(events.map((e) => e.ownerId))].filter((id) => !people.includes(id));
  return c.json({
    from,
    to,
    people: [...people, ...extra].map((id) => ({ id, name: names.get(id)?.name ?? "?", me: id === me })),
    items: [
      ...events,
      ...sessions.map((s) => ({
        type: "session" as const, id: s.id, ownerId: s.user_id, owner: names.get(s.user_id)?.name ?? "?", date: s.date,
        start: s.time,
        end: s.time ? sessionEnd(s.time, s.duration_min ?? 60) : null,
        title: s.title, kind: s.kind, note: s.detail, done: !!s.done, mine: s.user_id === me, busy: false,
      })),
    ],
  });
});

/** Wen ich zu einem Termin einladen darf: Freunde und Leute aus meinen gemeinsamen Kalendern. */
async function invitable(db: D1Database, me: number): Promise<number[]> {
  const friends = await friendIds(db, me);
  const { results } = await db
    .prepare("SELECT DISTINCT user_id FROM calendar_members WHERE status = 'member' AND user_id != ?1 AND calendar_id IN (SELECT calendar_id FROM calendar_members WHERE user_id = ?1 AND status = 'member')")
    .bind(me)
    .all<{ user_id: number }>();
  return [...new Set([...friends, ...results.map((r) => r.user_id)])];
}

async function inviteList(db: D1Database, me: number, raw: unknown): Promise<number[]> {
  if (!Array.isArray(raw)) return [];
  const ids = [...new Set(raw.map(Number))].filter((id) => id !== me);
  if (!ids.length) return [];
  const ok = await invitable(db, me);
  if (ids.some((id) => !ok.includes(id))) throw new HttpError(400, "Einladen kannst du nur Freunde und Leute aus deinen Kalendern");
  return ids;
}

/**
 * Gemeinsame Einheit vorschlagen: freie Zeiten in den nächsten Tagen, in denen ich und die Gewählten können.
 * ?with=2,5&days=7&duration=60. Geht nur mit Leuten, die ich auch einladen darf. Zurück kommen nur die
 * gemeinsamen freien Zeiten, nie Termine oder Pläne der anderen.
 */
app.get("/together", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const others = [...new Set((c.req.query("with") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== me))].slice(0, 5);
  if (!others.length) throw new HttpError(400, "Wähle mindestens eine Person");
  const ok = await invitable(db, me);
  if (others.some((id) => !ok.includes(id))) throw new HttpError(403, "Das geht nur mit Freunden und Leuten aus deinen Kalendern");
  const days = Math.round(numIn(c.req.query("days") ?? 7, "Tage", 1, 14));
  const duration = Math.round(numIn(c.req.query("duration") ?? 60, "Dauer", 15, 240));
  const people = [me, ...others];
  const settings = await Promise.all(people.map((id) => settingsOf(db, id)));
  const local = localParts(new Date(), settings[0].tz);
  const from = local.date;
  const to = addDays(from, days - 1);
  const [{ results: events }, { results: sessions }] = await Promise.all([
    db.prepare(
      `SELECT DISTINCT m.id, m.date, m.time, m.end_time, p.uid FROM meetups m
       JOIN (SELECT id AS mid, creator_id AS uid FROM meetups UNION SELECT meetup_id, user_id FROM meetup_participants WHERE status = 'yes') p ON p.mid = m.id
       WHERE m.date >= ? AND m.date <= ? AND m.time IS NOT NULL AND p.uid IN (${inList(people)})`,
    ).bind(from, to, ...people).all<{ id: number; date: string; time: string; end_time: string | null; uid: number }>(),
    db.prepare(`SELECT user_id, date, time, duration_min, kind FROM sessions WHERE user_id IN (${inList(people)}) AND date >= ? AND date <= ? AND time IS NOT NULL AND kind != 'rest' AND done = 0`)
      .bind(...people, from, to).all<{ user_id: number; date: string; time: string; duration_min: number | null; kind: string }>(),
  ]);
  const plan = Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    return {
      date,
      now: i === 0 ? local.minutes : null,
      people: people.map((id, k): PersonDay => ({
        start: toMin(settings[k].day_start),
        end: toMin(settings[k].day_end),
        prefer: settings[k].prefer,
        busy: [
          ...events.filter((e) => e.uid === id && e.date === date).map((e) => ({ start: toMin(e.time), end: e.end_time ? toMin(e.end_time) : toMin(e.time) + 60, title: "" })),
          ...sessions.filter((x) => x.user_id === id && x.date === date)
            .map((x) => ({ start: toMin(x.time), end: toMin(x.time) + (x.duration_min ?? DEFAULT_DURATION[x.kind] ?? 60), title: "" })),
        ],
      })),
    };
  });
  const names = await usersById(db, others);
  return c.json({ from, to, duration, with: others.map((id) => ({ id, name: names.get(id)?.name ?? "?" })), slots: togetherSlots(plan, duration) });
});

/** Kalender-ID aus der Anfrage: null = eigener Kalender, sonst muss ich Mitglied sein. */
async function calendarParam(db: D1Database, me: number, v: unknown): Promise<number | null> {
  if (v == null || v === "" || v === "me") return null;
  const id = Number(v);
  if (!(await memberCalendars(db, me)).includes(id)) throw new HttpError(403, "In diesem Kalender bist du nicht dabei");
  return id;
}

/** Wiederholung aus der Anfrage: { repeat: "weekly" | "biweekly" | "monthly", repeatUntil?: "YYYY-MM-DD" } */
function repeatParam(v: unknown, first: string, untilRaw: unknown): { freq: SeriesFreq; until: string | null } | null {
  if (v == null || v === "" || v === "none") return null;
  if (!SERIES_FREQS.includes(v as SeriesFreq)) throw new HttpError(400, "Wiederholung ist ungültig");
  const until = untilRaw == null || untilRaw === "" ? null : date(untilRaw, "Ende der Wiederholung");
  if (until && until < first) throw new HttpError(400, "Die Wiederholung endet vor dem ersten Termin");
  return { freq: v as SeriesFreq, until };
}

app.post("/meetups", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const db = c.env.DB;
  const d = date(b.date);
  if (d < addDays(today(), -1)) throw new HttpError(400, "Der Termin liegt in der Vergangenheit");
  const [start, end] = timeRange(time(b.time), time(b.endTime, "Ende"));
  const calendarId = await calendarParam(db, me, b.calendarId);
  const invite = await inviteList(db, me, b.inviteIds);
  const kind = MEETUP_KINDS.includes(String(b.kind)) ? String(b.kind) : "other";
  const title = str(b.title, "Titel", 120)!;
  const t = { time: start, end_time: end, kind, title, place: str(b.place, "Ort", 120, false), note: str(b.note, "Notiz", 300, false), calendar_id: calendarId };
  const repeat = repeatParam(b.repeat, d, b.repeatUntil);
  let id: number;
  let count = 1;
  if (repeat) {
    const r = await createSeries(db, me, d, repeat.freq, repeat.until, t, invite, today());
    id = r.firstId;
    count = r.count;
  } else {
    const m = await db.prepare("INSERT INTO meetups (creator_id, date, time, end_time, kind, title, place, note, visibility, calendar_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'private', ?) RETURNING id")
      .bind(me, d, t.time, t.end_time, t.kind, t.title, t.place, t.note, t.calendar_id)
      .first<{ id: number }>();
    id = m!.id;
    if (invite.length) await db.batch(invite.map((u) => db.prepare("INSERT INTO meetup_participants (meetup_id, user_id, status) VALUES (?, ?, 'invited')").bind(id, u)));
  }
  const when = repeat
    ? `${FREQ_LABEL[repeat.freq]} ab ${new Date(d + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "numeric" })}`
    : "am " + new Date(d + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "numeric" });
  for (const u of invite) push(c, u, { title: `${c.get("user").name} lädt dich ein`, body: `${title.slice(0, 80)} ${when}${start ? `, ${start} Uhr` : ""}`, url: "/#cal", tag: `m-${id}` });
  return c.json({ id, count });
});

app.patch("/meetups/:id", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const db = c.env.DB;
  const m = await db.prepare("SELECT * FROM meetups WHERE id = ? AND creator_id = ?").bind(Number(c.req.param("id")), me).first<MeetupRow>();
  if (!m) throw new HttpError(404, "Nur wer den Termin angelegt hat, kann ihn ändern");
  const [start, end] = timeRange("time" in b ? time(b.time) : m.time, "endTime" in b ? time(b.endTime, "Ende") : "time" in b ? null : m.end_time);
  const calendarId = "calendarId" in b ? await calendarParam(db, me, b.calendarId) : m.calendar_id;
  const newDate = "date" in b ? date(b.date) : m.date;
  const fields = {
    kind: "kind" in b ? (MEETUP_KINDS.includes(String(b.kind)) ? String(b.kind) : "other") : m.kind,
    title: "title" in b ? str(b.title, "Titel", 120) : m.title,
    place: "place" in b ? str(b.place, "Ort", 120, false) : m.place,
    note: "note" in b ? str(b.note, "Notiz", 300, false) : m.note,
  };
  const invite = "inviteIds" in b ? await inviteList(db, me, b.inviteIds) : null;
  // Bei einer Reihe: nur dieser Termin oder dieser und alle folgenden (Tag wird um gleich viele Tage verschoben)
  const following = b.scope === "following" && m.series_id != null;
  const targets = following
    ? (await db.prepare("SELECT id, date FROM meetups WHERE series_id = ? AND date >= ? AND creator_id = ? ORDER BY date").bind(m.series_id, m.date, me).all<{ id: number; date: string }>()).results
    : [{ id: m.id, date: m.date }];
  const shift = dayDiff(m.date, newDate);
  const stmts: D1PreparedStatement[] = [];
  for (const x of targets) {
    stmts.push(db.prepare("UPDATE meetups SET date = ?, time = ?, end_time = ?, kind = ?, title = ?, place = ?, note = ?, calendar_id = ? WHERE id = ?").bind(
      addDays(x.date, shift), start, end, fields.kind, fields.title, fields.place, fields.note, calendarId, x.id,
    ));
    if (invite) {
      // Offene Einladungen werden ersetzt, wer schon zu- oder abgesagt hat, bleibt.
      stmts.push(db.prepare(`DELETE FROM meetup_participants WHERE meetup_id = ? AND status = 'invited'${invite.length ? ` AND user_id NOT IN (${inList(invite)})` : ""}`).bind(x.id, ...invite));
      for (const id of invite) stmts.push(db.prepare("INSERT OR IGNORE INTO meetup_participants (meetup_id, user_id, status) VALUES (?, ?, 'invited')").bind(x.id, id));
    }
  }
  if (following) {
    const s = await db.prepare("SELECT * FROM meetup_series WHERE id = ?").bind(m.series_id).first<SeriesRow>();
    if (s) {
      // Ab hier zählt die Reihe vom neuen Tag aus. Ein neues Ende löscht Termine danach.
      const until = "repeatUntil" in b ? (b.repeatUntil ? date(b.repeatUntil, "Ende der Wiederholung") : null) : s.until ? addDays(s.until, shift) : null;
      if (until && until < newDate) throw new HttpError(400, "Die Wiederholung endet vor diesem Termin");
      stmts.push(db.prepare("UPDATE meetup_series SET first_date = ?, until = ?, generated_until = ? WHERE id = ?")
        .bind(newDate, until, addDays(s.generated_until, shift), s.id));
      if (until) stmts.push(db.prepare("DELETE FROM meetups WHERE series_id = ? AND date > ?").bind(s.id, until));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return c.json({ ok: true, changed: targets.length });
});

async function rsvp(db: D1Database, me: number, id: number, status: "yes" | "no") {
  const m = await db.prepare("SELECT * FROM meetups WHERE id = ?").bind(id).first<MeetupRow>();
  const parts = m ? await participantsOf(db, [m.id]) : [];
  const memberOf = await memberCalendars(db, me);
  const invited = parts.some((p) => p.user_id === me);
  if (!m || !canSeeMeetup(m, me, memberOf, parts) || m.creator_id === me) throw new HttpError(404, "Termin nicht gefunden");
  if (!invited && status === "no") return;
  await db.prepare("INSERT INTO meetup_participants (meetup_id, user_id, status) VALUES (?, ?, ?) ON CONFLICT (meetup_id, user_id) DO UPDATE SET status = excluded.status")
    .bind(m.id, me, status)
    .run();
}

/** Zu- oder Absage, mit ?scope=following für diesen und alle folgenden Termine einer Reihe. */
async function rsvpScoped(db: D1Database, me: number, id: number, status: "yes" | "no", scope: string | undefined) {
  await rsvp(db, me, id, status);
  if (scope !== "following") return;
  const m = await db.prepare("SELECT series_id, date FROM meetups WHERE id = ?").bind(id).first<{ series_id: number | null; date: string }>();
  if (m?.series_id == null) return;
  const { results } = await db.prepare("SELECT id FROM meetups WHERE series_id = ? AND date > ?").bind(m.series_id, m.date).all<{ id: number }>();
  for (const r of results) await rsvp(db, me, r.id, status).catch(() => {});
}

app.post("/meetups/:id/join", async (c) => {
  await rsvpScoped(c.env.DB, c.get("user").id, Number(c.req.param("id")), "yes", c.req.query("scope"));
  return c.json({ ok: true });
});

app.delete("/meetups/:id/join", async (c) => {
  await rsvpScoped(c.env.DB, c.get("user").id, Number(c.req.param("id")), "no", c.req.query("scope"));
  return c.json({ ok: true });
});

/** Termin löschen. Bei einer Reihe mit ?scope=following auch alle folgenden, die Reihe endet dann davor. */
app.delete("/meetups/:id", async (c) => {
  const db = c.env.DB;
  const me = c.get("user").id;
  const m = await db.prepare("SELECT * FROM meetups WHERE id = ? AND creator_id = ?").bind(Number(c.req.param("id")), me).first<MeetupRow>();
  if (!m) throw new HttpError(404, "Nur wer den Termin angelegt hat, kann ihn löschen");
  if (c.req.query("scope") === "following" && m.series_id != null) {
    const r = await db.batch([
      db.prepare("DELETE FROM meetups WHERE series_id = ? AND date >= ? AND creator_id = ?").bind(m.series_id, m.date, me),
      db.prepare("UPDATE meetup_series SET until = ? WHERE id = ?").bind(addDays(m.date, -1), m.series_id),
    ]);
    return c.json({ ok: true, deleted: r[0]?.meta?.changes ?? null });
  }
  await db.prepare("DELETE FROM meetups WHERE id = ?").bind(m.id).run();
  return c.json({ ok: true, deleted: 1 });
});

// ---------- Gemeinsame Kalender ----------

/** Meine Kalender mit Mitgliedern, offene Einladungen an mich und wen ich einladen kann. */
app.get("/calendars", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const { results: mine } = await db
    .prepare("SELECT c.id, c.owner_id, c.name, cm.status, cm.invited_by FROM calendars c JOIN calendar_members cm ON cm.calendar_id = c.id WHERE cm.user_id = ? ORDER BY c.created_at, c.id")
    .bind(me)
    .all<CalRow & { status: "invited" | "member"; invited_by: number | null }>();
  const ids = mine.map((r) => r.id);
  const { results: members } = ids.length
    ? await db.prepare(`SELECT calendar_id, user_id, status FROM calendar_members WHERE calendar_id IN (${inList(ids)})`).bind(...ids).all<{ calendar_id: number; user_id: number; status: string }>()
    : { results: [] as { calendar_id: number; user_id: number; status: string }[] };
  const friends = await friendIds(db, me);
  const names = await usersById(db, [...new Set([...members.map((m) => m.user_id), ...mine.flatMap((r) => (r.invited_by ? [r.invited_by] : [])), ...friends])]);
  const name = (id: number) => names.get(id)?.name ?? "?";
  return c.json({
    calendars: mine.filter((r) => r.status === "member").map((r) => ({
      id: r.id, name: r.name, owner: r.owner_id === me, ownerId: r.owner_id, ownerName: name(r.owner_id),
      members: members.filter((m) => m.calendar_id === r.id).map((m) => ({ id: m.user_id, name: name(m.user_id), status: m.status, me: m.user_id === me })),
    })),
    invitations: mine.filter((r) => r.status === "invited").map((r) => ({
      id: r.id, name: r.name, from: name(r.invited_by ?? r.owner_id),
      members: members.filter((m) => m.calendar_id === r.id && m.status === "member").map((m) => name(m.user_id)),
    })),
    friends: friends.map((id) => ({ id, name: name(id) })),
  });
});

async function ownCalendar(db: D1Database, me: number, id: number): Promise<CalRow> {
  const cal = await db.prepare("SELECT id, owner_id, name FROM calendars WHERE id = ?").bind(id).first<CalRow>();
  if (!cal) throw new HttpError(404, "Kalender nicht gefunden");
  if (cal.owner_id !== me) throw new HttpError(403, "Das kann nur, wer den Kalender angelegt hat");
  return cal;
}

/** Leute für einen Kalender: Freunde per ID oder irgendwer per Einladungscode. */
async function calendarInvitees(db: D1Database, me: number, b: Record<string, unknown>): Promise<number[]> {
  const ids = Array.isArray(b.inviteIds) ? [...new Set(b.inviteIds.map(Number))].filter((id) => id !== me) : [];
  if (ids.length) {
    const friends = await friendIds(db, me);
    if (ids.some((id) => !friends.includes(id))) throw new HttpError(400, "Aus der Liste kannst du nur Freunde einladen, alle anderen per Code");
  }
  if (b.code) {
    const code = str(b.code, "Code", 20)!.toUpperCase();
    const u = await db.prepare("SELECT id FROM users WHERE invite_code = ?").bind(code).first<{ id: number }>();
    if (!u) throw new HttpError(404, "Diesen Code gibt es nicht");
    if (u.id === me) throw new HttpError(400, "Das ist dein eigener Code");
    if (!ids.includes(u.id)) ids.push(u.id);
  }
  return ids;
}

async function sendCalendarInvites(c: Parameters<typeof push>[0] & { get(k: "user"): User }, cal: CalRow, ids: number[]) {
  const db = c.env.DB;
  if (!ids.length) return;
  const { results: existing } = await db.prepare(`SELECT user_id FROM calendar_members WHERE calendar_id = ? AND user_id IN (${inList(ids)})`).bind(cal.id, ...ids).all<{ user_id: number }>();
  const fresh = ids.filter((id) => !existing.some((e) => e.user_id === id));
  if (!fresh.length) return;
  await db.batch(fresh.map((id) => db.prepare("INSERT INTO calendar_members (calendar_id, user_id, status, invited_by) VALUES (?, ?, 'invited', ?)").bind(cal.id, id, c.get("user").id)));
  for (const id of fresh) push(c, id, { title: `${c.get("user").name} lädt dich in einen Kalender ein`, body: `„${cal.name}“: In der App unter Kalender annehmen`, url: "/#cal", tag: `cal-${cal.id}` });
}

app.post("/calendars", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const db = c.env.DB;
  const name = str(b.name, "Name", 60)!;
  const invite = await calendarInvitees(db, me, b);
  const cal = await db.prepare("INSERT INTO calendars (owner_id, name) VALUES (?, ?) RETURNING id, owner_id, name").bind(me, name).first<CalRow>();
  await db.prepare("INSERT INTO calendar_members (calendar_id, user_id, status) VALUES (?, ?, 'member')").bind(cal!.id, me).run();
  await sendCalendarInvites(c, cal!, invite);
  return c.json({ id: cal!.id });
});

app.patch("/calendars/:id", async (c) => {
  const b = await body(c);
  const cal = await ownCalendar(c.env.DB, c.get("user").id, Number(c.req.param("id")));
  await c.env.DB.prepare("UPDATE calendars SET name = ? WHERE id = ?").bind(str(b.name, "Name", 60), cal.id).run();
  return c.json({ ok: true });
});

app.post("/calendars/:id/invite", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  const cal = await ownCalendar(c.env.DB, me, Number(c.req.param("id")));
  const ids = await calendarInvitees(c.env.DB, me, b);
  if (!ids.length) throw new HttpError(400, "Wähl jemanden aus oder gib einen Code ein");
  await sendCalendarInvites(c, cal, ids);
  return c.json({ ok: true });
});

/** Einladung annehmen: ab jetzt sehe ich alle Termine im Kalender und die anderen meine darin. */
app.post("/calendars/:id/accept", async (c) => {
  const me = c.get("user");
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const r = await db.prepare("UPDATE calendar_members SET status = 'member' WHERE calendar_id = ? AND user_id = ? AND status = 'invited'").bind(id, me.id).run();
  if (!r.meta.changes) throw new HttpError(404, "Keine offene Einladung");
  const cal = await db.prepare("SELECT id, owner_id, name FROM calendars WHERE id = ?").bind(id).first<CalRow>();
  if (cal) push(c, cal.owner_id, { title: `${me.name} ist dabei`, body: `im Kalender „${cal.name}“`, url: "/#cal", tag: `cal-${cal.id}` });
  return c.json({ ok: true });
});

/** Einladung ablehnen, Kalender verlassen oder (als Besitzer) jemanden entfernen. */
app.delete("/calendars/:id/members/:user", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const id = Number(c.req.param("id"));
  const user = c.req.param("user") === "me" ? me : Number(c.req.param("user"));
  const cal = await db.prepare("SELECT id, owner_id, name FROM calendars WHERE id = ?").bind(id).first<CalRow>();
  if (!cal) throw new HttpError(404, "Kalender nicht gefunden");
  if (user !== me && cal.owner_id !== me) throw new HttpError(403, "Entfernen kann nur, wer den Kalender angelegt hat");
  if (user === cal.owner_id) throw new HttpError(400, "Wer den Kalender angelegt hat, kann ihn nur löschen");
  // Termine der Person aus diesem Kalender wandern in ihren eigenen Kalender
  await db.batch([
    db.prepare("DELETE FROM calendar_members WHERE calendar_id = ? AND user_id = ?").bind(id, user),
    db.prepare("UPDATE meetups SET calendar_id = NULL WHERE calendar_id = ? AND creator_id = ?").bind(id, user),
  ]);
  return c.json({ ok: true });
});

/** Kalender löschen: die Termine darin bleiben im eigenen Kalender der Leute, die sie angelegt haben. */
app.delete("/calendars/:id", async (c) => {
  const cal = await ownCalendar(c.env.DB, c.get("user").id, Number(c.req.param("id")));
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE meetups SET calendar_id = NULL WHERE calendar_id = ?").bind(cal.id),
    c.env.DB.prepare("DELETE FROM calendar_members WHERE calendar_id = ?").bind(cal.id),
    c.env.DB.prepare("DELETE FROM calendars WHERE id = ?").bind(cal.id),
  ]);
  return c.json({ ok: true });
});

// ---------- Kraft-Log ----------

app.get("/exercises", async (c) => {
  const d = c.req.query("date") && DATE_RE.test(c.req.query("date")!) ? c.req.query("date")! : today();
  const { results } = await c.env.DB.prepare("SELECT * FROM exercises WHERE user_id = ? AND date = ? ORDER BY id").bind(c.get("user").id, d).all();
  // Einheiten des Tages mit Übungen, damit der Kraft-Log gestartete Pläne als Block zeigen kann
  const { results: workouts } = await c.env.DB.prepare(
    "SELECT id, title, done, template_id FROM sessions WHERE user_id = ? AND date = ? AND EXISTS (SELECT 1 FROM exercises e WHERE e.session_id = sessions.id) ORDER BY id",
  )
    .bind(c.get("user").id, d)
    .all();
  // Alle bisher eingetragenen Übungen mit den Werten vom letzten Mal, damit der Kraft-Log sie mit einem Tipp wieder anlegt
  const { results: recent } = await c.env.DB.prepare(
    `SELECT name, sets, reps, weight_kg AS last_kg, best_kg, n AS times, date AS last FROM (
       SELECT name, sets, reps, weight_kg, date, MAX(weight_kg) OVER (PARTITION BY name) AS best_kg, COUNT(*) OVER (PARTITION BY name) AS n,
              ROW_NUMBER() OVER (PARTITION BY name ORDER BY date DESC, id DESC) AS rn
       FROM exercises WHERE user_id = ?
     ) WHERE rn = 1 ORDER BY last DESC, times DESC LIMIT 100`,
  )
    .bind(c.get("user").id)
    .all();
  return c.json({ date: d, exercises: results, workouts, recent });
});

app.post("/exercises", async (c) => {
  const b = await body(c);
  const me = c.get("user").id;
  // „bankdrücken“ und „Bankdrücken “ sollen dieselbe Übung sein, sonst zerfällt die Statistik
  const { results: own } = await c.env.DB.prepare("SELECT DISTINCT name FROM exercises WHERE user_id = ?").bind(me).all<{ name: string }>();
  const ownNames = own.map((r) => r.name);
  const name = canonicalName(str(b.name, "Übung", 80)!, [...ownNames, ...LIBRARY.map((e) => e.name)]);
  const r = await c.env.DB.prepare("INSERT INTO exercises (user_id, date, name, sets, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(me, date(b.date), name, Math.round(numIn(b.sets, "Sätze", 1, 30)), Math.round(numIn(b.reps, "Wiederholungen", 1, 500)), numIn(b.weightKg ?? 0, "Gewicht", 0, 1000))
    .first<{ id: number }>();
  return c.json({ id: r!.id, name, isNew: !ownNames.includes(name) });
});

app.patch("/exercises/:id", async (c) => {
  const b = await body(c);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("doneSets" in b) (sets.push("done_sets = ?"), vals.push(Math.round(numIn(b.doneSets, "Sätze", 0, 30))));
  if ("sets" in b) (sets.push("sets = ?"), vals.push(Math.round(numIn(b.sets, "Sätze", 1, 30))));
  if ("reps" in b) (sets.push("reps = ?"), vals.push(Math.round(numIn(b.reps, "Wiederholungen", 1, 500))));
  if ("weightKg" in b) (sets.push("weight_kg = ?"), vals.push(numIn(b.weightKg, "Gewicht", 0, 1000)));
  if (!sets.length) throw new HttpError(400, "Nichts zu ändern");
  const id = Number(c.req.param("id"));
  const me = c.get("user").id;
  const db = c.env.DB;
  const r = await db.prepare(`UPDATE exercises SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).bind(...vals, id, me).run();
  if (!r.meta.changes) throw new HttpError(404, "Übung nicht gefunden");
  const ex = await db.prepare("SELECT e.session_id, e.name, e.reps, e.weight_kg, s.template_id FROM exercises e LEFT JOIN sessions s ON s.id = e.session_id WHERE e.id = ?")
    .bind(id).first<{ session_id: number | null; name: string; reps: number; weight_kg: number; template_id: number | null }>();
  const follow: D1PreparedStatement[] = [];
  // Alle Sätze aller Übungen geschafft: Einheit im Wochenplan abhaken (und umgekehrt)
  if (ex?.session_id && ("doneSets" in b || "sets" in b))
    follow.push(db.prepare("UPDATE sessions SET done = (SELECT MIN(done_sets >= sets) FROM exercises WHERE session_id = ?1) WHERE id = ?1 AND user_id = ?2").bind(ex.session_id, me));
  // Neues Gewicht oder neue Wiederholungen gelten beim nächsten Start des Plans
  if (ex?.template_id && ("weightKg" in b || "reps" in b))
    follow.push(db.prepare("UPDATE template_exercises SET weight_kg = ?, reps = ? WHERE template_id = (SELECT id FROM templates WHERE id = ? AND user_id = ?) AND name = ?")
      .bind(ex.weight_kg, ex.reps, ex.template_id, me, ex.name));
  if (follow.length) await db.batch(follow);
  if ("doneSets" in b || "weightKg" in b) features.recordsLater(c);
  return c.json({ ok: true });
});

app.delete("/exercises/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM exercises WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
  return c.json({ ok: true });
});

// ---------- Duelle, Serien, Abzeichen ----------

app.get("/challenges", async (c) => {
  const me = c.get("user").id;
  const db = c.env.DB;
  const actOwners = await visibleOwners(db, me, "activities");
  const sleepOwners = await visibleOwners(db, me, "sleep");
  const t = today();
  const ws = weekStart(t);
  const ms = monthStart(t);
  const from = ws < ms ? ws : ms;
  const { results: acts } = await db
    .prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id IN (${inList(actOwners)}) AND start_time >= ? AND owner_only = 0`)
    .bind(...actOwners, from)
    .all<ActivityLite>();
  const { results: sleep } = await db
    .prepare(`SELECT user_id, AVG(sleep_score) AS score, AVG(sleep_s) AS secs FROM daily_metrics WHERE user_id IN (${inList(sleepOwners)}) AND date >= ? AND sleep_s IS NOT NULL GROUP BY user_id`)
    .bind(...sleepOwners, ws)
    .all<{ user_id: number; score: number | null; secs: number }>();
  const users = await usersById(db, [...new Set([...actOwners, ...sleepOwners])]);
  const named = (l: { user_id: number; value: number }[]) => l.map((x) => ({ id: x.user_id, name: users.get(x.user_id)?.name ?? "?", value: x.value, me: x.user_id === me }));

  const { results: myActs } = await db.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ?").bind(me).all<ActivityLite>();
  const myMetrics = await metricsFor(db, me, 400);
  const sleepGood = new Set(myMetrics.filter((m) => (m.sleep_s ?? 0) >= 7 * 3600).map((m) => m.date));
  const planDays = await db.prepare("SELECT date, MIN(done) AS all_done FROM sessions WHERE user_id = ? GROUP BY date").bind(me).all<{ date: string; all_done: number }>();

  return c.json({
    challenges: [
      { id: "km", title: "Kilometer-Duell", sub: "Diese Woche, alle Sportarten", unit: "km", rows: named(leaderboard(actOwners, sumBy(acts, ws, addDays(ws, 6), "distance_m"))).map((r) => ({ ...r, value: Math.round(r.value / 100) / 10 })) },
      { id: "hm", title: "Höhenmeter im Monat", sub: "Seit dem 1., alle Sportarten", unit: "hm", rows: named(leaderboard(actOwners, sumBy(acts, ms, t, "elevation_gain_m"))).map((r) => ({ ...r, value: Math.round(r.value) })) },
      {
        id: "sleep", title: "Schlaf-Challenge", sub: "Ø Schlafscore diese Woche (nur wer Schlaf teilt)", unit: "Punkte",
        rows: named(leaderboard(sleepOwners, new Map(sleep.map((s) => [s.user_id, Math.round(s.score ?? (s.secs / (8 * 3600)) * 90)])))).filter((r) => sleep.some((s) => s.user_id === r.id)),
      },
    ],
    streaks: [
      { id: "active", label: "Tage aktiv", days: streak(activeDays(myActs, myMetrics), t) },
      { id: "sleep", label: "Nächte über 7 h", days: streak(sleepGood, t) },
      { id: "plan", label: "Tage Plan erfüllt", days: streak(new Set(planDays.results.filter((d) => d.all_done).map((d) => d.date)), t) },
    ],
    badges: badges(myActs, myMetrics),
    best: bestEfforts(myActs),
  });
});

// Stand der Datensicherung (nur Datum und Größe, keine Daten)
app.get("/backup", async (c) => c.json(await backupStatus(c.env)));

// Tagesplaner, Rekorde, Challenges mit Freunden, Körperwerte, Jahresrückblick, Plan-Generator, Export, ...
const features = registerFeatures(app, { HttpError, body, str, date, numIn, friendIds, visibleOwners, usersById, push, today });

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // Alle 15 Minuten: Trainings-Erinnerungen. Stündlich: Garmin-Sync, danach Rekorde und Challenges.
    if (event.cron === REMINDER_CRON) {
      ctx.waitUntil(sendReminders(env, env.APP_ORIGIN).catch((e) => console.error("Erinnerungen", e)));
      // Datensicherung: jeder Aufruf sichert ein Stück, nachts ist sie nach wenigen Aufrufen fertig
      ctx.waitUntil(backupStep(env).then((r) => r !== "idle" && r !== "waiting" && console.log("Sicherung", r)).catch((e) => console.error("Sicherung", e)));
      return;
    }
    ctx.waitUntil(syncAll(env).then(() => syncStravaAll(env)).then(() => hourly(env, env.APP_ORIGIN, today())));
    ctx.waitUntil(extendSeries(env.DB, today()).catch((e) => console.error("Terminreihen", e)));
  },
} satisfies ExportedHandler<Env>;
