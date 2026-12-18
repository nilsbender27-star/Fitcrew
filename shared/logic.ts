// Reine Rechenlogik ohne Datenbank, damit sie im Worker und in Tests läuft.

export type DailyMetrics = {
  date: string;
  steps?: number | null;
  resting_hr?: number | null;
  stress_avg?: number | null;
  body_battery_high?: number | null;
  body_battery_low?: number | null;
  hrv_avg?: number | null;
  hrv_baseline_low?: number | null;
  hrv_baseline_high?: number | null;
  sleep_s?: number | null;
  sleep_score?: number | null;
  deep_s?: number | null;
  light_s?: number | null;
  rem_s?: number | null;
  awake_s?: number | null;
  respiration?: number | null;
  sleep_start?: string | null;   // ISO, UTC
  sleep_end?: string | null;
};

export type ActivityLite = {
  user_id: number;
  type: string;
  start_time: string;
  duration_s?: number | null;
  distance_m?: number | null;
  elevation_gain_m?: number | null;
};

export type SessionLite = {
  id: number;
  date: string;
  kind: string;
  title: string;
  detail?: string | null;
  done: number | boolean;
};

export const SHARE_CATEGORIES = ["activities", "plan", "garmin", "sleep", "strength"] as const;
export type ShareCategory = (typeof SHARE_CATEGORIES)[number];
// Gesundheitswerte sind standardmäßig privat, den Rest sehen Freunde.
export const SHARE_DEFAULTS: Record<ShareCategory, boolean> = {
  activities: true,
  plan: true,
  strength: true,
  garmin: false,
  sleep: false,
};

// ---------- Datum ----------

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return isoDate(d);
}

/** Montag der Woche, in der `date` liegt. */
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Mo = 0
  return addDays(date, -dow);
}

export function monthStart(date: string): string {
  return date.slice(0, 8) + "01";
}

// ---------- Erholungs-Check ----------

export const RECOVERY_WEIGHTS = { sleep: 0.3, hrv: 0.2, restingHr: 0.15, bodyBattery: 0.2, stress: 0.15 } as const;

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

/** HRV relativ zur persönlichen Baseline als 0–100. */
export function hrvSubscore(m: DailyMetrics, recentHrv: number[]): number | null {
  if (m.hrv_avg == null) return null;
  let lo = m.hrv_baseline_low ?? null;
  let hi = m.hrv_baseline_high ?? null;
  if (lo == null || hi == null) {
    const vals = recentHrv.filter((v) => v > 0);
    if (vals.length < 3) return 70; // zu wenig Verlauf: neutral
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    lo = mean * 0.9;
    hi = mean * 1.1;
  }
  if (m.hrv_avg >= lo && m.hrv_avg <= hi) return 85;
  if (m.hrv_avg > hi) return 95;
  // unter der Baseline: je weiter darunter, desto schlechter
  return clamp(85 - ((lo - m.hrv_avg) / lo) * 250);
}

/**
 * Ruhepuls relativ zum eigenen Schnitt der letzten Tage als 0–100.
 * Liegt er 5 Schläge oder mehr darüber, ist das ein klares Zeichen für Müdigkeit oder einen Infekt.
 */
export function restingHrSubscore(m: DailyMetrics, recentRhr: number[]): number | null {
  if (m.resting_hr == null) return null;
  const vals = recentRhr.filter((v) => v > 0);
  if (vals.length < 3) return null; // ohne Verlauf kein Vergleich
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const diff = m.resting_hr - mean;
  if (diff <= 0) return 92;
  return clamp(Math.round(92 - diff * 10));
}

export type RecoveryFactor = { key: keyof typeof RECOVERY_WEIGHTS | "feel"; label: string; value: number; weight: number };
export type Recovery = { score: number | null; label: string; advice: string; factors: RecoveryFactor[] };

export function recovery(m: DailyMetrics | null, recentHrv: number[] = [], recentRhr: number[] = []): Recovery {
  if (!m) return { score: null, label: "keine Daten", advice: "Verbinde Garmin, dann gibt es hier jeden Morgen deinen Erholungs-Check.", factors: [] };
  const parts: RecoveryFactor[] = [];
  const sleep = m.sleep_score ?? (m.sleep_s != null ? clamp((m.sleep_s / (8 * 3600)) * 90) : null);
  if (sleep != null) parts.push({ key: "sleep", label: "Schlaf", value: Math.round(sleep), weight: RECOVERY_WEIGHTS.sleep });
  const hrv = hrvSubscore(m, recentHrv);
  if (hrv != null) parts.push({ key: "hrv", label: "HRV", value: Math.round(hrv), weight: RECOVERY_WEIGHTS.hrv });
  const rhr = restingHrSubscore(m, recentRhr);
  if (rhr != null) parts.push({ key: "restingHr", label: "Ruhepuls", value: rhr, weight: RECOVERY_WEIGHTS.restingHr });
  if (m.body_battery_high != null) parts.push({ key: "bodyBattery", label: "Body Battery", value: clamp(m.body_battery_high), weight: RECOVERY_WEIGHTS.bodyBattery });
  if (m.stress_avg != null) parts.push({ key: "stress", label: "Wenig Stress", value: clamp(100 - m.stress_avg), weight: RECOVERY_WEIGHTS.stress });
  if (parts.length === 0) return { score: null, label: "keine Daten", advice: "Für heute fehlen noch Werte von der Uhr.", factors: [] };
  const wsum = parts.reduce((a, p) => a + p.weight, 0);
  const score = Math.round(parts.reduce((a, p) => a + p.value * p.weight, 0) / wsum);
  return { score, ...rateRecovery(score, parts), factors: parts };
}

