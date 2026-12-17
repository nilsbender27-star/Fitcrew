// Garmin Connect Personal API (seit Oktober 2026). Jede Person erzeugt in ihren
// Garmin-Connect-Einstellungen einen eigenen Schlüssel (30 Tage bis 1 Jahr gültig) und trägt ihn
// in der App ein. Der Schlüssel wird gegen ein Zugriffstoken (max. 24 h) getauscht.
//
// Endpunkte laut Garmins Python-Client (github.com/garmin/connect-personal-api-python).
// Die Feldnamen der Antworten sind dort nicht dokumentiert; die Zuordnung unten liest
// deshalb mehrere übliche Namen und muss mit einem echten Schlüssel geprüft werden.

import { addDays, isoDate, type DailyMetrics } from "../shared/logic";
import { decrypt, encrypt } from "./crypto";
import type { Env, User } from "./env";

const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";

export class GarminError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

async function garminFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new GarminError("Garmin ist gerade nicht erreichbar");
  }
}

export async function exchangeKey(env: Env, apiKey: string): Promise<{ token: string; exp: number }> {
  // Wie im Python-Client: Accept */*, die Antwort ist das Token als reiner Text (ein JWT).
  const res = await garminFetch(env.GARMIN_API_BASE + TOKEN_PATH, {
    method: "POST",
    headers: { Authorization: `ApiKey ${apiKey.trim()}`, Accept: "*/*" },
  });
  if (!res.ok) {
    console.error("Garmin token exchange failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw new GarminError(res.status === 401 || res.status === 403 ? "Garmin-Schlüssel ungültig oder abgelaufen" : `Garmin antwortet mit ${res.status}`, res.status);
  }
  const text = (await res.text()).trim();
  let body: Record<string, unknown> = {};
  let token: string | undefined;
  if (text.startsWith("{")) {
    body = JSON.parse(text) as Record<string, unknown>;
    token = (body.access_token ?? body.accessToken ?? body.token) as string | undefined;
  } else if (text) {
    token = text.replace(/^"|"$/g, "");
  }
  if (!token) throw new GarminError("Garmin hat kein Token geliefert");
  const now = Math.floor(Date.now() / 1000);
  let exp = Number(body.expires_at ?? body.expiresAt ?? 0);
  if (!exp && body.expires_in) exp = now + Number(body.expires_in);
  if (!exp) exp = jwtExp(token) ?? now + 3600;
  return { token, exp };
}

function jwtExp(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

async function tokenFor(env: Env, user: User): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (user.garmin_token_enc && user.garmin_token_exp && user.garmin_token_exp - now > 600) {
    return decrypt(env.ENCRYPTION_KEY, user.garmin_token_enc);
  }
  if (!user.garmin_key_enc) throw new GarminError("Kein Garmin-Schlüssel hinterlegt");
  const { token, exp } = await exchangeKey(env, await decrypt(env.ENCRYPTION_KEY, user.garmin_key_enc));
  await env.DB.prepare("UPDATE users SET garmin_token_enc = ?, garmin_token_exp = ? WHERE id = ?")
    .bind(await encrypt(env.ENCRYPTION_KEY, token), exp, user.id)
    .run();
  return token;
}

async function get<T = unknown>(env: Env, token: string, path: string): Promise<T | null> {
  const res = await garminFetch(env.GARMIN_API_BASE + path, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (res.status === 204 || res.status === 404) return null;
  if (!res.ok) throw new GarminError(`${path.split("?")[0]}: ${res.status}`, res.status);
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : null;
}

// ---------- Zuordnung der Antworten ----------

type Obj = Record<string, any>;
const num = (...vals: unknown[]): number | null => {
  for (const v of vals) if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
};
const int = (...vals: unknown[]) => {
  const n = num(...vals);
  return n == null ? null : Math.round(n);
};

const TYPE_MAP: [RegExp, string][] = [
  [/trail_running|running|treadmill|track/, "run"],
  [/cycling|biking|ride|virtual_ride|gravel|mountain/, "ride"],
  [/swim/, "swim"],
  [/strength|fitness_equipment|hiit|indoor_cardio/, "strength"],
  [/hiking/, "hike"],
  [/walking/, "walk"],
];
export function mapType(typeKey: string | undefined): string {
  const k = (typeKey ?? "").toLowerCase();
  for (const [re, t] of TYPE_MAP) if (re.test(k)) return t;
  return "other";
}

function gmtToIso(v: unknown): string | null {
  if (typeof v === "number") return new Date(v).toISOString();
  if (typeof v === "string" && v) return new Date(v.includes("T") ? v : v.replace(" ", "T") + "Z").toISOString();
  return null;
}

export type MappedActivity = {
  external_id: string;
  type: string;
  title: string;
  device: string | null;
  start_time: string;
  duration_s: number | null;
  distance_m: number | null;
  elevation_gain_m: number | null;
  avg_hr: number | null;
  calories: number | null;
};

export function mapActivity(a: Obj): MappedActivity | null {
  const id = a.activityId ?? a.id;
  const start = gmtToIso(a.startTimeGMT ?? a.startTimeGmt ?? a.beginTimestamp ?? a.startTimeLocal);
  if (id == null || !start) return null;
  return {
    external_id: String(id),
    type: mapType(a.activityType?.typeKey ?? a.activityTypeDTO?.typeKey ?? a.activityType),
    title: String(a.activityName ?? a.name ?? "Aktivität"),
    device: a.deviceName ?? a.manufacturer ?? null,
    start_time: start,
    duration_s: int(a.duration, a.movingDuration, a.elapsedDuration),
    distance_m: num(a.distance),
    elevation_gain_m: num(a.elevationGain, a.totalElevationGain),
    avg_hr: int(a.averageHR, a.averageHeartRate, a.avgHr),
    calories: int(a.calories),
  };
}

export function mapSleep(raw: Obj | null): Partial<DailyMetrics> {
  if (!raw) return {};
  const d = raw.dailySleepDTO ?? raw;
  return {
    sleep_s: int(d.sleepTimeSeconds),
    deep_s: int(d.deepSleepSeconds),
    light_s: int(d.lightSleepSeconds),
    rem_s: int(d.remSleepSeconds),
    awake_s: int(d.awakeSleepSeconds),
    sleep_score: int(d.sleepScores?.overall?.value, d.sleepScore, d.overallSleepScore),
    respiration: num(d.averageRespirationValue, d.avgSleepRespiration),
    sleep_start: tsToIso(d.sleepStartTimestampGMT),
    sleep_end: tsToIso(d.sleepEndTimestampGMT),
  };
}

/** Garmin-Zeitstempel (Millisekunden, UTC) als ISO-Zeit. */
function tsToIso(v: unknown): string | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && n > 1e12 ? new Date(n).toISOString() : null;
}

export function mapHrv(raw: Obj | null): Partial<DailyMetrics> {
  if (!raw) return {};
  const s = raw.hrvSummary ?? raw;
  return {
    hrv_avg: int(s.lastNightAvg, s.weeklyAvg),
    hrv_baseline_low: int(s.baseline?.balancedLow, s.baseline?.lowUpper),
    hrv_baseline_high: int(s.baseline?.balancedUpper),
  };
}

/** Listen nach Kalendertag (steps, stress, body battery) in eine Map date → Werte. */
export function byDate(list: unknown, pick: (o: Obj) => Partial<DailyMetrics>): Map<string, Partial<DailyMetrics>> {
  const out = new Map<string, Partial<DailyMetrics>>();
  const arr = Array.isArray(list) ? list : Array.isArray((list as Obj)?.values) ? (list as Obj).values : [];
  for (const o of arr as Obj[]) {
    const date = String(o.calendarDate ?? o.date ?? "").slice(0, 10);
    if (date) out.set(date, { ...out.get(date), ...pick(o) });
  }
  return out;
}

export const pickSteps = (o: Obj) => ({ steps: int(o.totalSteps, o.steps, o.values?.totalSteps) });
export const pickStress = (o: Obj) => ({ stress_avg: int(o.values?.overallStressLevel, o.overallStressLevel, o.averageStressLevel) });
export function pickBodyBattery(o: Obj): Partial<DailyMetrics> {
  const arr: unknown[] = o.bodyBatteryValuesArray ?? [];
  const vals = arr.map((p) => (Array.isArray(p) ? p[1] : null)).filter((v): v is number => typeof v === "number");
  return {
    body_battery_high: int(o.highest, o.bodyBatteryHighestValue, vals.length ? Math.max(...vals) : null),
    body_battery_low: int(o.lowest, o.bodyBatteryLowestValue, vals.length ? Math.min(...vals) : null),
  };
}

// ---------- Sync ----------

const METRIC_COLS = [
  "steps", "resting_hr", "stress_avg", "body_battery_high", "body_battery_low", "hrv_avg", "hrv_baseline_low",
  "hrv_baseline_high", "sleep_s", "sleep_score", "deep_s", "light_s", "rem_s", "awake_s", "respiration", "sleep_start", "sleep_end",
] as const;

const ACTIVITY_UPSERT = `INSERT INTO activities (user_id, source, external_id, type, title, device, start_time, duration_s, distance_m, elevation_gain_m, avg_hr, calories)
   VALUES (?, 'garmin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT (user_id, source, external_id) DO UPDATE SET type = excluded.type, title = excluded.title,
     duration_s = excluded.duration_s, distance_m = excluded.distance_m, elevation_gain_m = excluded.elevation_gain_m,
     avg_hr = excluded.avg_hr, calories = excluded.calories`;

/** Eine Seite Aktivitäten (neueste zuerst) holen und als Statements zurückgeben. */
async function activityPage(env: Env, token: string, userId: number, from: string, to: string, start: number, limit: number) {
  const acts = (await get<Obj[]>(env, token, `/activitylist-service/activities/search/activities?start=${start}&limit=${limit}&startDate=${from}&endDate=${to}`)) ?? [];
  const mapped = acts.map(mapActivity).filter((a): a is MappedActivity => a !== null);
  const stmts = mapped.map((a) =>
    env.DB.prepare(ACTIVITY_UPSERT).bind(userId, a.external_id, a.type, a.title, a.device, a.start_time, a.duration_s, a.distance_m, a.elevation_gain_m, a.avg_hr, a.calories),
  );
  return { stmts, fetched: Array.isArray(acts) ? acts.length : 0, imported: mapped.length };
}

/** Tageswerte (Schritte, Stress, Body Battery, Schlaf, HRV, Ruhepuls) für from..to. 3 Abrufe pro Tag plus 3. */
async function dayStmts(env: Env, token: string, userId: number, from: string, to: string) {
  const [steps, stress, bb] = await Promise.all([
    get(env, token, `/usersummary-service/stats/steps/daily/${from}/${to}`).catch(() => null),
    get(env, token, `/usersummary-service/stats/stress/daily/${from}/${to}`).catch(() => null),
    get(env, token, `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`).catch(() => null),
  ]);
  const merged = new Map<string, Partial<DailyMetrics>>();
  const mergeIn = (m: Map<string, Partial<DailyMetrics>>) => m.forEach((v, k) => merged.set(k, { ...merged.get(k), ...v }));
  mergeIn(byDate(steps, pickSteps));
  mergeIn(byDate(stress, pickStress));
  mergeIn(byDate(bb, pickBodyBattery));

  for (let d = from; d <= to; d = addDays(d, 1)) {
    const [sleep, hrv, hr] = await Promise.all([
      get<Obj>(env, token, `/sleep-service/sleep/dailySleep?date=${d}`).catch(() => null),
      get<Obj>(env, token, `/hrv-service/hrv/${d}`).catch(() => null),
      get<Obj>(env, token, `/wellness-service/wellness/dailyHeartRate?date=${d}`).catch(() => null),
    ]);
    merged.set(d, { ...merged.get(d), ...mapSleep(sleep), ...mapHrv(hrv), resting_hr: int(hr?.restingHeartRate) });
  }

  const stmts: D1PreparedStatement[] = [];
  let days = 0;
  for (const [date, m] of merged) {
    const vals = METRIC_COLS.map((c) => (m as Obj)[c] ?? null);
    if (vals.every((v) => v == null)) continue;
    days++;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO daily_metrics (user_id, date, ${METRIC_COLS.join(", ")}) VALUES (?, ?, ${METRIC_COLS.map(() => "?").join(", ")})
         ON CONFLICT (user_id, date) DO UPDATE SET ${METRIC_COLS.map((c) => `${c} = COALESCE(excluded.${c}, ${c})`).join(", ")}, updated_at = datetime('now')`,
      ).bind(userId, date, ...vals),
    );
  }
  return { stmts, days };
}

async function recordError<T>(env: Env, user: User, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await env.DB.prepare("UPDATE users SET garmin_last_error = ? WHERE id = ?").bind(msg.slice(0, 300), user.id).run();
    throw e;
  }
}

export async function syncUser(env: Env, user: User, days = 3): Promise<{ activities: number; days: number }> {
  return recordError(env, user, async () => {
    const token = await tokenFor(env, user);
    const today = isoDate(new Date());
    const from = addDays(today, -(days - 1));
    const acts = await activityPage(env, token, user.id, from, today, 0, 50);
    const dm = await dayStmts(env, token, user.id, from, today);
    const stmts = [...acts.stmts, ...dm.stmts];
    stmts.push(env.DB.prepare("UPDATE users SET garmin_last_sync = datetime('now'), garmin_last_error = NULL WHERE id = ?").bind(user.id));
    await env.DB.batch(stmts);
    return { activities: acts.imported, days: dm.days };
  });
}

/** Wie weit der Import älterer Daten zurückreicht. */
export const BACKFILL_ACTIVITY_DAYS = 730;
export const BACKFILL_METRIC_DAYS = 90;
const ACTIVITY_PAGE = 100;
/** Tage pro Aufruf: 3 Abrufe pro Tag + 4 bleiben unter dem Limit von 50 Abrufen im Free-Plan. */
const METRIC_CHUNK = 12;

/**
 * Ältere Daten in Häppchen holen, damit jeder Aufruf im Free-Plan bleibt.
 * Die App ruft das so lange auf, bis `next` null ist.
 * - activities: `cursor` ist der Offset in Garmins Aktivitätenliste (neueste zuerst).
 * - days: `cursor` ist das Datum, vor dem die nächsten Tage geholt werden.
 */
export async function backfillUser(
  env: Env,
  user: User,
  kind: "activities" | "days",
  cursor: number | string | null,
): Promise<{ imported: number; next: number | string | null }> {
  return recordError(env, user, async () => {
    const token = await tokenFor(env, user);
    const today = isoDate(new Date());
    if (kind === "activities") {
      const start = typeof cursor === "number" && cursor > 0 ? cursor : 0;
      const page = await activityPage(env, token, user.id, addDays(today, -BACKFILL_ACTIVITY_DAYS), today, start, ACTIVITY_PAGE);
      if (page.stmts.length) await env.DB.batch(page.stmts);
      return { imported: page.imported, next: page.fetched < ACTIVITY_PAGE ? null : start + ACTIVITY_PAGE };
    }
    const oldest = addDays(today, -(BACKFILL_METRIC_DAYS - 1));
    const before = typeof cursor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cursor) ? cursor : addDays(today, 1);
    const to = addDays(before, -1);
    if (to < oldest) return { imported: 0, next: null };
    const from = addDays(to, -(METRIC_CHUNK - 1)) < oldest ? oldest : addDays(to, -(METRIC_CHUNK - 1));
    const dm = await dayStmts(env, token, user.id, from, to);
    if (dm.stmts.length) await env.DB.batch(dm.stmts);
    return { imported: dm.days, next: from <= oldest ? null : from };
  });
}

export async function syncAll(env: Env): Promise<void> {
  const { results } = await env.DB.prepare("SELECT * FROM users WHERE garmin_key_enc IS NOT NULL").all<User>();
  for (const u of results) {
    try {
      await syncUser(env, u, 2);
    } catch (e) {
      console.error(`Garmin-Sync für Nutzer ${u.id} fehlgeschlagen`, e);
    }
  }
}
