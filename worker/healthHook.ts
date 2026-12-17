// Apple Health über einen iOS-Kurzbefehl. Eine Web-App kann HealthKit nicht lesen, die Kurzbefehle-App schon.
// Der Kurzbefehl liest Tageswerte aus Health und schickt sie per „Inhalte von URL abrufen“ an einen
// geheimen Link: /api/hook/health/<token>. Gespeichert wird nur der SHA-256-Hash des Tokens.
//
// Dieser Pfad läuft ohne Cloudflare-Access-Login (der Kurzbefehl kann sich dort nicht anmelden).
// Dafür braucht es in Access eine eigene App für /api/hook mit der Regel „Bypass“ (siehe README).

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newHookToken(): string {
  const raw = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Zahl aus dem Kurzbefehl lesen. Meist kommt eine echte Zahl. Steckt der Wert in einem Textfeld, kann er
 * deutsch formatiert sein ("8.214" Schritte, "7,5" Stunden) oder eine Einheit tragen ("72 count/min").
 */
export function parseNum(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (Array.isArray(v)) {
    const nums = v.map(parseNum).filter((x): x is number => x != null);
    return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
  }
  if (typeof v !== "string") return null;
  const m = v.replace(/\s/g, "").match(/^-?[\d.,]+/);
  if (!m) return null;
  let t = m[0];
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); // 8.214 → 8214
  else if (/^-?\d{1,3}(,\d{3})+$/.test(t) && !/,\d{1,2}$/.test(t)) t = t.replace(/,/g, ""); // 8,214 → 8214
  else t = t.replace(",", "."); // 7,5 → 7.5
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Schlafdauer in Sekunden. Der Kurzbefehl schickt je nach iOS-Version eine Zahl (Minuten, Sekunden oder Stunden)
 * oder einen Dauer-Text wie "7 Std. 30 Min.", "7 hr 30 min" oder "7:30".
 */
export function parseSleepS(v: unknown, unit: "min" | "h"): number | null {
  if (typeof v === "string") {
    const t = v.trim();
    const hm = t.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (hm) return Number(hm[1]) * 3600 + Number(hm[2]) * 60;
    const h = t.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|std|stunden?)\b\.?/i);
    const m = t.match(/(\d+)\s*(?:m|min|minuten?)\b\.?/i);
    if (h || m) return (h ? Number(h[1].replace(",", ".")) * 3600 : 0) + (m ? Number(m[1]) * 60 : 0);
  }
  const n = parseNum(v);
  if (n == null || n <= 0) return null;
  if (unit === "h" || n <= 24) return n * 3600;   // 7,5 → Stunden
  if (n <= 24 * 60) return n * 60;                // 450 → Minuten
  return n;                                       // 27000 → Sekunden
}

export type HookDay = { date: string; steps: number | null; restingHr: number | null; sleepS: number | null; weightKg: number | null; bodyFatPct: number | null };

const inRange = (n: number | null, min: number, max: number) => (n != null && n >= min && n <= max ? n : null);

/** Datum im Format YYYY-MM-DD aus dem Kurzbefehl, sonst „heute“ in der Zeitzone der Person. */
export function hookDate(v: unknown, tz: string, now = new Date()): string {
  if (typeof v === "string") {
    const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const de = v.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (de) return `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}`;
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Liest die Werte, die der Kurzbefehl schickt. Unbekanntes und Unplausibles wird ignoriert. */
export function parseHookBody(b: Record<string, unknown>, tz: string, now = new Date()): HookDay {
  const sleepMin = b.sleepMin ?? b.schlafMin ?? b.sleep;
  const sleepH = b.sleepH ?? b.sleepHours ?? b.schlafH;
  const sleepS = sleepMin != null ? parseSleepS(sleepMin, "min") : sleepH != null ? parseSleepS(sleepH, "h") : null;
  let fat = parseNum(b.bodyFatPct ?? b.koerperfett);
  if (fat != null && fat > 0 && fat < 1) fat *= 100; // Health liefert manchmal 0,18 statt 18 %
  const steps = inRange(parseNum(b.steps ?? b.schritte), 0, 200_000);
  const rhr = inRange(parseNum(b.restingHr ?? b.ruhepuls), 20, 200);
  const kg = inRange(parseNum(b.weightKg ?? b.gewicht), 20, 400);
  return {
    date: hookDate(b.date ?? b.datum, tz, now),
    steps: steps == null ? null : Math.round(steps),
    restingHr: rhr == null ? null : Math.round(rhr),
    sleepS: inRange(sleepS == null ? null : Math.round(sleepS), 0, 86400),
    weightKg: kg == null ? null : Math.round(kg * 10) / 10,
    bodyFatPct: inRange(fat == null ? null : Math.round(fat * 10) / 10, 2, 70),
  };
}

/**
 * Speichert einen Tag. Ist Garmin verbunden, füllt Apple Health nur Lücken (wie beim Datei-Import).
 * Ohne Garmin gewinnt der neueste Wert, Schritte steigen nur (der Kurzbefehl läuft evtl. mehrmals am Tag).
 */
export function hookStatements(db: D1Database, userId: number, garmin: boolean, d: HookDay): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [];
  if (d.steps != null || d.restingHr != null || d.sleepS != null) {
    const set = garmin
      ? "steps = COALESCE(steps, excluded.steps), resting_hr = COALESCE(resting_hr, excluded.resting_hr), sleep_s = COALESCE(sleep_s, excluded.sleep_s)"
      : `steps = CASE WHEN excluded.steps IS NULL THEN steps ELSE MAX(COALESCE(steps, 0), excluded.steps) END,
         resting_hr = COALESCE(excluded.resting_hr, resting_hr), sleep_s = COALESCE(excluded.sleep_s, sleep_s)`;
    stmts.push(db.prepare(
      `INSERT INTO daily_metrics (user_id, date, steps, resting_hr, sleep_s) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, date) DO UPDATE SET ${set}, updated_at = datetime('now')`,
    ).bind(userId, d.date, d.steps, d.restingHr, d.sleepS));
  }
  if (d.weightKg != null || d.bodyFatPct != null) {
    stmts.push(db.prepare(
      `INSERT INTO body_metrics (user_id, date, weight_kg, body_fat_pct) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, date) DO UPDATE SET weight_kg = COALESCE(excluded.weight_kg, weight_kg), body_fat_pct = COALESCE(excluded.body_fat_pct, body_fat_pct)`,
    ).bind(userId, d.date, d.weightKg, d.bodyFatPct));
  }
  stmts.push(db.prepare("UPDATE users SET health_hook_last = datetime('now') WHERE id = ?").bind(userId));
  return stmts;
}
