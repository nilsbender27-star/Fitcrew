import { createUser } from "./auth";

/** Füllt den Testzugang mit Beispieldaten und einem Demo-Freund, damit Apples Prüfer alles ausprobieren können. */
export async function seedReviewData(db: D1Database, me: number): Promise<void> {
  const friend =
    (await db.prepare("SELECT id FROM users WHERE email = 'demo-freund@fitcrew.invalid'").first<{ id: number }>()) ??
    (await createUser(db, "demo-freund@fitcrew.invalid", "Demo Freund"));
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  const act = (user: number, n: number, type: string, title: string, s: number, m: number | null) =>
    db.prepare("INSERT INTO activities (user_id, source, external_id, type, title, start_time, duration_s, distance_m) VALUES (?, 'manual', ?, ?, ?, ?, ?, ?)")
      .bind(user, `demo:${me}:${user}:${n}`, type, title, day(n), s, m);
  await db.batch([
    db.prepare("INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'accepted')").bind(friend.id, me),
    act(me, 1, "run", "Morgenlauf", 1830, 5200), act(me, 3, "strength", "Krafttraining", 3000, null), act(me, 6, "ride", "Feierabendrunde", 4200, 24000),
    act(friend.id, 2, "run", "Parkrunde", 2400, 7100),
    ...[0, 1, 2, 3, 4, 5, 6].map((n) =>
      db.prepare("INSERT INTO daily_metrics (user_id, date, steps, resting_hr, sleep_s) VALUES (?, ?, ?, ?, ?)").bind(me, day(n).slice(0, 10), 7000 + n * 650, 54 + (n % 3), 25200 + n * 600)),
    db.prepare("INSERT INTO sessions (user_id, date, kind, title) VALUES (?, ?, 'run', 'Lockerer Dauerlauf')").bind(me, day(0).slice(0, 10)),
  ]);
  const a = await db.prepare("SELECT id FROM activities WHERE user_id = ? ORDER BY start_time DESC LIMIT 1").bind(me).first<{ id: number }>();
  if (a) await db.prepare("INSERT INTO comments (activity_id, user_id, text) VALUES (?, ?, 'Starker Lauf!')").bind(a.id, friend.id).run();
}
