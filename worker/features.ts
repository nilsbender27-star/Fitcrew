// Tagesplaner, Zeit-Optimierer, Erinnerungen, Rekorde, Challenges mit Freunden, Körperwerte,
// Jahresrückblick, Plan-Generator und Export. Die Routen hängen an der App aus index.ts.

import type { Hono } from "hono";
import {
  CHALLENGE_METRICS, DEFAULT_DURATION, TIME_RE, beats, challengeScores, computeRecords, exerciseProgress, fmtRecord, strengthStats,
  freeMinutes, fromMin, localParts, milestoneBadges, optimizeDay, sleepRhythm, toMin, weekStreak, yearReview,
  type Block, type ChallengeMetric, type Lift, type Prefer,
} from "../shared/features";
import {
  ALCOHOL_OPTIONS, CAFFEINE_OPTIONS, CHECKIN_QUESTIONS, SORE_AREAS, agenda, checkinHint, checkinPatterns, combineRecovery, trainingLoad, weeklyAverages,
  type Checkin, type HistoryDay,
} from "../shared/checkin";
import { GOALS, generatePlan, toCsv, type Goal } from "../shared/library";
import { activeDays, addDays, leaderboard, recovery, streak, weekStart, type ActivityLite, type DailyMetrics } from "../shared/logic";
import type { AppEnv, Env } from "./env";
import { notifyUser, pushEnabled, type PushMessage } from "./push";
import { calendarScope } from "./calendars";

type Ctx = { env: Env; req: { url: string }; executionCtx: { waitUntil(p: Promise<unknown>): void } };
export type Helpers = {
  HttpError: new (status: number, message: string) => Error;
  body: (c: { req: { json: () => Promise<unknown> } }) => Promise<Record<string, unknown>>;
  str: (v: unknown, field: string, max?: number, required?: boolean) => string | null;
  date: (v: unknown, field?: string) => string;
  numIn: (v: unknown, field: string, min: number, max: number) => number;
  friendIds: (db: D1Database, userId: number) => Promise<number[]>;
  visibleOwners: (db: D1Database, viewerId: number, cat: "activities" | "plan" | "garmin" | "sleep" | "strength") => Promise<number[]>;
  usersById: (db: D1Database, ids: number[]) => Promise<Map<number, { id: number; name: string }>>;
  push: (c: Ctx, userId: number, msg: PushMessage) => void;
  today: () => string;
};

const inList = (ids: unknown[]) => ids.map(() => "?").join(",");
const TRAINING = ["run", "ride", "strength", "swim", "hike", "walk", "mobility"];

// ---------- Einstellungen ----------

export type Settings = { tz: string; day_start: string; day_end: string; prefer: Prefer; remind_before_min: number; remind_morning: number };
const DEFAULTS: Settings = { tz: "Europe/Berlin", day_start: "07:00", day_end: "21:30", prefer: "any", remind_before_min: 60, remind_morning: 1 };

export async function settingsOf(db: D1Database, userId: number): Promise<Settings> {
  const row = await db.prepare("SELECT tz, day_start, day_end, prefer, remind_before_min, remind_morning FROM user_settings WHERE user_id = ?").bind(userId).first<Settings>();
  return row ?? DEFAULTS;
}

