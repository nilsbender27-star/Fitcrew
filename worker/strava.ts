// Strava per OAuth (developers.strava.com). Jede Person verbindet ihr eigenes Strava-Konto.
//
// Wichtig, Stravas API-Vereinbarung (Stand Juni 2026): Daten einer Person dürfen in der App
// nur ihr selbst gezeigt werden, nicht anderen Nutzern. Strava-Aktivitäten werden deshalb mit
// owner_only = 1 gespeichert und tauchen nie bei Freunden auf (Feed, Ranglisten, Challenges, Profile).
//
// Neue Strava-API-Apps laufen zuerst im „Single Player Mode“: Nur das Konto, das die API-App
// angelegt hat, kann sich verbinden. Für Freunde muss die API-App bei Strava geprüft werden.

import { addDays, isoDate, simplifyRoute } from "../shared/logic";
import { decrypt, encrypt } from "./crypto";
import type { Env, User } from "./env";

const OAUTH = "https://www.strava.com/oauth";
const API = "https://www.strava.com/api/v3";
export const STRAVA_SCOPE = "read,activity:read_all";

export class StravaError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export const stravaEnabled = (env: Env) => !!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET);

export function authorizeUrl(env: Env, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: "code",
    approval_prompt: "auto",
    scope: STRAVA_SCOPE,
    state,
  });
  return `${OAUTH}/authorize?${q}`;
}

async function stravaFetch(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new StravaError("Strava ist gerade nicht erreichbar");
  }
  if (res.status === 429) throw new StravaError("Strava-Limit erreicht, später geht es weiter", 429);
  return res;
}

type TokenResponse = { access_token: string; refresh_token: string; expires_at: number; athlete?: { id: number } };

async function tokenRequest(env: Env, params: Record<string, string>): Promise<TokenResponse> {
  const res = await stravaFetch(`${OAUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID!, client_secret: env.STRAVA_CLIENT_SECRET!, ...params }),
  });
  if (!res.ok) {
    console.error("Strava token", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw new StravaError(res.status === 400 || res.status === 401 ? "Strava-Zugriff abgelaufen oder entzogen. Bitte neu verbinden." : `Strava antwortet mit ${res.status}`, res.status);
  }
  return res.json();
}

/** Code aus dem Rücksprung gegen Tokens tauschen und speichern. */
export async function connect(env: Env, userId: number, code: string): Promise<void> {
  const t = await tokenRequest(env, { code, grant_type: "authorization_code" });
  await env.DB.prepare(
    `UPDATE users SET strava_athlete_id = ?, strava_refresh_enc = ?, strava_access_enc = ?, strava_access_exp = ?,
       strava_state = NULL, strava_last_error = NULL WHERE id = ?`,
  ).bind(t.athlete?.id ?? null, await encrypt(env.ENCRYPTION_KEY, t.refresh_token), await encrypt(env.ENCRYPTION_KEY, t.access_token), t.expires_at, userId).run();
}

/** Gültiges Zugriffstoken, bei Bedarf erneuert (Strava-Tokens gelten 6 Stunden). */
async function tokenFor(env: Env, user: User): Promise<string> {
  if (!user.strava_refresh_enc) throw new StravaError("Strava ist nicht verbunden");
  const now = Math.floor(Date.now() / 1000);
  if (user.strava_access_enc && (user.strava_access_exp ?? 0) > now + 120) return decrypt(env.ENCRYPTION_KEY, user.strava_access_enc);
  const t = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: await decrypt(env.ENCRYPTION_KEY, user.strava_refresh_enc) });
  await env.DB.prepare("UPDATE users SET strava_refresh_enc = ?, strava_access_enc = ?, strava_access_exp = ? WHERE id = ?")
    .bind(await encrypt(env.ENCRYPTION_KEY, t.refresh_token), await encrypt(env.ENCRYPTION_KEY, t.access_token), t.expires_at, user.id).run();
  user.strava_access_enc = await encrypt(env.ENCRYPTION_KEY, t.access_token);
  user.strava_access_exp = t.expires_at;
  return t.access_token;
}

/** Verbindung lösen: Zugriff bei Strava widerrufen, Tokens und alle Strava-Aktivitäten löschen. */
export async function disconnect(env: Env, user: User): Promise<void> {
  if (user.strava_refresh_enc && stravaEnabled(env)) {
    try {
      const token = await tokenFor(env, user);
      await stravaFetch(`${OAUTH}/deauthorize`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    } catch (e) {
      console.warn("Strava deauthorize", e);
    }
  }
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE users SET strava_athlete_id = NULL, strava_refresh_enc = NULL, strava_access_enc = NULL, strava_access_exp = NULL,
         strava_state = NULL, strava_last_sync = NULL, strava_last_error = NULL WHERE id = ?`,
    ).bind(user.id),
    env.DB.prepare("DELETE FROM activities WHERE user_id = ? AND external_id LIKE 'sv:%'").bind(user.id),
  ]);
}