/** Einstufung und Rat zu einem Erholungs-Score, mit dem schwächsten Faktor als Hinweis. */
export function rateRecovery(score: number, parts: RecoveryFactor[]): { label: string; advice: string } {
  let label: string, advice: string;
  if (score >= 75) {
    label = "bereit";
    advice = "Gut erholt. Heute passt auch eine harte Einheit.";
  } else if (score >= 55) {
    label = "okay";
    advice = "Solide, aber nicht voll erholt. Lieber locker oder Technik.";
  } else {
    label = "erholen";
    advice = "Dein Körper braucht Pause. Ruhetag oder nur ganz locker bewegen.";
  }
  const weakest = parts.slice().sort((a, b) => a.value - b.value)[0];
  if (weakest && weakest.value < 60) advice += ` Am schwächsten ist gerade: ${weakest.label}.`;
  return { label, advice };
}

// ---------- Coach (regelbasiert) ----------

export type CoachSuggestion = {
  message: string;
  /** Die harte Einheit wird auf moveTo verschoben, an ihrem alten Tag kommt eine lockere Einheit. */
  sessionId: number;
  moveTo: string;
  easy: { date: string; kind: string; title: string; detail: string };
} | null;

const HARD = /intervall|tempo|schwelle|hart|langer lauf|long|vo2|berg/i;

/**
 * Schaut auf die letzten Nächte und die geplanten harten Einheiten der nächsten 2 Tage.
 * Nach zwei kurzen Nächten oder HRV unter Baseline wird die nächste harte Einheit entschärft.
 */