function validTz(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("de-DE", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---------- Check-in ----------

type CheckinRow = Omit<Checkin, "sore_areas" | "sick" | "caffeine_late"> & { sick: number; sore_areas: string; caffeine_late: number | null };
const CHECKIN_COLS = "date, energy, sleep_feel, soreness, mood, stress, sick, sore_areas, note, alcohol, caffeine, caffeine_late";

/** Check-in einer Person an einem Tag, oder null. */
export async function checkinOf(db: D1Database, userId: number, day: string): Promise<Checkin | null> {
  const r = await db.prepare(`SELECT ${CHECKIN_COLS} FROM daily_checkins WHERE user_id = ? AND date = ?`).bind(userId, day).first<CheckinRow>();
  if (!r) return null;
  let areas: string[] = [];
  try {
    areas = JSON.parse(r.sore_areas);
  } catch { /* leer lassen */ }
  return { ...r, sick: !!r.sick, sore_areas: Array.isArray(areas) ? areas : [], caffeine_late: r.caffeine_late == null ? null : !!r.caffeine_late };
}

// ---------- Rekorde ----------

type StoredPR = { key: string; label: string; value: number; previous: number | null; date: string; fresh: number };

/**
 * Rechnet die Bestwerte neu und speichert Verbesserungen. Frisch (und mit Mitteilung gefeiert) ist ein
 * Rekord nur, wenn er in den letzten 3 Tagen aufgestellt wurde. Ältere Daten, z. B. beim Nachladen
 * aus Garmin, werden still nachgetragen.
 */
export async function checkRecords(env: Env, userId: number, today: string, origin: string | null): Promise<{ key: string; label: string; text: string }[]> {
  const db = env.DB;
  const [{ results: acts }, { results: lifts }, { results: stored }] = await Promise.all([
    db.prepare("SELECT id, user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ?").bind(userId).all<ActivityLite & { id: number }>(),
    db.prepare("SELECT name, date, weight_kg, reps, done_sets FROM exercises WHERE user_id = ? AND done_sets > 0").bind(userId).all<Lift>(),
    db.prepare("SELECT key, label, value, previous, date, fresh FROM personal_records WHERE user_id = ?").bind(userId).all<StoredPR>(),
  ]);
  const old = new Map(stored.map((r) => [r.key, r]));
  const next = computeRecords(acts, lifts);
  const stmts: D1PreparedStatement[] = [];
  const fresh: { key: string; label: string; text: string }[] = [];
  for (const r of next) {
    const prev = old.get(r.key);
    old.delete(r.key);
    if (beats(r, prev ?? undefined)) {
      // Gefeiert wird eine echte Verbesserung. Das erste Mal einer Übung ist noch kein Rekord.
      const isFresh = prev && r.date >= addDays(today, -2) ? 1 : 0;
      stmts.push(db.prepare(
        `INSERT INTO personal_records (user_id, key, label, value, previous, date, activity_id, fresh) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, key) DO UPDATE SET label = excluded.label, value = excluded.value, previous = excluded.previous, date = excluded.date,
           activity_id = excluded.activity_id, fresh = excluded.fresh, updated_at = datetime('now')`,
      ).bind(userId, r.key, r.label, r.value, prev?.value ?? null, r.date, r.activityId, isFresh));
      if (isFresh) fresh.push({ key: r.key, label: r.label, text: fmtRecord(r.key, r.value) + (prev ? ` (vorher ${fmtRecord(r.key, prev.value)})` : "") });
    } else if (prev && prev.value !== r.value && !beats({ ...r, value: prev.value }, r)) {
      // Rekord-Aktivität gelöscht: still auf den neuen Bestwert zurücksetzen
      stmts.push(db.prepare("UPDATE personal_records SET value = ?, date = ?, activity_id = ?, fresh = 0 WHERE user_id = ? AND key = ?").bind(r.value, r.date, r.activityId, userId, r.key));
    }
  }
  for (const k of old.keys()) stmts.push(db.prepare("DELETE FROM personal_records WHERE user_id = ? AND key = ?").bind(userId, k));
  if (stmts.length) await db.batch(stmts);
  if (fresh.length && origin && pushEnabled(env)) {
    await notifyUser(env, userId, {
      title: fresh.length === 1 ? "🏆 Neuer Rekord!" : `🏆 ${fresh.length} neue Rekorde!`,
      body: fresh.map((f) => `${f.label}: ${f.text}`).join("\n").slice(0, 200),
      url: "/#chall",
      tag: "records",
    }, origin).catch((e) => console.warn(e));
  }
  return fresh;
}

// ---------- Erinnerungen (Cron alle 15 Minuten) ----------

export async function sendReminders(env: Env, origin: string, now = new Date()): Promise<number> {
  if (!pushEnabled(env)) return 0;
  const db = env.DB;
  const { results: users } = await db.prepare("SELECT DISTINCT user_id AS id FROM push_subscriptions").all<{ id: number }>();
  let sent = 0;
  for (const { id } of users) {
    const s = await settingsOf(db, id);
    const local = localParts(now, s.tz);
    const due: { ref: string; msg: PushMessage }[] = [];
    const { results: sessions } = await db.prepare("SELECT id, kind, title, detail, time, done FROM sessions WHERE user_id = ? AND date = ? AND done = 0 AND kind != 'rest' ORDER BY COALESCE(time, '99:99'), id")
      .bind(id, local.date).all<{ id: number; kind: string; title: string; detail: string | null; time: string | null; done: number }>();

    // Morgens ein Überblick, eine halbe Stunde vor dem frühesten Trainingsbeginn (bis Mittag)
    if (s.remind_morning && sessions.length && local.minutes >= Math.max(5 * 60, toMin(s.day_start) - 30) && local.minutes < 12 * 60) {
      const metrics = (await db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? ORDER BY date").bind(id, addDays(local.date, -14)).all<DailyMetrics>()).results;
      const latest = metrics.at(-1)?.date === local.date ? metrics.at(-1)! : null;
      const ci = await checkinOf(db, id, local.date);
      const hint = checkinHint(combineRecovery(recovery(latest, metrics.slice(0, -1).map((m) => m.hrv_avg ?? 0), metrics.slice(0, -1).map((m) => m.resting_hr ?? 0)), ci), ci, sessions);
      const list = sessions.map((x) => (x.time ? `${x.time} ${x.title}` : x.title)).join(", ");
      // Ohne Check-in führt die Mitteilung zur Startseite, wo er oben steht
      const body = `Heute: ${list}`.slice(0, 150) + (ci ? "" : "\nKurz einchecken: Wie fühlst du dich?");
      due.push({ ref: `day:${local.date}`, msg: { title: hint.tone === "none" ? "Heute steht Training an" : hint.title, body, url: ci ? "/#cal" : "/#home", tag: "day" } });
    }
    // Vor Einheiten mit Uhrzeit
    if (s.remind_before_min > 0) {
      for (const x of sessions) {
        if (!x.time) continue;
        const left = toMin(x.time) - local.minutes;
        if (left > 0 && left <= s.remind_before_min)
          due.push({ ref: `s:${x.id}:${local.date} ${x.time}`, msg: { title: `${x.title} um ${x.time}`, body: left < 60 ? `In ${left} Minuten geht's los.` : `In ${Math.round(left / 6) / 10} Stunden geht's los.`.replace(".", ",").replace(/,$/, "."), url: "/#cal", tag: `s-${x.id}` } });
      }
      const { results: meetups } = await db.prepare(
        `SELECT m.id, m.title, m.time, m.kind FROM meetups m WHERE m.date = ?1 AND m.time IS NOT NULL
         AND (m.creator_id = ?2 OR m.id IN (SELECT meetup_id FROM meetup_participants WHERE user_id = ?2 AND status = 'yes'))`,
      ).bind(local.date, id).all<{ id: number; title: string; time: string; kind: string }>();
      for (const m of meetups) {
        if (!TRAINING.includes(m.kind)) continue;
        const left = toMin(m.time) - local.minutes;
        if (left > 0 && left <= s.remind_before_min)
          due.push({ ref: `m:${m.id}:${local.date} ${m.time}`, msg: { title: `${m.title} um ${m.time}`, body: `Gemeinsames Training in ${left < 60 ? `${left} Minuten` : `${Math.round(left / 60)} Stunden`}.`, url: "/#cal", tag: `m-${m.id}` } });
      }
    }
    // Sonntagabend: Wochenbericht und Vorschau auf die nächste Woche
    if (new Date(local.date + "T12:00:00Z").getUTCDay() === 0 && local.minutes >= 19 * 60) {
      const ws = weekStart(local.date);
      const ref = `week:${ws}`;
      const already = await db.prepare("SELECT 1 FROM reminder_log WHERE user_id = ? AND ref = ?").bind(id, ref).first();
      if (!already) due.push({ ref, msg: await weeklyReport(db, id, ws) });
    }
    for (const d of due) {
      // Erst eintragen, dann schicken: Ein zweiter Cron-Lauf schickt sie so nicht doppelt
      const r = await db.prepare("INSERT OR IGNORE INTO reminder_log (user_id, ref) VALUES (?, ?)").bind(id, d.ref).run();
      if (!r.meta.changes) continue;
      sent += await notifyUser(env, id, d.msg, origin).catch(() => 0);
    }
  }
  await db.prepare("DELETE FROM reminder_log WHERE sent_at < datetime('now', '-14 days')").run();
  return sent;
}

/** Wochenbericht: was diese Woche geschafft wurde und was nächste Woche ansteht. */
export async function weeklyReport(db: D1Database, userId: number, ws: string): Promise<PushMessage> {
  const next = addDays(ws, 7);
  const [{ results: acts }, done, { results: upcoming }] = await Promise.all([
    db.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ? AND start_time >= ? AND start_time < ?").bind(userId, ws, next).all<ActivityLite>(),
    db.prepare("SELECT COUNT(*) AS n, SUM(done) AS d FROM sessions WHERE user_id = ? AND date >= ? AND date < ? AND kind != 'rest'").bind(userId, ws, next).first<{ n: number; d: number | null }>(),
    db.prepare("SELECT date, title FROM sessions WHERE user_id = ? AND date >= ? AND date < ? AND kind != 'rest' ORDER BY date, COALESCE(time, '99:99')").bind(userId, next, addDays(next, 7)).all<{ date: string; title: string }>(),
  ]);
  const km = Math.round(acts.reduce((a, x) => a + (x.distance_m ?? 0), 0) / 1000);
  const h = Math.round(acts.reduce((a, x) => a + (x.duration_s ?? 0), 0) / 360) / 10;
  const parts = [`${acts.length} Aktivitäten`, km ? `${km} km` : null, h ? `${String(h).replace(".", ",")} h` : null].filter(Boolean).join(", ");
  const plan = done?.n ? ` Plan: ${done.d ?? 0} von ${done.n} erledigt.` : "";
  const days = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  const preview = upcoming.length
    ? ` Nächste Woche: ${upcoming.slice(0, 4).map((u) => `${days[new Date(u.date + "T12:00:00Z").getUTCDay()]} ${u.title}`).join(", ")}${upcoming.length > 4 ? " …" : ""}`
    : " Nächste Woche ist noch nichts geplant.";
  return { title: "Deine Woche", body: `${parts}.${plan}${preview}`.slice(0, 230), url: "/#home", tag: "week" };
}

/** Stündlich nach dem Garmin-Sync: Rekorde prüfen und beendete Challenges auswerten. */
export async function hourly(env: Env, origin: string, today: string): Promise<void> {
  const { results: users } = await env.DB.prepare("SELECT id FROM users").all<{ id: number }>();
  for (const u of users) await checkRecords(env, u.id, today, origin).catch((e) => console.warn("Rekorde", u.id, e));
  await finishChallenges(env, origin, today).catch((e) => console.warn("Challenges", e));
}

// ---------- Challenges mit Freunden ----------

type ChRow = { id: number; creator_id: number; title: string; metric: ChallengeMetric; start_date: string; end_date: string; finished_notified: number; mode: "versus" | "team"; target: number | null };
type MemRow = { challenge_id: number; user_id: number; status: "invited" | "joined" };

async function scoreChallenges(db: D1Database, chs: ChRow[], members: MemRow[]) {
  const out = new Map<number, Map<number, number>>();
  if (!chs.length) return out;
  const from = chs.reduce((a, c) => (c.start_date < a ? c.start_date : a), chs[0].start_date);
  const to = chs.reduce((a, c) => (c.end_date > a ? c.end_date : a), chs[0].end_date);
  const ids = [...new Set([...chs.map((c) => c.creator_id), ...members.filter((m) => m.status === "joined").map((m) => m.user_id)])];
  const [{ results: acts }, { results: steps }, { results: done }] = await Promise.all([
    // Ergebnisse sehen alle Teilnehmer, deshalb ohne Strava-Daten (owner_only)
    db.prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id IN (${inList(ids)}) AND start_time >= ? AND start_time < ? AND owner_only = 0`)
      .bind(...ids, from, addDays(to, 1)).all<ActivityLite>(),
    db.prepare(`SELECT user_id, date, steps FROM daily_metrics WHERE user_id IN (${inList(ids)}) AND date >= ? AND date <= ?`).bind(...ids, from, to).all<{ user_id: number; date: string; steps: number | null }>(),
    db.prepare(`SELECT user_id, date, kind FROM sessions WHERE user_id IN (${inList(ids)}) AND done = 1 AND date >= ? AND date <= ?`).bind(...ids, from, to).all<{ user_id: number; date: string; kind: string }>(),
  ]);
  for (const ch of chs) {
    const who = [ch.creator_id, ...members.filter((m) => m.challenge_id === ch.id && m.status === "joined" && m.user_id !== ch.creator_id).map((m) => m.user_id)];
    out.set(ch.id, challengeScores(ch.metric, who, ch.start_date, ch.end_date, acts, steps, done));
  }
  return out;
}

async function finishChallenges(env: Env, origin: string, today: string) {
  const db = env.DB;
  const { results: chs } = await db.prepare("SELECT * FROM friend_challenges WHERE end_date < ? AND finished_notified = 0").bind(today).all<ChRow>();
  if (!chs.length) return;
  const { results: members } = await db.prepare(`SELECT * FROM friend_challenge_members WHERE challenge_id IN (${inList(chs.map((c) => c.id))})`).bind(...chs.map((c) => c.id)).all<MemRow>();
  const scores = await scoreChallenges(db, chs, members);
  for (const ch of chs) {
    await db.prepare("UPDATE friend_challenges SET finished_notified = 1 WHERE id = ?").bind(ch.id).run();
    const s = scores.get(ch.id)!;
    const ranking = [...s.entries()].sort((a, b) => b[1] - a[1]);
    if (ranking.length < 2 && ch.mode !== "team") continue;
    const names = await db.prepare(`SELECT id, name FROM users WHERE id IN (${inList(ranking.map((r) => r[0]))})`).bind(...ranking.map((r) => r[0])).all<{ id: number; name: string }>();
    const name = (id: number) => names.results.find((n) => n.id === id)?.name ?? "?";
    const [winner, value] = ranking[0];
    if (ch.mode === "team") {
      const sum = ranking.reduce((a, r) => a + r[1], 0);
      const made = ch.target != null && sum >= ch.target;
      for (const [uid] of ranking)
        await notifyUser(env, uid, {
          title: made ? `🎉 Gemeinsam geschafft: „${ch.title}“` : `„${ch.title}“ ist vorbei`,
          body: `Zusammen ${sum.toLocaleString("de-DE")} von ${(ch.target ?? 0).toLocaleString("de-DE")} ${CHALLENGE_METRICS[ch.metric].unit}. Am meisten beigetragen hat ${name(winner)}.`,
          url: "/#chall",
          tag: `ch-${ch.id}`,
        }, origin).catch(() => 0);
      continue;
    }
    for (const [uid] of ranking) {
      await notifyUser(env, uid, {
        title: uid === winner ? `🏆 Du hast „${ch.title}“ gewonnen!` : `„${ch.title}“ ist vorbei`,
        body: `${name(winner)} gewinnt mit ${value.toLocaleString("de-DE")} ${CHALLENGE_METRICS[ch.metric].unit}.`,
        url: "/#chall",
        tag: `ch-${ch.id}`,
      }, origin).catch(() => 0);
    }
  }
}

// ---------- Routen ----------

export function registerFeatures(app: Hono<AppEnv, {}, "/api">, h: Helpers) {
  const { HttpError, body, str, date, numIn, friendIds, visibleOwners, usersById, push, today } = h;
  const time = (v: unknown, field = "Uhrzeit"): string | null => {
    if (v == null || v === "") return null;
    if (typeof v !== "string" || !TIME_RE.test(v)) throw new HttpError(400, `${field} ist ungültig`);
    return v;
  };
  const origin = (c: { req: { url: string } }) => new URL(c.req.url).origin;
  /** Rekorde im Hintergrund prüfen, damit die Antwort an die App nicht wartet. */
  const recordsLater = (c: Ctx & { get: (k: "user") => { id: number } }) =>
    c.executionCtx.waitUntil(checkRecords(c.env, c.get("user").id, today(), origin(c)).catch((e) => console.warn(e)));

  // Einstellungen für Tagesplaner und Erinnerungen
  app.get("/settings", async (c) => c.json(await settingsOf(c.env.DB, c.get("user").id)));
  app.put("/settings", async (c) => {
    const b = await body(c);
    const cur = await settingsOf(c.env.DB, c.get("user").id);
    const s: Settings = {
      tz: "tz" in b ? str(b.tz, "Zeitzone", 60)! : cur.tz,
      day_start: "dayStart" in b ? time(b.dayStart, "Tagesbeginn") ?? cur.day_start : cur.day_start,
      day_end: "dayEnd" in b ? time(b.dayEnd, "Tagesende") ?? cur.day_end : cur.day_end,
      prefer: "prefer" in b ? (["morning", "noon", "evening", "any"].includes(String(b.prefer)) ? (b.prefer as Prefer) : "any") : cur.prefer,
      remind_before_min: "remindBeforeMin" in b ? Math.round(numIn(b.remindBeforeMin, "Erinnerung", 0, 600)) : cur.remind_before_min,
      remind_morning: "remindMorning" in b ? (b.remindMorning ? 1 : 0) : cur.remind_morning,
    };
    if (!validTz(s.tz)) throw new HttpError(400, "Zeitzone ist ungültig");
    if (toMin(s.day_end) - toMin(s.day_start) < 60) throw new HttpError(400, "Der Tag muss mindestens eine Stunde lang sein");
    await c.env.DB.prepare(
      `INSERT INTO user_settings (user_id, tz, day_start, day_end, prefer, remind_before_min, remind_morning) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET tz = excluded.tz, day_start = excluded.day_start, day_end = excluded.day_end, prefer = excluded.prefer,
         remind_before_min = excluded.remind_before_min, remind_morning = excluded.remind_morning`,
    ).bind(c.get("user").id, s.tz, s.day_start, s.day_end, s.prefer, s.remind_before_min, s.remind_morning).run();
    return c.json(s);
  });

  // ---------- Tagesplaner und Zeit-Optimierer ----------

  app.get("/day", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const s = await settingsOf(db, me);
    const local = localParts(new Date(), s.tz);
    const d = c.req.query("date") ? date(c.req.query("date")) : local.date;
    const weekEnd = addDays(d, 6);
    const [{ results: sessions }, { results: meetups }, { results: metrics }] = await Promise.all([
      db.prepare("SELECT id, date, kind, title, detail, done, time, duration_min, template_id FROM sessions WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, COALESCE(time, '99:99'), id")
        .bind(me, d, weekEnd).all<{ id: number; date: string; kind: string; title: string; detail: string | null; done: number; time: string | null; duration_min: number | null; template_id: number | null }>(),
      db.prepare(
        `SELECT m.id, m.creator_id, m.date, m.time, m.end_time, m.kind, m.title, m.place, m.series_id FROM meetups m WHERE m.date >= ?1 AND m.date <= ?2
         AND (m.creator_id = ?3 OR m.id IN (SELECT meetup_id FROM meetup_participants WHERE user_id = ?3 AND status IN ('yes', 'invited')))
         ORDER BY m.date, COALESCE(m.time, '00:00')`,
      ).bind(d, weekEnd, me).all<{ id: number; creator_id: number; date: string; time: string | null; end_time: string | null; kind: string; title: string; place: string | null }>(),
      db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? ORDER BY date").bind(me, addDays(local.date, -21)).all<DailyMetrics>(),
    ]);
    // Was die anderen im gewählten gemeinsamen Kalender an diesem Tag planen (blockiert meine Zeit nicht)
    const scope = await calendarScope(db, me, c.req.query("cal"));
    const shared: { type: "event" | "session"; id: number; owner: string; time: string | null; end_time: string | null; kind: string; title: string; place: string | null; calendar: string | null }[] = [];
    if (scope.shown.length) {
      const cl = scope.shown.map(() => "?").join(",");
      const { results: ev } = await db.prepare(
        `SELECT m.id, m.creator_id, m.time, m.end_time, m.kind, m.title, m.place, c.name AS calendar FROM meetups m JOIN calendars c ON c.id = m.calendar_id
         WHERE m.date = ? AND m.calendar_id IN (${cl}) AND m.creator_id != ?
         AND m.id NOT IN (SELECT meetup_id FROM meetup_participants WHERE user_id = ? AND status IN ('yes', 'invited'))
         ORDER BY COALESCE(m.time, '00:00')`,
      ).bind(d, ...scope.shown, me, me).all<{ id: number; creator_id: number; time: string | null; end_time: string | null; kind: string; title: string; place: string | null; calendar: string }>();
      const planOk = new Set(await visibleOwners(db, me, "plan"));
      const owners = scope.members.filter((id) => planOk.has(id));
      const { results: ss } = owners.length
        ? await db.prepare(`SELECT id, user_id, time, duration_min, kind, title FROM sessions WHERE date = ? AND kind != 'rest' AND user_id IN (${owners.map(() => "?").join(",")})`)
          .bind(d, ...owners).all<{ id: number; user_id: number; time: string | null; duration_min: number | null; kind: string; title: string }>()
        : { results: [] as { id: number; user_id: number; time: string | null; duration_min: number | null; kind: string; title: string }[] };
      const names = await usersById(db, [...new Set([...ev.map((e) => e.creator_id), ...ss.map((x) => x.user_id)])]);
      for (const e of ev) shared.push({ type: "event", id: e.id, owner: names.get(e.creator_id)?.name ?? "?", time: e.time, end_time: e.end_time, kind: e.kind, title: e.title, place: e.place, calendar: e.calendar });
      for (const x of ss) {
        const end = x.time ? fromMin(Math.min(toMin(x.time) + (x.duration_min ?? DEFAULT_DURATION[x.kind] ?? 60), 1439)) : null;
        shared.push({ type: "session", id: x.id, owner: names.get(x.user_id)?.name ?? "?", time: x.time, end_time: end, kind: x.kind, title: x.title, place: null, calendar: null });
      }
    }
    const rhythm = sleepRhythm(metrics.slice(-14), s.tz);
    const dayStart = Math.max(toMin(s.day_start), rhythm.wake != null ? rhythm.wake + 30 : 0);
    const dayEnd = Math.min(toMin(s.day_end), rhythm.bed != null ? rhythm.bed - 60 : 24 * 60);
    const blocksOf = (day: string): Block[] => [
      ...meetups.filter((m) => m.date === day && m.time).map((m) => ({ start: toMin(m.time!), end: m.end_time ? toMin(m.end_time) : toMin(m.time!) + 60, title: m.title })),
      ...sessions.filter((x) => x.date === day && x.time).map((x) => ({ start: toMin(x.time!), end: toMin(x.time!) + (x.duration_min ?? DEFAULT_DURATION[x.kind] ?? 60), title: x.title })),
    ];
    const todays = sessions.filter((x) => x.date === d);
    const open = todays.filter((x) => !x.time && !x.done && x.kind !== "rest");
    const suggestions = d < local.date ? [] : optimizeDay({
      dayStart, dayEnd, busy: blocksOf(d), prefer: s.prefer, now: d === local.date ? local.minutes : null, bedtime: rhythm.bed,
      items: open.map((x) => ({ id: x.id, kind: x.kind, title: x.title, detail: x.detail, durationMin: x.duration_min })),
    });
    const latest = metrics.at(-1)?.date === local.date ? metrics.at(-1)! : null;
    const hist = metrics.slice(-15, -1);
    const ci = d === local.date ? await checkinOf(db, me, d) : null;
    const rec = combineRecovery(recovery(latest, hist.map((m) => m.hrv_avg ?? 0), hist.map((m) => m.resting_hr ?? 0)), ci);
    const week = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(d, i);
      const startMin = day === local.date ? Math.max(dayStart, local.minutes) : dayStart;
      return { date: day, freeMin: startMin < dayEnd ? freeMinutes(startMin, dayEnd, blocksOf(day)) : 0, sessions: sessions.filter((x) => x.date === day && x.kind !== "rest").length };
    });
    // Wochen-Tipp: Kein Platz heute, aber an einem anderen Tag viel frei
    const stuck = suggestions.filter((x) => x.start == null);
    const freest = week.slice(1).filter((w) => w.sessions === 0).sort((a, b) => b.freeMin - a.freeMin)[0];
    return c.json({
      date: d,
      today: local.date,
      now: d === local.date ? local.time : null,
      settings: s,
      window: { start: fromMin(dayStart), end: fromMin(dayEnd) },
      rhythm: { wake: rhythm.wake != null ? fromMin(rhythm.wake) : null, bed: rhythm.bed != null ? fromMin(rhythm.bed) : null },
      sessions: todays.map((x) => ({ ...x, duration_min: x.duration_min ?? DEFAULT_DURATION[x.kind] ?? 60 })),
      events: meetups.filter((m) => m.date === d).map((m) => ({ ...m, mine: m.creator_id === me })),
      shared,
      suggestions,
      hint: d === local.date ? { ...checkinHint(rec, ci, todays), score: rec.score, factors: rec.factors } : null,
      steps: d === local.date ? latest?.steps ?? null : null,
      week,
      moveTip: stuck.length && freest && freest.freeMin >= 60 ? { date: freest.date, freeMin: freest.freeMin, sessionIds: stuck.map((x) => x.sessionId) } : null,
    });
  });

  // ---------- Täglicher Check-in und Ausgangslage ----------

  /** Check-in von heute und die Ausgangslage: Erholung, Gefühl, Belastung und was ansteht. */
  app.get("/checkin", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const s = await settingsOf(db, me);
    const local = localParts(new Date(), s.tz);
    const d = local.date;
    const [ci, last, { results: metrics }, { results: acts }, { results: sessions }, { results: events }, weight] = await Promise.all([
      checkinOf(db, me, d),
      db.prepare("SELECT date FROM daily_checkins WHERE user_id = ? AND date < ? ORDER BY date DESC LIMIT 1").bind(me, d).first<{ date: string }>()
        .then((r) => (r ? checkinOf(db, me, r.date) : null)),
      db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? ORDER BY date").bind(me, addDays(d, -15)).all<DailyMetrics>(),
      db.prepare("SELECT start_time, duration_s, type FROM activities WHERE user_id = ? AND start_time >= ?").bind(me, addDays(d, -28)).all<{ start_time: string; duration_s: number | null; type: string }>(),
      db.prepare("SELECT id, date, kind, title, detail, done, time FROM sessions WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, COALESCE(time, '99:99'), id")
        .bind(me, addDays(d, -1), addDays(d, 1)).all<{ id: number; date: string; kind: string; title: string; detail: string | null; done: number; time: string | null }>(),
      db.prepare(
        `SELECT m.id, m.date, m.time, m.kind, m.title FROM meetups m WHERE m.date >= ?1 AND m.date <= ?2
         AND (m.creator_id = ?3 OR m.id IN (SELECT meetup_id FROM meetup_participants WHERE user_id = ?3 AND status = 'yes'))`,
      ).bind(d, addDays(d, 1), me).all<{ id: number; date: string; time: string | null; kind: string; title: string }>(),
      db.prepare("SELECT date, weight_kg FROM body_metrics WHERE user_id = ? AND weight_kg IS NOT NULL ORDER BY date DESC LIMIT 2").bind(me).all<{ date: string; weight_kg: number }>(),
    ]);
    const latest = metrics.at(-1)?.date === d ? metrics.at(-1)! : null;
    const hist = metrics.filter((m) => m.date < d);
    const rhrHist = hist.map((m) => m.resting_hr).filter((v): v is number => !!v);
    const rec = combineRecovery(recovery(latest, hist.map((m) => m.hrv_avg ?? 0), hist.map((m) => m.resting_hr ?? 0)), ci);
    const todays = sessions.filter((x) => x.date === d);
    return c.json({
      date: d,
      now: local.time,
      checkin: ci,
      last,
      questions: CHECKIN_QUESTIONS,
      soreAreas: SORE_AREAS,
      alcoholOptions: ALCOHOL_OPTIONS,
      caffeineOptions: CAFFEINE_OPTIONS,
      readiness: { score: rec.score, label: rec.label, advice: rec.advice, device: rec.device, feel: rec.feel, factors: rec.factors },
      hint: checkinHint(rec, ci, todays),
      device: latest ? {
        sleep_s: latest.sleep_s ?? null, sleep_score: latest.sleep_score ?? null, hrv_avg: latest.hrv_avg ?? null,
        hrv_low: latest.hrv_baseline_low ?? null, hrv_high: latest.hrv_baseline_high ?? null, resting_hr: latest.resting_hr ?? null,
        rhr_avg: rhrHist.length >= 3 ? Math.round(rhrHist.reduce((a, b) => a + b, 0) / rhrHist.length) : null,
        body_battery: latest.body_battery_high ?? null, stress: latest.stress_avg ?? null,
      } : null,
      load: trainingLoad(acts, d),
      today: agenda(todays, events.filter((e) => e.date === d)),
      tomorrow: agenda(sessions.filter((x) => x.date === addDays(d, 1)), events.filter((e) => e.date === addDays(d, 1))),
      missedYesterday: sessions.filter((x) => x.date === addDays(d, -1) && !x.done && x.kind !== "rest").map((x) => ({ id: x.id, title: x.title })),
      weight: weight.results[0] ?? null,
      weightBefore: weight.results[1] ?? null,
    });
  });

  /** Check-in für heute speichern oder ändern. Gewicht landet bei den Körperwerten. */
  app.put("/checkin", async (c) => {
    const me = c.get("user").id;
    const b = await body(c);
    const s = await settingsOf(c.env.DB, me);
    const d = localParts(new Date(), s.tz).date;
    const scale = (k: string, label: string) => Math.round(numIn(b[k], label, 1, 5));
    const v = {
      energy: scale("energy", "Energie"), sleep_feel: scale("sleep_feel", "Schlafgefühl"), soreness: scale("soreness", "Muskelkater"),
      mood: scale("mood", "Stimmung"), stress: scale("stress", "Stress"),
    };
    const areas = Array.isArray(b.sore_areas) ? b.sore_areas.filter((a): a is string => (SORE_AREAS as readonly string[]).includes(String(a))) : [];
    const note = str(b.note, "Notiz", 300, false);
    // Alkohol und Koffein sind freiwillig: leer bleibt NULL
    const opt = (k: string, label: string, max: number) => (b[k] == null || b[k] === "" ? null : Math.round(numIn(b[k], label, 0, max)));
    const alcohol = opt("alcohol", "Alkohol", 3);
    const caffeine = opt("caffeine", "Koffein", 4);
    const late = caffeine == null || caffeine === 0 || b.caffeine_late == null ? (caffeine === 0 ? 0 : null) : b.caffeine_late ? 1 : 0;
    const stmts = [c.env.DB.prepare(
      `INSERT INTO daily_checkins (user_id, date, energy, sleep_feel, soreness, mood, stress, sick, sore_areas, note, alcohol, caffeine, caffeine_late) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, date) DO UPDATE SET energy = excluded.energy, sleep_feel = excluded.sleep_feel, soreness = excluded.soreness, mood = excluded.mood,
         stress = excluded.stress, sick = excluded.sick, sore_areas = excluded.sore_areas, note = excluded.note,
         alcohol = excluded.alcohol, caffeine = excluded.caffeine, caffeine_late = excluded.caffeine_late, updated_at = datetime('now')`,
    ).bind(me, d, v.energy, v.sleep_feel, v.soreness, v.mood, v.stress, b.sick ? 1 : 0, JSON.stringify(areas), note, alcohol, caffeine, late)];
    if (b.weight_kg != null && b.weight_kg !== "") {
      const kg = Math.round(numIn(b.weight_kg, "Gewicht", 20, 400) * 10) / 10;
      stmts.push(c.env.DB.prepare(
        `INSERT INTO body_metrics (user_id, date, weight_kg) VALUES (?, ?, ?) ON CONFLICT (user_id, date) DO UPDATE SET weight_kg = excluded.weight_kg`,
      ).bind(me, d, kg));
    }
    await c.env.DB.batch(stmts);
    return c.json({ ok: true });
  });

  /** Check-in-Verlauf mit Werten der Uhr und den Mustern, die sich daraus ergeben. ?days=30 bis 365 */
  app.get("/checkin/history", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const days = Math.min(365, Math.max(14, Number(c.req.query("days") ?? 90) || 90));
    const s = await settingsOf(db, me);
    const to = localParts(new Date(), s.tz).date;
    const from = addDays(to, -(days - 1));
    const [{ results: cis }, { results: metrics }, { results: acts }] = await Promise.all([
      db.prepare(`SELECT ${CHECKIN_COLS} FROM daily_checkins WHERE user_id = ? AND date >= ? ORDER BY date`).bind(me, from).all<CheckinRow>(),
      db.prepare("SELECT date, sleep_s, sleep_score, hrv_avg, resting_hr FROM daily_metrics WHERE user_id = ? AND date >= ?").bind(me, from)
        .all<{ date: string; sleep_s: number | null; sleep_score: number | null; hrv_avg: number | null; resting_hr: number | null }>(),
      db.prepare("SELECT substr(start_time, 1, 10) AS day, SUM(COALESCE(duration_s, 0)) AS s FROM activities WHERE user_id = ? AND start_time >= ? AND type != 'walk' GROUP BY day")
        .bind(me, addDays(from, -1)).all<{ day: string; s: number }>(),
    ]);
    const m = new Map(metrics.map((x) => [x.date, x]));
    const trained = new Map(acts.map((a) => [a.day, Math.round(a.s / 60)]));
    const list: HistoryDay[] = cis.map((r) => {
      const x = m.get(r.date);
      return {
        date: r.date, energy: r.energy, sleep_feel: r.sleep_feel, soreness: r.soreness, mood: r.mood, stress: r.stress, sick: !!r.sick,
        alcohol: r.alcohol ?? null, caffeine: r.caffeine ?? null, caffeine_late: r.caffeine_late == null ? null : !!r.caffeine_late,
        sleep_s: x?.sleep_s ?? null, sleep_score: x?.sleep_score ?? null, hrv: x?.hrv_avg ?? null, resting_hr: x?.resting_hr ?? null,
        train_prev_min: trained.get(addDays(r.date, -1)) ?? 0,
      };
    });
    return c.json({
      from, to, days: list,
      patterns: checkinPatterns(list),
      weeks: weeklyAverages(list, weekStart),
      needMore: Math.max(0, 14 - list.length),
    });
  });

  /** Uhrzeiten für Einheiten übernehmen, z. B. alle Vorschläge des Zeit-Optimierers. */
  app.post("/day/apply", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const items = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]).slice(0, 20) : [];
    if (!items.length) throw new HttpError(400, "Nichts zu übernehmen");
    const db = c.env.DB;
    await db.batch(items.map((x) => db.prepare("UPDATE sessions SET time = ?, date = COALESCE(?, date) WHERE id = ? AND user_id = ?")
      .bind(time(x.time), x.date == null ? null : date(x.date), Number(x.sessionId), me)));
    return c.json({ ok: true });
  });

  // ---------- Rekorde ----------

  app.get("/records", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    await checkRecords(c.env, me, today(), origin(c));
    const { results: mine } = await db.prepare("SELECT key, label, value, previous, date, fresh FROM personal_records WHERE user_id = ? ORDER BY date DESC").bind(me).all<StoredPR>();
    // Frische Rekorde der Crew (Aktivitäts-Rekorde nur bei geteilten Aktivitäten, Kraft nur bei geteiltem Kraft-Log)
    const [actOwners, strengthOwners] = await Promise.all([visibleOwners(db, me, "activities"), visibleOwners(db, me, "strength")]);
    const ids = [...new Set([...actOwners, ...strengthOwners])];
    const { results: crew } = await db.prepare(`SELECT user_id, key, label, value, previous, date, fresh FROM personal_records WHERE fresh = 1 AND date >= ? AND user_id IN (${inList(ids)})
      AND (user_id = ? OR activity_id IS NULL OR activity_id NOT IN (SELECT id FROM activities WHERE owner_only = 1)) ORDER BY date DESC LIMIT 30`)
      .bind(addDays(today(), -7), ...ids, me).all<StoredPR & { user_id: number }>();
    const names = await usersById(db, ids);
    const fmt = (r: StoredPR) => ({ key: r.key, label: r.label, value: fmtRecord(r.key, r.value), previous: r.previous != null ? fmtRecord(r.key, r.previous) : null, date: r.date, fresh: !!r.fresh });
    return c.json({
      mine: mine.map(fmt),
      crew: crew
        .filter((r) => (r.key.startsWith("kg:") ? strengthOwners : actOwners).includes(r.user_id))
        .map((r) => ({ ...fmt(r), user: { id: r.user_id, name: names.get(r.user_id)?.name ?? "?" }, me: r.user_id === me })),
    });
  });

  // ---------- Fortschritt pro Übung ----------

  app.get("/exercises/progress", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const { results: names } = await db.prepare("SELECT name, COUNT(DISTINCT date) AS days, MAX(date) AS last FROM exercises WHERE user_id = ? AND done_sets > 0 GROUP BY name ORDER BY last DESC LIMIT 60")
      .bind(me).all<{ name: string; days: number; last: string }>();
    const name = c.req.query("name") ?? names[0]?.name;
    if (!name) return c.json({ names: [], name: null, points: [] });
    const { results: lifts } = await db.prepare("SELECT name, date, weight_kg, reps, done_sets FROM exercises WHERE user_id = ? AND name = ? AND done_sets > 0 ORDER BY date").bind(me, name).all<Lift>();
    return c.json({ names, name, points: exerciseProgress(lifts) });
  });

  // Statistik über alle Übungen: Bestwerte, Entwicklung, Wochen-Volumen
  app.get("/exercises/stats", async (c) => {
    const { results: lifts } = await c.env.DB.prepare("SELECT name, date, weight_kg, reps, done_sets FROM exercises WHERE user_id = ? AND done_sets > 0 ORDER BY date")
      .bind(c.get("user").id).all<Lift>();
    return c.json(strengthStats(lifts, today()));
  });

  // ---------- Geschafftes Training im Feed teilen ----------

  app.post("/sessions/:id/share", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const id = Number(c.req.param("id"));
    const s = await db.prepare("SELECT id, date, kind, title FROM sessions WHERE id = ? AND user_id = ?").bind(id, me).first<{ id: number; date: string; kind: string; title: string }>();
    if (!s) throw new HttpError(404, "Einheit nicht gefunden");
    const ex = await db.prepare("SELECT COUNT(*) AS n, SUM(done_sets) AS sets, SUM(done_sets * reps * weight_kg) AS vol FROM exercises WHERE session_id = ? AND user_id = ?").bind(id, me)
      .first<{ n: number; sets: number | null; vol: number | null }>();
    const parts = [s.title];
    if (ex?.n) parts.push(`${ex.sets ?? 0} Sätze`);
    if (ex?.vol) parts.push(`${Math.round(ex.vol).toLocaleString("de-DE")} kg bewegt`);
    const t = s.date === today() ? new Date().toISOString() : `${s.date}T12:00:00.000Z`;
    const type = ["run", "ride", "swim", "strength", "walk", "hike"].includes(s.kind) ? s.kind : "other";
    const r = await db.prepare(
      `INSERT INTO activities (user_id, source, external_id, type, title, start_time) VALUES (?, 'manual', ?, ?, ?, ?)
       ON CONFLICT (user_id, source, external_id) DO UPDATE SET title = excluded.title RETURNING id`,
    ).bind(me, `session:${id}`, type, parts.join(" · ").slice(0, 120), t).first<{ id: number }>();
    return c.json({ id: r!.id });
  });

  // ---------- Gemeinsames Training aus dem Plan ----------

  app.post("/sessions/:id/invite", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const db = c.env.DB;
    const s = await db.prepare("SELECT id, date, kind, title, detail, time, duration_min FROM sessions WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), me)
      .first<{ id: number; date: string; kind: string; title: string; detail: string | null; time: string | null; duration_min: number | null }>();
    if (!s) throw new HttpError(404, "Einheit nicht gefunden");
    const friends = await friendIds(db, me);
    const ids = Array.isArray(b.friendIds) ? [...new Set((b.friendIds as unknown[]).map(Number))] : [];
    if (!ids.length) throw new HttpError(400, "Wähle mindestens einen Freund");
    if (ids.some((x) => !friends.includes(x))) throw new HttpError(400, "Einladen kannst du nur Freunde");
    const start = time(b.time) ?? s.time;
    const end = start ? fromMin(toMin(start) + (s.duration_min ?? DEFAULT_DURATION[s.kind] ?? 60)) : null;
    const kind = TRAINING.includes(s.kind) ? s.kind : "other";
    const m = await db.prepare("INSERT INTO meetups (creator_id, date, time, end_time, kind, title, place, note, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'friends') RETURNING id")
      .bind(me, s.date, start, end && toMin(end) > toMin(start!) ? end : null, kind, s.title, str(b.place, "Ort", 120, false), s.detail, ).first<{ id: number }>();
    await db.batch([
      ...ids.map((uid) => db.prepare("INSERT INTO meetup_participants (meetup_id, user_id, status) VALUES (?, ?, 'invited')").bind(m!.id, uid)),
      ...(start && !s.time ? [db.prepare("UPDATE sessions SET time = ? WHERE id = ?").bind(start, s.id)] : []),
    ]);
    const when = new Date(s.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "numeric" }) + (start ? `, ${start} Uhr` : "");
    for (const uid of ids) push(c, uid, { title: `${c.get("user").name} lädt dich ein`, body: `${s.title} am ${when}. Bist du dabei?`, url: "/#cal", tag: `m-${m!.id}` });
    return c.json({ meetupId: m!.id });
  });

  // ---------- Challenges mit Freunden ----------

  app.get("/friend-challenges", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const t = today();
    const { results: chs } = await db.prepare(
      `SELECT * FROM friend_challenges WHERE end_date >= ?2 AND (creator_id = ?1 OR id IN (SELECT challenge_id FROM friend_challenge_members WHERE user_id = ?1))
       ORDER BY end_date < ?3, start_date DESC LIMIT 30`,
    ).bind(me, addDays(t, -30), t).all<ChRow>();
    const { results: members } = chs.length
      ? await db.prepare(`SELECT * FROM friend_challenge_members WHERE challenge_id IN (${inList(chs.map((x) => x.id))})`).bind(...chs.map((x) => x.id)).all<MemRow>()
      : { results: [] as MemRow[] };
    const scores = await scoreChallenges(db, chs, members);
    const names = await usersById(db, [...new Set([...chs.map((x) => x.creator_id), ...members.map((m) => m.user_id)])]);
    return c.json({
      challenges: chs.map((ch) => {
        const s = scores.get(ch.id)!;
        const myStatus = ch.creator_id === me ? "joined" : members.find((m) => m.challenge_id === ch.id && m.user_id === me)?.status ?? null;
        return {
          id: ch.id, title: ch.title, metric: ch.metric, mode: ch.mode, target: ch.target,
          total: [...s.values()].reduce((a, v) => a + v, 0), unit: CHALLENGE_METRICS[ch.metric].unit, start: ch.start_date, end: ch.end_date,
          mine: ch.creator_id === me, creator: names.get(ch.creator_id)?.name ?? "?", myStatus,
          state: t < ch.start_date ? "upcoming" : t > ch.end_date ? "done" : "running",
          // Werte sieht man erst, wenn man selbst mitmacht
          rows: myStatus === "joined"
            ? [...s.entries()].sort((a, b) => b[1] - a[1]).map(([id, value]) => ({ id, name: names.get(id)?.name ?? "?", value, me: id === me }))
            : [],
          invited: members.filter((m) => m.challenge_id === ch.id && m.status === "invited").map((m) => names.get(m.user_id)?.name ?? "?"),
        };
      }),
    });
  });

  app.post("/friend-challenges", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const db = c.env.DB;
    const metric = String(b.metric) as ChallengeMetric;
    if (!(metric in CHALLENGE_METRICS)) throw new HttpError(400, "Messgröße ist ungültig");
    const start = date(b.start, "Beginn");
    const end = date(b.end, "Ende");
    if (end < start) throw new HttpError(400, "Das Ende liegt vor dem Beginn");
    if (end > addDays(start, 366)) throw new HttpError(400, "Höchstens ein Jahr");
    if (end < today()) throw new HttpError(400, "Die Challenge wäre schon vorbei");
    const friends = await friendIds(db, me);
    const ids = Array.isArray(b.memberIds) ? [...new Set((b.memberIds as unknown[]).map(Number))].filter((x) => x !== me) : [];
    if (!ids.length) throw new HttpError(400, "Lade mindestens einen Freund ein");
    if (ids.some((x) => !friends.includes(x))) throw new HttpError(400, "Einladen kannst du nur Freunde");
    const mode = b.mode === "team" ? "team" : "versus";
    const target = mode === "team" ? numIn(b.target, "Gemeinsames Ziel", 1, 100_000_000) : null;
    const ch = await db.prepare("INSERT INTO friend_challenges (creator_id, title, metric, start_date, end_date, mode, target) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .bind(me, str(b.title, "Titel", 80), metric, start, end, mode, target).first<{ id: number }>();
    await db.batch(ids.map((uid) => db.prepare("INSERT INTO friend_challenge_members (challenge_id, user_id, status) VALUES (?, ?, 'invited')").bind(ch!.id, uid)));
    for (const uid of ids) push(c, uid, { title: "Neue Challenge", body: `${c.get("user").name} fordert dich heraus: ${String(b.title).slice(0, 80)}`, url: "/#chall", tag: `ch-${ch!.id}` });
    return c.json({ id: ch!.id });
  });

  app.post("/friend-challenges/:id/join", async (c) => {
    const r = await c.env.DB.prepare("UPDATE friend_challenge_members SET status = 'joined' WHERE challenge_id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    if (!r.meta.changes) throw new HttpError(404, "Challenge nicht gefunden");
    return c.json({ ok: true });
  });

  app.delete("/friend-challenges/:id/join", async (c) => {
    await c.env.DB.prepare("DELETE FROM friend_challenge_members WHERE challenge_id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    return c.json({ ok: true });
  });

  app.delete("/friend-challenges/:id", async (c) => {
    const r = await c.env.DB.prepare("DELETE FROM friend_challenges WHERE id = ? AND creator_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    if (!r.meta.changes) throw new HttpError(404, "Nur wer die Challenge angelegt hat, kann sie löschen");
    return c.json({ ok: true });
  });

  // ---------- Serien in Wochen, Meilensteine, Wochen-Rangliste ----------

  app.get("/challenges/more", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const t = today();
    const ws = weekStart(t);
    const [{ results: myActs }, { results: myMetrics }, { results: liftDays }, tonnes, { results: doneDays }] = await Promise.all([
      db.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ?").bind(me).all<ActivityLite>(),
      db.prepare("SELECT date, steps FROM daily_metrics WHERE user_id = ? AND date >= ?").bind(me, addDays(t, -400)).all<DailyMetrics>(),
      db.prepare("SELECT DISTINCT date FROM exercises WHERE user_id = ? AND done_sets > 0").bind(me).all<{ date: string }>(),
      db.prepare("SELECT SUM(done_sets * reps * weight_kg) AS kg FROM exercises WHERE user_id = ?").bind(me).first<{ kg: number | null }>(),
      db.prepare("SELECT DISTINCT date FROM sessions WHERE user_id = ? AND done = 1 AND kind != 'rest'").bind(me).all<{ date: string }>(),
    ]);
    const training = new Set([...myActs.map((a) => a.start_time.slice(0, 10)), ...liftDays.map((d) => d.date), ...doneDays.map((d) => d.date)]);
    const moving = activeDays(myActs, myMetrics);
    // Rangliste dieser Woche: Einheiten und Trainingszeit
    const owners = await visibleOwners(db, me, "activities");
    const { results: weekActs } = await db.prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id IN (${inList(owners)}) AND start_time >= ? AND owner_only = 0`)
      .bind(...owners, ws).all<ActivityLite>();
    const { results: weekDone } = await db.prepare(`SELECT user_id, date, kind FROM sessions WHERE user_id IN (${inList(owners)}) AND done = 1 AND date >= ? AND date <= ?`)
      .bind(...owners, ws, addDays(ws, 6)).all<{ user_id: number; date: string; kind: string }>();
    const names = await usersById(db, owners);
    const rank = (metric: ChallengeMetric) => leaderboard(owners, challengeScores(metric, owners, ws, addDays(ws, 6), weekActs, [], weekDone))
      .map((r) => ({ id: r.user_id, name: names.get(r.user_id)?.name ?? "?", value: r.value, me: r.user_id === me }));
    return c.json({
      days: streak(training, t),
      weeks: {
        training: weekStreak(training, t, 1),
        three: weekStreak(training, t, 3),
        moving: weekStreak(moving, t, 5),
      },
      milestones: milestoneBadges(myActs, training.size, (tonnes?.kg ?? 0) / 1000),
      ranking: { from: ws, sessions: rank("sessions"), minutes: rank("minutes") },
    });
  });

  // ---------- Körperwerte ----------

  const BODY_FIELDS = [
    ["weightKg", "weight_kg", 20, 400], ["bodyFatPct", "body_fat_pct", 2, 70], ["waistCm", "waist_cm", 30, 250], ["chestCm", "chest_cm", 40, 250],
    ["hipCm", "hip_cm", 40, 250], ["armCm", "arm_cm", 10, 100], ["thighCm", "thigh_cm", 20, 150],
  ] as const;

  app.get("/body", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT * FROM body_metrics WHERE user_id = ? ORDER BY date DESC LIMIT 500").bind(c.get("user").id).all();
    return c.json({ entries: results });
  });

  app.post("/body", async (c) => {
    const b = await body(c);
    const d = date(b.date ?? today());
    if (d > today()) throw new HttpError(400, "Datum liegt in der Zukunft");
    const vals = BODY_FIELDS.map(([k, , lo, hi]) => (b[k] == null || b[k] === "" ? null : Math.round(numIn(b[k], "Wert", lo, hi) * 10) / 10));
    if (vals.every((v) => v == null)) throw new HttpError(400, "Trag mindestens einen Wert ein");
    const cols = BODY_FIELDS.map(([, col]) => col);
    // Pro Tag ein Eintrag. Leere Felder überschreiben vorhandene Werte nicht.
    await c.env.DB.prepare(
      `INSERT INTO body_metrics (user_id, date, ${cols.join(", ")}, note) VALUES (?, ?, ${cols.map(() => "?").join(", ")}, ?)
       ON CONFLICT (user_id, date) DO UPDATE SET ${cols.map((x) => `${x} = COALESCE(excluded.${x}, ${x})`).join(", ")}, note = COALESCE(excluded.note, note)`,
    ).bind(c.get("user").id, d, ...vals, str(b.note, "Notiz", 200, false)).run();
    return c.json({ ok: true });
  });

  app.delete("/body/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM body_metrics WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    return c.json({ ok: true });
  });

  // ---------- Jahresrückblick ----------

  app.get("/year", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const y = Number(c.req.query("y") ?? today().slice(0, 4));
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, "Jahr ist ungültig");
    const from = `${y}-01-01`, to = `${y + 1}-01-01`;
    const [{ results: acts }, { results: lifts }, { results: metrics }, recs, { results: years }] = await Promise.all([
      db.prepare("SELECT user_id, type, title, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ? AND start_time >= ? AND start_time < ?").bind(me, from, to).all<ActivityLite & { title: string }>(),
      db.prepare("SELECT name, date, weight_kg, reps, done_sets FROM exercises WHERE user_id = ? AND date >= ? AND date < ?").bind(me, from, to).all<Lift>(),
      db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? AND date < ?").bind(me, from, to).all<DailyMetrics>(),
      db.prepare("SELECT COUNT(*) AS n FROM personal_records WHERE user_id = ? AND date >= ? AND date < ?").bind(me, from, to).first<{ n: number }>(),
      db.prepare("SELECT DISTINCT substr(start_time, 1, 4) AS y FROM activities WHERE user_id = ? ORDER BY y DESC").bind(me).all<{ y: string }>(),
    ]);
    return c.json({ ...yearReview(y, acts, lifts, metrics, recs?.n ?? 0), years: years.map((r) => Number(r.y)) });
  });

  // ---------- Plan-Generator ----------

  function genOpts(b: Record<string, unknown>) {
    const goal = String(b.goal) as Goal;
    if (!(goal in GOALS)) throw new HttpError(400, "Ziel ist ungültig");
    const weekdays = Array.isArray(b.weekdays) ? (b.weekdays as unknown[]).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    if (!weekdays.length) throw new HttpError(400, "Wähle mindestens einen Trainingstag");
    return { goal, weekdays, weeks: Math.round(numIn(b.weeks ?? 4, "Wochen", 1, 12)), beginner: !!b.beginner, start: b.start ? date(b.start) : today() };
  }

  app.post("/generator/preview", async (c) => c.json(generatePlan(genOpts(await body(c)))));

  app.post("/generator/apply", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const plan = generatePlan(genOpts(await body(c)));
    const p = await db.prepare("INSERT INTO plans (owner_id, title, goal, goal_date) VALUES (?, ?, ?, ?) RETURNING id")
      .bind(me, plan.title, plan.goal, plan.sessions.at(-1)?.date ?? null).first<{ id: number }>();
    // Vorhandene Vorlagen mit gleichem Namen weiterverwenden, damit gemerkte Gewichte bleiben
    const { results: existing } = await db.prepare("SELECT id, name FROM templates WHERE user_id = ?").bind(me).all<{ id: number; name: string }>();
    const tplIds = new Map<string, number>();
    for (const t of plan.templates) {
      const found = existing.find((e) => e.name.toLowerCase() === t.name.toLowerCase());
      if (found) {
        tplIds.set(t.key, found.id);
        continue;
      }
      const r = await db.prepare("INSERT INTO templates (user_id, name, kind, note) VALUES (?, ?, ?, ?) RETURNING id").bind(me, t.name, t.kind, t.note).first<{ id: number }>();
      tplIds.set(t.key, r!.id);
      await db.batch(t.exercises.map((e, i) => db.prepare("INSERT INTO template_exercises (template_id, position, name, sets, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?)").bind(r!.id, i, e.name, e.sets, e.reps, e.weightKg)));
    }
    const stmts = plan.sessions.map((s) => db.prepare("INSERT INTO sessions (user_id, plan_id, date, kind, title, detail, template_id, duration_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(me, p!.id, s.date, s.kind, s.title, s.detail, s.templateKey ? tplIds.get(s.templateKey) ?? null : null, s.durationMin));
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    return c.json({ planId: p!.id, sessions: plan.sessions.length, templates: plan.templates.length });
  });

  // ---------- Export als CSV ----------

  const EXPORTS: Record<string, { sql: string; cols: string[] }> = {
    aktivitaeten: { sql: "SELECT start_time, type, title, source, device, duration_s, distance_m, elevation_gain_m, avg_hr, calories FROM activities WHERE user_id = ? ORDER BY start_time", cols: ["start_time", "type", "title", "source", "device", "duration_s", "distance_m", "elevation_gain_m", "avg_hr", "calories"] },
    kraft: { sql: "SELECT date, name, sets, reps, weight_kg, done_sets FROM exercises WHERE user_id = ? ORDER BY date, id", cols: ["date", "name", "sets", "reps", "weight_kg", "done_sets"] },
    plan: { sql: "SELECT date, time, kind, title, detail, done, duration_min FROM sessions WHERE user_id = ? ORDER BY date, id", cols: ["date", "time", "kind", "title", "detail", "done", "duration_min"] },
    gesundheit: { sql: "SELECT * FROM daily_metrics WHERE user_id = ? ORDER BY date", cols: ["date", "steps", "resting_hr", "stress_avg", "body_battery_high", "body_battery_low", "hrv_avg", "sleep_s", "sleep_score", "deep_s", "light_s", "rem_s", "awake_s", "respiration"] },
    koerper: { sql: "SELECT date, weight_kg, body_fat_pct, waist_cm, chest_cm, hip_cm, arm_cm, thigh_cm, note FROM body_metrics WHERE user_id = ? ORDER BY date", cols: ["date", "weight_kg", "body_fat_pct", "waist_cm", "chest_cm", "hip_cm", "arm_cm", "thigh_cm", "note"] },
    checkin: { sql: "SELECT date, energy, sleep_feel, soreness, mood, stress, sick, sore_areas, alcohol, caffeine, caffeine_late, note FROM daily_checkins WHERE user_id = ? ORDER BY date", cols: ["date", "energy", "sleep_feel", "soreness", "mood", "stress", "sick", "sore_areas", "alcohol", "caffeine", "caffeine_late", "note"] },
    rekorde: { sql: "SELECT date, label, value, previous FROM personal_records WHERE user_id = ? ORDER BY date", cols: ["date", "label", "value", "previous"] },
  };

  app.get("/export/:file", async (c) => {
    const kind = c.req.param("file").replace(/\.csv$/, "");
    const e = EXPORTS[kind];
    if (!e) throw new HttpError(404, "Unbekannter Export");
    const { results } = await c.env.DB.prepare(e.sql).bind(c.get("user").id).all<Record<string, unknown>>();
    return new Response(toCsv(results, e.cols), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="fitcrew-${kind}-${today()}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });

  // ---------- Ziele ----------

  const periodRange = (period: string, t: string): [string, string] => {
    if (period === "week") return [weekStart(t), addDays(weekStart(t), 6)];
    if (period === "month") {
      const next = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)), 1));
      return [t.slice(0, 8) + "01", addDays(next.toISOString().slice(0, 10), -1)];
    }
    return [t.slice(0, 4) + "-01-01", t.slice(0, 4) + "-12-31"];
  };

  app.get("/goals", async (c) => {
    const me = c.get("user").id;
    const db = c.env.DB;
    const t = today();
    const { results: goals } = await db.prepare("SELECT id, metric, period, target FROM goals WHERE user_id = ? ORDER BY id").bind(me).all<{ id: number; metric: ChallengeMetric; period: string; target: number }>();
    if (!goals.length) return c.json({ goals: [] });
    const from = goals.map((g) => periodRange(g.period, t)[0]).sort()[0];
    const [{ results: acts }, { results: steps }, { results: done }] = await Promise.all([
      db.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ? AND start_time >= ?").bind(me, from).all<ActivityLite>(),
      db.prepare("SELECT user_id, date, steps FROM daily_metrics WHERE user_id = ? AND date >= ?").bind(me, from).all<{ user_id: number; date: string; steps: number | null }>(),
      db.prepare("SELECT user_id, date, kind FROM sessions WHERE user_id = ? AND done = 1 AND date >= ?").bind(me, from).all<{ user_id: number; date: string; kind: string }>(),
    ]);
    return c.json({
      goals: goals.map((g) => {
        const [a, b] = periodRange(g.period, t);
        const value = challengeScores(g.metric, [me], a, b, acts, steps, done).get(me) ?? 0;
        // Wie weit der Zeitraum schon vorbei ist, damit die App "im Plan" oder "hinterher" zeigen kann
        const total = (Date.parse(b) - Date.parse(a)) / 864e5 + 1;
        const passed = (Date.parse(t) - Date.parse(a)) / 864e5 + 1;
        return { ...g, unit: CHALLENGE_METRICS[g.metric].unit, label: CHALLENGE_METRICS[g.metric].label, from: a, to: b, value, timeShare: Math.min(1, passed / total) };
      }),
    });
  });

  app.post("/goals", async (c) => {
    const b = await body(c);
    const metric = String(b.metric);
    if (!(metric in CHALLENGE_METRICS)) throw new HttpError(400, "Messgröße ist ungültig");
    const period = String(b.period);
    if (!["week", "month", "year"].includes(period)) throw new HttpError(400, "Zeitraum ist ungültig");
    const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM goals WHERE user_id = ?").bind(c.get("user").id).first<{ n: number }>();
    if ((n?.n ?? 0) >= 12) throw new HttpError(400, "Höchstens 12 Ziele");
    await c.env.DB.prepare("INSERT INTO goals (user_id, metric, period, target) VALUES (?, ?, ?, ?)").bind(c.get("user").id, metric, period, numIn(b.target, "Ziel", 1, 10_000_000)).run();
    return c.json({ ok: true });
  });

  app.delete("/goals/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM goals WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    return c.json({ ok: true });
  });

  // ---------- Fotos zu Einheiten ----------

  app.get("/sessions/:id/photos", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT id, data, created_at FROM session_photos WHERE session_id = ? AND user_id = ? ORDER BY id").bind(Number(c.req.param("id")), c.get("user").id).all();
    return c.json({ photos: results });
  });

  app.post("/sessions/:id/photos", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const id = Number(c.req.param("id"));
    const data = typeof b.data === "string" ? b.data : "";
    if (!/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, "Bild ist ungültig");
    if (data.length > 450_000) throw new HttpError(400, "Bild ist zu groß");
    const own = await c.env.DB.prepare("SELECT (SELECT COUNT(*) FROM session_photos WHERE session_id = ?1) AS n FROM sessions WHERE id = ?1 AND user_id = ?2").bind(id, me).first<{ n: number }>();
    if (!own) throw new HttpError(404, "Einheit nicht gefunden");
    if (own.n >= 6) throw new HttpError(400, "Höchstens 6 Fotos pro Einheit");
    await c.env.DB.prepare("INSERT INTO session_photos (user_id, session_id, data) VALUES (?, ?, ?)").bind(me, id, data).run();
    return c.json({ ok: true });
  });

  app.delete("/photos/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM session_photos WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    return c.json({ ok: true });
  });

  // ---------- Verletzungs-Tagebuch ----------

  app.get("/injuries", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT * FROM injuries WHERE user_id = ? ORDER BY end_date IS NOT NULL, start_date DESC LIMIT 50").bind(c.get("user").id)
      .all<{ id: number; area: string; note: string | null; start_date: string; end_date: string | null; exercises: string }>();
    return c.json({ injuries: results.map((r) => ({ ...r, exercises: JSON.parse(r.exercises) as string[], active: r.end_date == null })) });
  });

  app.post("/injuries", async (c) => {
    const b = await body(c);
    const list = Array.isArray(b.exercises) ? (b.exercises as unknown[]).map((x) => str(x, "Übung", 80)!).slice(0, 40) : [];
    await c.env.DB.prepare("INSERT INTO injuries (user_id, area, note, start_date, exercises) VALUES (?, ?, ?, ?, ?)")
      .bind(c.get("user").id, str(b.area, "Bereich", 40), str(b.note, "Notiz", 500, false), b.start ? date(b.start) : today(), JSON.stringify(list)).run();
    return c.json({ ok: true });
  });

  app.patch("/injuries/:id", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const id = Number(c.req.param("id"));
    if ("healed" in b) await c.env.DB.prepare("UPDATE injuries SET end_date = ? WHERE id = ? AND user_id = ?").bind(b.healed ? today() : null, id, me).run();
    if ("note" in b) await c.env.DB.prepare("UPDATE injuries SET note = ? WHERE id = ? AND user_id = ?").bind(str(b.note, "Notiz", 500, false), id, me).run();
    return c.json({ ok: true });
  });

  app.delete("/injuries/:id", async (c) => {
    await c.env.DB.prepare("DELETE FROM injuries WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
    return c.json({ ok: true });
  });

  // ---------- Apple-Health-Import ----------
  // Die App liest die Export-Datei von Apple Health im Browser und schickt nur Zusammenfassungen,
  // in Paketen von höchstens 500 Einträgen. Garmin-Werte haben Vorrang, Apple Health füllt nur Lücken.

  app.post("/import/apple-health", async (c) => {
    const b = await body(c);
    const me = c.get("user").id;
    const db = c.env.DB;
    const arr = (k: string) => (Array.isArray(b[k]) ? (b[k] as Record<string, unknown>[]) : []);
    const workouts = arr("workouts"), days = arr("days"), bodyRows = arr("body");
    if (workouts.length + days.length + bodyRows.length > 500) throw new HttpError(400, "Zu viele Einträge auf einmal");
    const TYPES = ["run", "ride", "swim", "strength", "walk", "hike", "other"];
    const stmts: D1PreparedStatement[] = [];
    for (const w of workouts) {
      const start = new Date(String(w.start));
      if (isNaN(start.getTime())) continue;
      const type = TYPES.includes(String(w.type)) ? String(w.type) : "other";
      stmts.push(db.prepare(
        `INSERT INTO activities (user_id, source, external_id, type, title, device, start_time, duration_s, distance_m, elevation_gain_m, calories)
         VALUES (?, 'upload', ?, ?, ?, 'Apple Health', ?, ?, ?, ?, ?) ON CONFLICT (user_id, source, external_id) DO NOTHING`,
      ).bind(me, `ah:${start.toISOString()}:${type}`, type, str(w.title, "Titel", 120) ?? "Training", start.toISOString(),
        w.durationS == null ? null : Math.round(numIn(w.durationS, "Dauer", 0, 7 * 86400)),
        w.distanceM == null ? null : numIn(w.distanceM, "Distanz", 0, 2_000_000),
        w.elevationM == null ? null : numIn(w.elevationM, "Höhenmeter", 0, 20_000),
        w.kcal == null ? null : Math.round(numIn(w.kcal, "Kalorien", 0, 50_000))));
    }
    for (const d of days) {
      const dd = date(d.date);
      const steps = d.steps == null ? null : Math.round(numIn(d.steps, "Schritte", 0, 200_000));
      const rhr = d.restingHr == null ? null : Math.round(numIn(d.restingHr, "Ruhepuls", 20, 200));
      const sleep = d.sleepS == null ? null : Math.round(numIn(d.sleepS, "Schlaf", 0, 86400));
      stmts.push(db.prepare(
        `INSERT INTO daily_metrics (user_id, date, steps, resting_hr, sleep_s) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, date) DO UPDATE SET steps = COALESCE(steps, excluded.steps), resting_hr = COALESCE(resting_hr, excluded.resting_hr), sleep_s = COALESCE(sleep_s, excluded.sleep_s)`,
      ).bind(me, dd, steps, rhr, sleep));
    }
    for (const r of bodyRows) {
      const w = r.weightKg == null ? null : numIn(r.weightKg, "Gewicht", 20, 400);
      const f = r.bodyFatPct == null ? null : numIn(r.bodyFatPct, "Körperfett", 2, 70);
      stmts.push(db.prepare(
        `INSERT INTO body_metrics (user_id, date, weight_kg, body_fat_pct) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, date) DO UPDATE SET weight_kg = COALESCE(weight_kg, excluded.weight_kg), body_fat_pct = COALESCE(body_fat_pct, excluded.body_fat_pct)`,
      ).bind(me, date(r.date), w == null ? null : Math.round(w * 10) / 10, f == null ? null : Math.round(f * 10) / 10));
    }
    for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
    if (b.last) recordsLater(c);
    return c.json({ ok: true, count: stmts.length });
  });

  return { recordsLater };
}