// ---------- Zuordnung ----------

type Obj = Record<string, unknown>;

export function mapSport(sport: string): string {
  if (/Run$/.test(sport)) return "run"; // Run, TrailRun, VirtualRun
  if (/Ride$/.test(sport) || sport === "Velomobile" || sport === "Handcycle") return "ride";
  if (sport === "Swim") return "swim";
  if (sport === "WeightTraining" || sport === "Crossfit") return "strength";
  if (sport === "Walk") return "walk";
  if (sport === "Hike") return "hike";
  return "other";
}

/** Google Encoded Polyline (Strava map.summary_polyline) → [[lat, lon], ...] */
export function decodePolyline(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let result = 0, shift = 0, b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < s.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    out.push([lat / 1e5, lon / 1e5]);
  }
  return out;
}

export type MappedStrava = {
  external_id: string; type: string; title: string; start_time: string; duration_s: number | null; distance_m: number | null;
  elevation_gain_m: number | null; avg_hr: number | null; calories: number | null; route: string | null; from_garmin: boolean;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function mapStravaActivity(a: Obj): MappedStrava | null {
  const id = a.id;
  const start = new Date(String(a.start_date ?? ""));
  if ((typeof id !== "number" && typeof id !== "string") || isNaN(start.getTime())) return null;
  const poly = (a.map as Obj | undefined)?.summary_polyline;
  const pts = typeof poly === "string" && poly ? decodePolyline(poly) : [];
  const kj = num(a.kilojoules);
  const hr = num(a.average_heartrate);
  const dist = num(a.distance);
  const elev = num(a.total_elevation_gain);
  const time = num(a.moving_time) ?? num(a.elapsed_time);
  return {
    external_id: `sv:${id}`,
    type: mapSport(String(a.sport_type ?? a.type ?? "")),
    title: (typeof a.name === "string" && a.name.trim() ? a.name.trim() : "Strava-Aktivität").slice(0, 120),
    start_time: start.toISOString(),
    duration_s: time == null ? null : Math.round(time),
    distance_m: dist ? dist : null,
    elevation_gain_m: elev ? elev : null,
    avg_hr: hr == null ? null : Math.round(hr),
    // Strava liefert Arbeit in kJ (nur Rad mit Leistung). Bei rund 25 % Wirkungsgrad sind kJ ≈ kcal.
    calories: kj == null ? null : Math.round(kj),
    route: pts.length > 1 ? JSON.stringify(simplifyRoute(pts, 200)) : null,
    from_garmin: /^garmin/i.test(String(a.external_id ?? "")),
  };
}

// ---------- Sync ----------

// Doppelte vermeiden: Gibt es schon dieselbe Einheit aus einer anderen Quelle (Garmin, Upload, Apple Health)
// mit fast gleicher Startzeit, wird die Strava-Kopie nicht gespeichert. Die andere Quelle darf Freunden gezeigt werden.
const UPSERT = `INSERT INTO activities (user_id, source, external_id, type, title, device, start_time, duration_s, distance_m, elevation_gain_m, avg_hr, calories, route, owner_only)
  SELECT ?1, 'upload', ?2, ?3, ?4, 'Strava', ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1
  WHERE NOT EXISTS (
    SELECT 1 FROM activities WHERE user_id = ?1 AND (external_id IS NULL OR external_id NOT LIKE 'sv:%')
      AND ABS(strftime('%s', start_time) - strftime('%s', ?5)) <= 180
  )
  ON CONFLICT (user_id, source, external_id) DO UPDATE SET type = excluded.type, title = excluded.title, duration_s = excluded.duration_s,
    distance_m = excluded.distance_m, elevation_gain_m = excluded.elevation_gain_m, avg_hr = excluded.avg_hr, calories = excluded.calories, route = excluded.route`;

/** Löscht Strava-Kopien, zu denen später dieselbe Einheit aus Garmin oder einem Upload gekommen ist. */
export function dropStravaTwins(db: D1Database, userId: number) {
  return db.prepare(
    `DELETE FROM activities WHERE user_id = ?1 AND external_id LIKE 'sv:%' AND EXISTS (
       SELECT 1 FROM activities o WHERE o.user_id = ?1 AND (o.external_id IS NULL OR o.external_id NOT LIKE 'sv:%')
         AND ABS(strftime('%s', o.start_time) - strftime('%s', activities.start_time)) <= 180)`,
  ).bind(userId);
}

async function listPage(env: Env, user: User, after: number, before: number | null, page: number, perPage: number): Promise<Obj[]> {
  const token = await tokenFor(env, user);
  const q = new URLSearchParams({ after: String(after), page: String(page), per_page: String(perPage) });
  if (before) q.set("before", String(before));
  const res = await stravaFetch(`${API}/athlete/activities?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new StravaError("Strava-Zugriff entzogen. Bitte neu verbinden.", 401);
  if (!res.ok) throw new StravaError(`Strava antwortet mit ${res.status}`, res.status);
  const body = await res.json();
  return Array.isArray(body) ? (body as Obj[]) : [];
}

function stmtsFor(env: Env, user: User, acts: Obj[]) {
  const mapped = acts.map(mapStravaActivity).filter((a): a is MappedStrava => a !== null)
    // Kommt die Einheit ursprünglich von Garmin und ist Garmin verbunden, holt FitCrew sie dort.
    .filter((a) => !(a.from_garmin && user.garmin_key_enc));
  const stmts = mapped.map((a) => env.DB.prepare(UPSERT).bind(
    user.id, a.external_id, a.type, a.title, a.start_time, a.duration_s, a.distance_m, a.elevation_gain_m, a.avg_hr, a.calories, a.route,
  ));
  return { stmts, imported: mapped.length };
}

async function recordError<T>(env: Env, user: User, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await env.DB.prepare("UPDATE users SET strava_last_error = ? WHERE id = ?").bind(msg.slice(0, 300), user.id).run();
    throw e;
  }
}

/** Neue und geänderte Aktivitäten der letzten `days` Tage holen (1 Abruf bei bis zu 100 Aktivitäten). */
export async function syncStravaUser(env: Env, user: User, days = 3): Promise<{ activities: number }> {
  return recordError(env, user, async () => {
    const after = Math.floor(new Date(addDays(isoDate(new Date()), -days) + "T00:00:00Z").getTime() / 1000);
    let imported = 0;
    const stmts: D1PreparedStatement[] = [];
    for (let page = 1; page <= 3; page++) {
      const acts = await listPage(env, user, after, null, page, 100);
      const r = stmtsFor(env, user, acts);
      stmts.push(...r.stmts);
      imported += r.imported;
      if (acts.length < 100) break;
    }
    stmts.push(dropStravaTwins(env.DB, user.id));
    stmts.push(env.DB.prepare("UPDATE users SET strava_last_sync = datetime('now'), strava_last_error = NULL WHERE id = ?").bind(user.id));
    await env.DB.batch(stmts);
    return { activities: imported };
  });
}

export const STRAVA_BACKFILL_DAYS = 730;

/** Ältere Aktivitäten seitenweise (100 pro Aufruf). Die App ruft so lange auf, bis `next` null ist. */
export async function backfillStrava(env: Env, user: User, page: number): Promise<{ imported: number; next: number | null }> {
  return recordError(env, user, async () => {
    const after = Math.floor(Date.now() / 1000) - STRAVA_BACKFILL_DAYS * 86400;
    const p = Number.isInteger(page) && page > 0 && page < 100 ? page : 1;
    const acts = await listPage(env, user, after, null, p, 100);
    const r = stmtsFor(env, user, acts);
    await env.DB.batch([...r.stmts, dropStravaTwins(env.DB, user.id)]);
    return { imported: r.imported, next: acts.length < 100 ? null : p + 1 };
  });
}

export async function syncStravaAll(env: Env): Promise<void> {
  if (!stravaEnabled(env)) return;
  const { results } = await env.DB.prepare("SELECT * FROM users WHERE strava_refresh_enc IS NOT NULL").all<User>();
  for (const u of results) {
    try {
      await syncStravaUser(env, u, 2);
    } catch (e) {
      console.error(`Strava-Sync für Nutzer ${u.id} fehlgeschlagen`, e);
    }
  }
}