export function coachSuggestion(today: string, recent: DailyMetrics[], sessions: SessionLite[], recentHrv: number[] = []): CoachSuggestion {
  const lastNights = recent.filter((m) => m.date <= today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const shortNights = lastNights.filter((m) => m.sleep_s != null && m.sleep_s < 6.5 * 3600).length;
  const latest = lastNights[0] ?? null;
  const hrv = latest ? hrvSubscore(latest, recentHrv) : null;
  const hrvLow = hrv != null && hrv < 60;
  if (shortNights < 2 && !hrvLow) return null;

  const upcoming = sessions
    .filter((s) => !s.done && s.date >= today && s.date <= addDays(today, 2) && HARD.test(s.title + " " + (s.detail ?? "")))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (upcoming.length === 0) return null;
  const s = upcoming[0];

  const reasons: string[] = [];
  if (shortNights >= 2) reasons.push(`${shortNights} der letzten 3 Nächte waren unter 6,5 Stunden`);
  if (hrvLow) reasons.push("deine HRV liegt unter deinem Normalbereich");
  const message = `${reasons.join(" und ")}. Ich würde „${s.title}“ um einen Tag schieben und stattdessen locker trainieren.`;
  return {
    message: message.charAt(0).toUpperCase() + message.slice(1),
    sessionId: s.id,
    moveTo: addDays(s.date, 1),
    easy: { date: s.date, kind: "run", title: "Lockerer Lauf", detail: "Zone 2, 30 bis 45 min (vom Coach angepasst)" },
  };
}

// ---------- Serien, Abzeichen, Duelle ----------

/** Aufeinanderfolgende Tage bis heute (oder gestern), an denen `active` true ist. */
export function streak(activeDates: Set<string>, today: string): number {
  let d = activeDates.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (activeDates.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export function activeDays(acts: ActivityLite[], metrics: DailyMetrics[], minSteps = 10000): Set<string> {
  const s = new Set<string>();
  for (const a of acts) s.add(a.start_time.slice(0, 10));
  for (const m of metrics) if ((m.steps ?? 0) >= minSteps) s.add(m.date);
  return s;
}

export type Badge = { id: string; name: string; earned: boolean };

export function badges(acts: ActivityLite[], metrics: DailyMetrics[]): Badge[] {
  const runs = acts.filter((a) => a.type === "run");
  const longest = Math.max(0, ...runs.map((a) => a.distance_m ?? 0));
  const tenK = runs.some((a) => (a.distance_m ?? 0) >= 10000 && (a.duration_s ?? Infinity) / ((a.distance_m ?? 1) / 1000) <= 288);
  const byMonth = new Map<string, number>();
  for (const a of acts) byMonth.set(a.start_time.slice(0, 7), (byMonth.get(a.start_time.slice(0, 7)) ?? 0) + (a.distance_m ?? 0));
  const byDayElev = new Map<string, number>();
  for (const a of acts) byDayElev.set(a.start_time.slice(0, 10), (byDayElev.get(a.start_time.slice(0, 10)) ?? 0) + (a.elevation_gain_m ?? 0));
  const early = acts.some((a) => {
    const h = new Date(a.start_time).getUTCHours();
    return h >= 3 && h < 6; // ca. vor 7 Uhr deutscher Zeit
  });
  const goodSleepWeek = (() => {
    const sorted = metrics.filter((m) => m.sleep_s != null).sort((a, b) => a.date.localeCompare(b.date));
    let run = 0;
    for (const m of sorted) {
      run = (m.sleep_s ?? 0) >= 7.5 * 3600 ? run + 1 : 0;
      if (run >= 7) return true;
    }
    return false;
  })();
  return [
    { id: "hm", name: "Erster Halbmarathon", earned: longest >= 21097 },
    { id: "10k48", name: "10 km unter 48 min", earned: tenK },
    { id: "100km", name: "100 km in einem Monat", earned: [...byMonth.values()].some((v) => v >= 100000) },
    { id: "early", name: "Frühaufsteher", earned: early },
    { id: "1000hm", name: "1.000 hm an einem Tag", earned: [...byDayElev.values()].some((v) => v >= 1000) },
    { id: "sleep", name: "7 Nächte über 7,5 h", earned: goodSleepWeek },
    { id: "marathon", name: "Marathon", earned: longest >= 42195 },
  ];
}

export type Leader = { user_id: number; value: number };

export function leaderboard(userIds: number[], values: Map<number, number>): Leader[] {
  return userIds.map((id) => ({ user_id: id, value: values.get(id) ?? 0 })).sort((a, b) => b.value - a.value);
}

export function sumBy(acts: ActivityLite[], from: string, to: string, field: "distance_m" | "elevation_gain_m", types?: string[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const a of acts) {
    const d = a.start_time.slice(0, 10);
    if (d < from || d > to) continue;
    if (types && !types.includes(a.type)) continue;
    m.set(a.user_id, (m.get(a.user_id) ?? 0) + (a[field] ?? 0));
  }
  return m;
}

// ---------- Monatsüberblick ----------

/** Anzahl Tage im Monat "YYYY-MM". */
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Monat "YYYY-MM" um n Monate verschoben. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export type MonthTypeStat = { type: string; count: number; distance_m: number; duration_s: number };

export type MonthStats = {
  /** Zeitraum, der eingerechnet wurde (bei laufendem Monat bis heute). */
  from: string;
  to: string;
  activities: { count: number; distance_m: number; duration_s: number; elevation_gain_m: number; calories: number; activeDays: number; byType: MonthTypeStat[] };
  /** Tage mit Garmin-Werten im Zeitraum. */
  days: number;
  steps: { total: number | null; avg: number | null; days10k: number };
  sleep: { avg_s: number | null; avgScore: number | null; nights: number; nights7h: number };
  restingHr: number | null;
  hrv: number | null;
  stress: number | null;
  bodyBattery: number | null;
};

const avg = (vals: (number | null | undefined)[]): number | null => {
  const v = vals.filter((x): x is number => x != null && Number.isFinite(x) && x > 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const avgAllowZero = (vals: (number | null | undefined)[]): number | null => {
  const v = vals.filter((x): x is number => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Summen und Durchschnitte für den Zeitraum from..to (beide inklusive, YYYY-MM-DD). */
export function periodStats(from: string, to: string, acts: (ActivityLite & { calories?: number | null })[], metrics: DailyMetrics[]): MonthStats {
  const a = acts.filter((x) => {
    const d = x.start_time.slice(0, 10);
    return d >= from && d <= to;
  });
  const m = metrics.filter((x) => x.date >= from && x.date <= to);
  const byType = new Map<string, MonthTypeStat>();
  for (const x of a) {
    const t = byType.get(x.type) ?? { type: x.type, count: 0, distance_m: 0, duration_s: 0 };
    t.count++;
    t.distance_m += x.distance_m ?? 0;
    t.duration_s += x.duration_s ?? 0;
    byType.set(x.type, t);
  }
  const stepDays = m.filter((x) => x.steps != null);
  const nights = m.filter((x) => (x.sleep_s ?? 0) > 0);
  return {
    from,
    to,
    activities: {
      count: a.length,
      distance_m: a.reduce((s, x) => s + (x.distance_m ?? 0), 0),
      duration_s: a.reduce((s, x) => s + (x.duration_s ?? 0), 0),
      elevation_gain_m: a.reduce((s, x) => s + (x.elevation_gain_m ?? 0), 0),
      calories: a.reduce((s, x) => s + (x.calories ?? 0), 0),
      activeDays: new Set(a.map((x) => x.start_time.slice(0, 10))).size,
      byType: [...byType.values()].sort((p, q) => q.count - p.count || q.distance_m - p.distance_m),
    },
    days: m.length,
    steps: {
      total: stepDays.length ? stepDays.reduce((s, x) => s + (x.steps ?? 0), 0) : null,
      avg: avgAllowZero(stepDays.map((x) => x.steps)),
      days10k: stepDays.filter((x) => (x.steps ?? 0) >= 10000).length,
    },
    sleep: {
      avg_s: avg(nights.map((x) => x.sleep_s)),
      avgScore: avg(nights.map((x) => x.sleep_score)),
      nights: nights.length,
      nights7h: nights.filter((x) => (x.sleep_s ?? 0) >= 7 * 3600).length,
    },
    restingHr: avg(m.map((x) => x.resting_hr)),
    hrv: avg(m.map((x) => x.hrv_avg)),
    stress: avgAllowZero(m.map((x) => x.stress_avg)),
    bodyBattery: avg(m.map((x) => x.body_battery_high)),
  };
}

/**
 * Monat "YYYY-MM" und Vergleich zum Vormonat. Läuft der Monat noch (today liegt darin),
 * zählt er bis heute, und der Vormonat wird über dieselben Tage verglichen (1. bis heute),
 * damit Summen fair bleiben.
 */
export function monthOverview(month: string, today: string, acts: (ActivityLite & { calories?: number | null })[], metrics: DailyMetrics[]) {
  const from = month + "-01";
  const last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const running = today >= from && today <= last;
  const to = running ? today : last;
  const prevMonth = addMonths(month, -1);
  const prevLastDay = daysInMonth(prevMonth);
  const prevTo = `${prevMonth}-${String(running ? Math.min(Number(today.slice(8, 10)), prevLastDay) : prevLastDay).padStart(2, "0")}`;
  return {
    month,
    running,
    current: periodStats(from, to, acts, metrics),
    previous: periodStats(prevMonth + "-01", prevTo, acts, metrics),
  };
}

/**
 * Woche ab Montag `week` (YYYY-MM-DD) und Vergleich zur Vorwoche. Läuft die Woche noch,
 * zählt sie bis heute, und die Vorwoche wird über dieselben Wochentage verglichen.
 */
export function weekOverview(week: string, today: string, acts: (ActivityLite & { calories?: number | null })[], metrics: DailyMetrics[]) {
  const from = weekStart(week);
  const last = addDays(from, 6);
  const running = today >= from && today <= last;
  const to = running ? today : last;
  const prevFrom = addDays(from, -7);
  return {
    week: from,
    running,
    current: periodStats(from, to, acts, metrics),
    previous: periodStats(prevFrom, addDays(to, -7), acts, metrics),
  };
}

/** Veränderung in Prozent, null wenn kein sinnvoller Vergleich möglich ist. */
export function pctChange(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

// ---------- Bestzeiten (aus Ø-Pace geschätzt) ----------

export function bestEfforts(acts: ActivityLite[]): { label: string; seconds: number }[] {
  const targets: [string, number][] = [["5 km", 5000], ["10 km", 10000], ["Halbmarathon", 21097.5], ["Marathon", 42195]];
  const runs = acts.filter((a) => a.type === "run" && a.distance_m && a.duration_s);
  const out: { label: string; seconds: number }[] = [];
  for (const [label, dist] of targets) {
    const cands = runs.filter((a) => (a.distance_m as number) >= dist);
    if (!cands.length) continue;
    const best = Math.min(...cands.map((a) => ((a.duration_s as number) / (a.distance_m as number)) * dist));
    out.push({ label, seconds: Math.round(best) });
  }
  return out;
}

// ---------- Formatierung ----------

export function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function fmtHours(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")} h`;
}

export function fmtPace(durationS: number, distanceM: number): string {
  if (!distanceM) return "–";
  const secPerKm = durationS / (distanceM / 1000);
  return `${Math.floor(secPerKm / 60)}:${String(Math.round(secPerKm % 60)).padStart(2, "0")} /km`;
}

/** Douglas-Peucker light: jeden n-ten Punkt behalten, max. `max` Punkte. */
export function simplifyRoute(points: [number, number][], max = 200): [number, number][] {
  if (points.length <= max) return points;
  const step = points.length / max;
  const out: [number, number][] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.floor(i * step)]);
  out.push(points[points.length - 1]);
  return out.map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]);
}
