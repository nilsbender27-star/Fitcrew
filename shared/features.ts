// Rechenlogik für Tagesplaner, Zeit-Optimierer, Rekorde, Challenges, Serien und Jahresrückblick.
// Ohne Datenbank, damit sie im Worker und in Tests läuft.

import { addDays, bestEfforts, weekStart, type ActivityLite, type DailyMetrics, type Recovery } from "./logic";
import { doneSetsOf, doneVolume } from "./sets";

// ---------- Uhrzeiten ----------

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMin = (m: number) => {
  const v = Math.max(0, Math.min(Math.round(m), 24 * 60 - 1));
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};

/** Datum und Uhrzeit eines Zeitpunkts in einer Zeitzone, z. B. { date: "2026-12-17", time: "18:05" }. */
export function localParts(at: Date, tz: string): { date: string; time: string; minutes: number } {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const time = `${p.hour}:${p.minute}`;
  return { date: `${p.year}-${p.month}-${p.day}`, time, minutes: toMin(time) };
}

/** Übliche Aufwach- und Schlafenszeit aus den letzten Nächten (Median), in Minuten nach Mitternacht. */
export function sleepRhythm(nights: Pick<DailyMetrics, "sleep_start" | "sleep_end">[], tz: string): { wake: number | null; bed: number | null } {
  const median = (xs: number[]) => {
    if (xs.length < 3) return null;
    const s = xs.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const wake = nights.filter((n) => n.sleep_end).map((n) => localParts(new Date(n.sleep_end!), tz).minutes);
  // Schlafenszeit nach Mitternacht (z. B. 0:30) als 24:30 zählen, damit der Median stimmt
  const bed = nights.filter((n) => n.sleep_start).map((n) => {
    const m = localParts(new Date(n.sleep_start!), tz).minutes;
    return m < 12 * 60 ? m + 24 * 60 : m;
  });
  const b = median(bed);
  return { wake: median(wake), bed: b == null ? null : Math.min(b, 24 * 60 - 1) };
}

// ---------- Erholungs-Hinweis ----------

export const HARD_RE = /intervall|tempo|schwelle|hart|langer lauf|long|vo2|berg|sprint|wettkampf|race|max/i;
const isHard = (s: { kind: string; title: string; detail?: string | null }) =>
  HARD_RE.test(`${s.title} ${s.detail ?? ""}`) || (s.kind === "strength" && /schwer|max|1rm|heavy/i.test(`${s.title} ${s.detail ?? ""}`));

export type DayHint = { tone: "hard" | "easy" | "rest" | "none"; title: string; text: string };

/** Sagt aus Erholungs-Score (Schlaf, Ruhepuls, HRV, ...) und den Einheiten des Tages, ob heute hart oder locker passt. */
export function dayHint(r: Recovery, sessions: { kind: string; title: string; detail?: string | null; done?: number | boolean }[]): DayHint {
  if (r.score == null) return { tone: "none", title: "Noch keine Werte von heute", text: "Sobald Schlaf und Ruhepuls von der Uhr da sind, steht hier, ob heute ein harter oder lockerer Tag passt." };
  const open = sessions.filter((s) => !s.done && s.kind !== "rest");
  const hard = open.filter(isHard);
  const weak = r.factors.filter((f) => f.value < 60).map((f) => f.label);
  const why = weak.length ? ` Am schwächsten: ${weak.join(", ")}.` : "";
  if (r.score >= 75) {
    return {
      tone: "hard",
      title: "Heute passt ein harter Tag",
      text: (hard.length ? `Gute Voraussetzungen für „${hard[0].title}“.` : open.length ? "Du bist gut erholt. Wenn du willst, darf es heute auch intensiver sein." : "Du bist gut erholt. Ein guter Tag für Intervalle, Tempo oder schwere Sätze.") + why,
    };
  }
  if (r.score >= 55) {
    return {
      tone: "easy",
      title: "Heute lieber locker",
      text: (hard.length ? `„${hard[0].title}“ würde ich heute ruhiger angehen oder auf morgen schieben.` : "Lockeres Training, Technik oder Zone 2 passen heute am besten.") + why,
    };
  }
  return {
    tone: "rest",
    title: "Heute Pause oder nur ganz locker",
    text: (open.length ? `Dein Körper ist noch nicht erholt. Statt „${open[0].title}“ lieber Spaziergang oder Mobility.` : "Dein Körper ist noch nicht erholt. Spaziergang oder Mobility, mehr nicht.") + why,
  };
}

// ---------- Zeit-Optimierer ----------

export const DEFAULT_DURATION: Record<string, number> = { run: 60, strength: 60, ride: 90, swim: 45, mobility: 20, walk: 45, hike: 180, other: 60 };
export type Prefer = "morning" | "noon" | "evening" | "any";
const PREFER_WINDOW: Record<Exclude<Prefer, "any">, [number, number]> = { morning: [6 * 60, 10 * 60], noon: [11 * 60, 14 * 60], evening: [16 * 60 + 30, 20 * 60] };
export const PREFER_LABEL: Record<Prefer, string> = { morning: "morgens", noon: "mittags", evening: "abends", any: "egal" };

export type Block = { start: number; end: number; title: string };
export type PlanItem = { id: number; kind: string; title: string; detail?: string | null; durationMin?: number | null };
export type Suggestion = { sessionId: number; start: string; end: string; reason: string } | { sessionId: number; start: null; end: null; reason: string };

/** Freie Zeitfenster zwischen `from` und `to`, mit Puffer um belegte Blöcke. */
export function freeSlots(from: number, to: number, busy: Block[], buffer = 15): { start: number; end: number }[] {
  const sorted = busy.map((b) => ({ start: b.start - buffer, end: b.end + buffer })).sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  let cur = from;
  for (const b of sorted) {
    if (b.end <= cur) continue;
    if (b.start > cur) out.push({ start: cur, end: Math.min(b.start, to) });
    cur = Math.max(cur, b.end);
    if (cur >= to) break;
  }
  if (cur < to) out.push({ start: cur, end: to });
  return out.filter((s) => s.end - s.start >= 10);
}

/**
 * Verteilt Einheiten ohne Uhrzeit auf die freien Zeiten eines Tages.
 * Regeln: Puffer von 15 min um Termine, Lieblingszeit zuerst, harte Einheiten nicht in den letzten
 * 3 Stunden vor dem Schlafengehen, heute nichts vor „jetzt“, Start auf Viertelstunden gerundet.
 */
export function optimizeDay(opts: {
  dayStart: number; dayEnd: number; busy: Block[]; items: PlanItem[]; prefer: Prefer; now?: number | null; bedtime?: number | null;
}): Suggestion[] {
  const busy = opts.busy.slice();
  const earliest = Math.max(opts.dayStart, opts.now != null ? Math.ceil((opts.now + 15) / 15) * 15 : 0);
  const out: Suggestion[] = [];
  // Lange und harte Einheiten zuerst, damit sie die besten Fenster bekommen
  const items = opts.items.slice().sort((a, b) => Number(isHard(b)) - Number(isHard(a)) || dur(b) - dur(a));
  for (const it of items) {
    const d = dur(it);
    const hard = isHard(it);
    const latestEnd = hard && opts.bedtime != null ? Math.min(opts.dayEnd, opts.bedtime - 180) : opts.dayEnd;
    const slots = freeSlots(earliest, latestEnd, busy).filter((s) => s.end - roundUp(s.start) >= d);
    if (!slots.length) {
      const total = freeSlots(earliest, opts.dayEnd, busy).reduce((a, s) => a + s.end - s.start, 0);
      out.push({ sessionId: it.id, start: null, end: null, reason: total >= d && hard ? "Nur noch spät am Abend frei, zu nah am Schlafen für eine harte Einheit." : `Heute ist kein Fenster mit ${d} Minuten frei.` });
      continue;
    }
    let start: number | null = null;
    let reason = "";
    if (opts.prefer !== "any") {
      const [ws, we] = PREFER_WINDOW[opts.prefer];
      for (const s of slots) {
        const st = roundUp(Math.max(s.start, ws));
        if (st + d <= Math.min(s.end, Math.max(we, ws + d))) {
          start = st;
          reason = `${PREFER_LABEL[opts.prefer]} frei, wie du es magst`;
          break;
        }
      }
    }
    if (start == null) {
      // Größtes freies Fenster nehmen: dann bleibt drumherum am meisten Luft
      const best = slots.slice().sort((a, b) => b.end - b.start - (a.end - a.start))[0];
      start = roundUp(best.start);
      reason = opts.prefer !== "any" ? `${PREFER_LABEL[opts.prefer]} ist nichts frei, das ist das größte freie Fenster` : "größtes freies Fenster des Tages";
    }
    if (hard && opts.bedtime != null) reason += ", mit genug Abstand zum Schlafen";
    busy.push({ start, end: start + d, title: it.title });
    out.push({ sessionId: it.id, start: fromMin(start), end: fromMin(start + d), reason: reason.charAt(0).toUpperCase() + reason.slice(1) });
  }
  return out;
}

const dur = (it: PlanItem) => it.durationMin ?? DEFAULT_DURATION[it.kind] ?? 60;
const roundUp = (m: number) => Math.ceil(m / 15) * 15;

/** Freie Minuten pro Tag, für den Wochen-Tipp des Zeit-Optimierers. */
export function freeMinutes(dayStart: number, dayEnd: number, busy: Block[]): number {
  return freeSlots(dayStart, dayEnd, busy).reduce((a, s) => a + s.end - s.start, 0);
}

// ---------- Persönliche Rekorde ----------

export type Lift = { name: string; date: string; weight_kg: number; reps: number; done_sets: number; sets?: number; set_detail?: string | null };

/** Sätze, die geschafft sind. Ohne Angabe der Satzzahl (ältere Aufrufer) gelten alle geschafften Sätze als gleich. */
const liftSets = (l: Lift) => doneSetsOf({ ...l, sets: l.sets ?? l.done_sets });
const liftVolume = (l: Lift) => doneVolume({ ...l, sets: l.sets ?? l.done_sets });
/** Schwerstes Gewicht unter den geschafften Sätzen. */
const topKg = (l: Lift) => Math.max(0, ...liftSets(l).map((s) => s.kg));
export type PR = { key: string; label: string; value: number; date: string; activityId: number | null; lowerIsBetter: boolean };
type ActWithId = ActivityLite & { id: number };

/** Alle Bestwerte aus Aktivitäten und Kraft-Log. Bei Gleichstand zählt das frühere Datum. */
export function computeRecords(acts: ActWithId[], lifts: Lift[]): PR[] {
  const out: PR[] = [];
  const best = (key: string, label: string, list: { v: number; date: string; id: number | null }[], lowerIsBetter = false) => {
    const valid = list.filter((x) => x.v > 0);
    if (!valid.length) return;
    const b = valid.reduce((a, x) => (lowerIsBetter ? x.v < a.v : x.v > a.v) || (x.v === a.v && x.date < a.date) ? x : a);
    out.push({ key, label, value: b.v, date: b.date, activityId: b.id, lowerIsBetter });
  };
  const runs = acts.filter((a) => a.type === "run");
  const rides = acts.filter((a) => a.type === "ride");
  const day = (a: ActivityLite) => a.start_time.slice(0, 10);
  best("run_longest", "Längster Lauf", runs.map((a) => ({ v: a.distance_m ?? 0, date: day(a), id: a.id })));
  best("ride_longest", "Längste Radtour", rides.map((a) => ({ v: a.distance_m ?? 0, date: day(a), id: a.id })));
  best("elev_max", "Meiste Höhenmeter in einer Einheit", acts.map((a) => ({ v: a.elevation_gain_m ?? 0, date: day(a), id: a.id })));
  best("duration_max", "Längste Einheit", acts.map((a) => ({ v: a.duration_s ?? 0, date: day(a), id: a.id })));
  for (const [label, dist, key] of [["5 km", 5000, "est_5k"], ["10 km", 10000, "est_10k"], ["Halbmarathon", 21097.5, "est_hm"], ["Marathon", 42195, "est_m"]] as const) {
    best(key, `Bestzeit ${label}`, runs.filter((a) => (a.distance_m ?? 0) >= dist && a.duration_s).map((a) => ({
      v: Math.round(((a.duration_s as number) / (a.distance_m as number)) * dist), date: day(a), id: a.id,
    })), true);
  }
  const names = [...new Set(lifts.filter((l) => l.done_sets > 0 && topKg(l) > 0).map((l) => l.name.trim()))];
  for (const n of names) {
    best(`kg:${n.toLowerCase()}`, `${n}: schwerstes Gewicht`, lifts.filter((l) => l.name.trim() === n && l.done_sets > 0).map((l) => ({ v: topKg(l), date: l.date, id: null })));
  }
  return out;
}

/** Ob `next` den gespeicherten Rekord schlägt. */
export function beats(next: PR, stored: { value: number } | undefined): boolean {
  if (!stored) return true;
  return next.lowerIsBetter ? next.value < stored.value - 0.5 : next.value > stored.value + 1e-9;
}

/** Text für Rekorde: Zeiten als h:mm:ss, Distanzen in km, Gewichte in kg. */
export function fmtRecord(key: string, v: number): string {
  if (key.startsWith("est_") || key === "duration_max") {
    const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = Math.round(v % 60);
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")} h` : `${m}:${String(s).padStart(2, "0")} min`;
  }
  if (key.endsWith("_longest")) return `${(v / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} km`;
  if (key === "elev_max") return `${Math.round(v).toLocaleString("de-DE")} hm`;
  return `${v.toLocaleString("de-DE")} kg`;
}

// ---------- Fortschritt pro Übung ----------

/** Geschätztes Maximalgewicht für eine Wiederholung (Epley). */
export const e1rm = (kg: number, reps: number) => (reps <= 1 ? kg : Math.round(kg * (1 + reps / 30) * 10) / 10);

export type ProgressPoint = { date: string; kg: number; e1rm: number; volume: number; reps: number };

/** Ein Punkt pro Trainingstag: schwerstes Gewicht, bestes geschätztes 1RM und Volumen der geschafften Sätze. */
export function exerciseProgress(lifts: Lift[]): ProgressPoint[] {
  const byDay = new Map<string, ProgressPoint>();
  for (const l of lifts) {
    if (l.done_sets <= 0) continue;
    const p = byDay.get(l.date) ?? { date: l.date, kg: 0, e1rm: 0, volume: 0, reps: 0 };
    for (const s of liftSets(l)) {
      if (s.kg > p.kg || (s.kg === p.kg && s.reps > p.reps)) (p.kg = s.kg), (p.reps = s.reps);
      p.e1rm = Math.max(p.e1rm, e1rm(s.kg, s.reps));
    }
    p.volume += liftVolume(l);
    byDay.set(l.date, p);
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type ExerciseStat = {
  name: string; days: number; first: string; last: string; sets: number; volume: number;
  bestKg: number; bestE1rm: number; bestReps: number; lastKg: number; lastReps: number;
  /** Geschätztes 1RM vom letzten Training im Vergleich zum ersten, in Prozent. Null bei nur einem Training. */
  changePct: number | null;
  /** Bestes 1RM der letzten 4 Wochen ist ein neuer Bestwert. */
  rising: boolean;
};
type Period = { days: number; sets: number; volume: number };
export type StrengthStats = { exercises: ExerciseStat[]; weeks: ({ week: string } & Period)[]; last30: Period; prev30: Period };

/** Statistik über alle Übungen: pro Übung Bestwerte und Entwicklung, dazu Wochen-Volumen und die letzten 30 Tage. */
export function strengthStats(lifts: Lift[], today: string, weekCount = 12): StrengthStats {
  const done = lifts.filter((l) => l.done_sets > 0);
  const byName = new Map<string, Lift[]>();
  for (const l of done) byName.set(l.name, [...(byName.get(l.name) ?? []), l]);
  const recentFrom = addDays(today, -27);
  const exercises: ExerciseStat[] = [...byName].map(([name, ls]) => {
    const pts = exerciseProgress(ls);
    const first = pts[0]!, last = pts[pts.length - 1]!;
    const best = Math.max(...pts.map((p) => p.e1rm));
    const before = pts.filter((p) => p.date < recentFrom);
    const recentBest = Math.max(0, ...pts.filter((p) => p.date >= recentFrom).map((p) => p.e1rm));
    return {
      name, days: pts.length, first: first.date, last: last.date,
      sets: ls.reduce((a, l) => a + l.done_sets, 0),
      volume: Math.round(pts.reduce((a, p) => a + p.volume, 0)),
      bestKg: Math.max(...pts.map((p) => p.kg)), bestE1rm: best, bestReps: Math.max(...ls.flatMap((l) => liftSets(l).map((s) => s.reps))), lastKg: last.kg, lastReps: last.reps,
      changePct: pts.length > 1 && first.e1rm > 0 ? Math.round(((last.e1rm - first.e1rm) / first.e1rm) * 1000) / 10 : null,
      rising: before.length > 0 && recentBest > Math.max(...before.map((p) => p.e1rm)),
    };
  }).sort((a, b) => b.last.localeCompare(a.last) || b.days - a.days);

  const period = (from: string, to: string): Period => {
    const ls = done.filter((l) => l.date >= from && l.date <= to);
    return { days: new Set(ls.map((l) => l.date)).size, sets: ls.reduce((a, l) => a + l.done_sets, 0), volume: Math.round(ls.reduce((a, l) => a + liftVolume(l), 0)) };
  };
  const thisWeek = weekStart(today);
  const weeks = Array.from({ length: weekCount }, (_, i) => {
    const week = addDays(thisWeek, -7 * (weekCount - 1 - i));
    return { week, ...period(week, addDays(week, 6)) };
  });
  return { exercises, weeks, last30: period(addDays(today, -29), today), prev30: period(addDays(today, -59), addDays(today, -30)) };
}

/** Schreibweise einer Übung vereinheitlichen: gleiche Übung mit anderer Groß-/Kleinschreibung oder Leerzeichen bekommt den bekannten Namen. */
export function canonicalName(input: string, known: string[]): string {
  const clean = input.trim().replace(/\s+/g, " ");
  const key = clean.toLowerCase();
  return known.find((k) => k.trim().replace(/\s+/g, " ").toLowerCase() === key) ?? clean;
}

// ---------- Challenges mit Freunden ----------

export const CHALLENGE_METRICS = {
  steps: { label: "Schritte", unit: "Schritte" },
  sessions: { label: "Einheiten", unit: "Einheiten" },
  km: { label: "Kilometer", unit: "km" },
  hm: { label: "Höhenmeter", unit: "hm" },
  minutes: { label: "Trainingszeit", unit: "min" },
} as const;
export type ChallengeMetric = keyof typeof CHALLENGE_METRICS;

/**
 * Punkte pro Person im Zeitraum. Einheiten = Aktivitäten plus erledigte Plan-Einheiten
 * an Tagen, an denen es keine Aktivität gab (damit ein Krafttraining ohne Uhr auch zählt).
 */
export function challengeScores(
  metric: ChallengeMetric, userIds: number[], from: string, to: string,
  acts: ActivityLite[], steps: { user_id: number; date: string; steps: number | null }[], doneSessions: { user_id: number; date: string; kind: string }[],
): Map<number, number> {
  const res = new Map(userIds.map((id) => [id, 0]));
  const inRange = (d: string) => d >= from && d <= to;
  const add = (id: number, v: number) => res.has(id) && res.set(id, res.get(id)! + v);
  if (metric === "steps") for (const s of steps) inRange(s.date) && add(s.user_id, s.steps ?? 0);
  const actDays = new Set<string>();
  for (const a of acts) {
    const d = a.start_time.slice(0, 10);
    if (!inRange(d)) continue;
    actDays.add(`${a.user_id}:${d}`);
    if (metric === "sessions") add(a.user_id, 1);
    if (metric === "km") add(a.user_id, (a.distance_m ?? 0) / 1000);
    if (metric === "hm") add(a.user_id, a.elevation_gain_m ?? 0);
    if (metric === "minutes") add(a.user_id, (a.duration_s ?? 0) / 60);
  }
  if (metric === "sessions") for (const s of doneSessions) if (inRange(s.date) && s.kind !== "rest" && !actDays.has(`${s.user_id}:${s.date}`)) add(s.user_id, 1);
  for (const [id, v] of res) res.set(id, metric === "km" ? Math.round(v * 10) / 10 : Math.round(v));
  return res;
}

// ---------- Serien in Wochen ----------

/** Wochen am Stück (bis zur aktuellen oder letzten Woche) mit mindestens `min` Trainingstagen. */
export function weekStreak(activeDates: Iterable<string>, today: string, min = 1): { weeks: number; thisWeek: number; best: number } {
  const perWeek = new Map<string, number>();
  for (const d of new Set(activeDates)) perWeek.set(weekStart(d), (perWeek.get(weekStart(d)) ?? 0) + 1);
  const cur = weekStart(today);
  const thisWeek = perWeek.get(cur) ?? 0;
  let w = thisWeek >= min ? cur : addDays(cur, -7);
  let n = 0;
  while ((perWeek.get(w) ?? 0) >= min) (n++, (w = addDays(w, -7)));
  // Längste Serie überhaupt
  const weeks = [...perWeek.entries()].filter(([, v]) => v >= min).map(([k]) => k).sort();
  let best = 0, run = 0, prev = "";
  for (const k of weeks) {
    run = prev && addDays(prev, 7) === k ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  }
  return { weeks: n, thisWeek, best };
}

/** Längste Serie aufeinanderfolgender Tage überhaupt. */
export function bestDayStreak(activeDates: Iterable<string>): number {
  const days = [...new Set(activeDates)].sort();
  let best = 0, run = 0, prev = "";
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

// ---------- Jahresrückblick ----------

export type YearReview = {
  year: number;
  count: number; km: number; hours: number; hm: number; activeDays: number;
  topType: { type: string; count: number } | null;
  longest: { title: string; km: number; date: string } | null;
  biggestMonth: { month: string; km: number; count: number } | null;
  favoriteWeekday: { day: string; count: number } | null;
  earlyBird: number;
  strength: { workouts: number; tonnes: number; topLift: { name: string; kg: number } | null };
  sleep: { avgH: number; bestNight: { date: string; h: number } | null } | null;
  steps: number | null;
  bestDayStreak: number;
  records: number;
  months: { month: string; km: number; count: number }[];
};

const WEEKDAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

export function yearReview(
  year: number, acts: (ActivityLite & { title?: string })[], lifts: Lift[], metrics: DailyMetrics[], records: number,
): YearReview {
  const y = String(year);
  const a = acts.filter((x) => x.start_time.startsWith(y));
  const l = lifts.filter((x) => x.date.startsWith(y));
  const m = metrics.filter((x) => x.date.startsWith(y));
  const types = new Map<string, number>();
  for (const x of a) types.set(x.type, (types.get(x.type) ?? 0) + 1);
  const topType = [...types.entries()].sort((p, q) => q[1] - p[1])[0];
  const longest = a.filter((x) => x.distance_m).sort((p, q) => (q.distance_m ?? 0) - (p.distance_m ?? 0))[0];
  const months = Array.from({ length: 12 }, (_, i) => {
    const mm = `${y}-${String(i + 1).padStart(2, "0")}`;
    const ms = a.filter((x) => x.start_time.startsWith(mm));
    return { month: mm, km: Math.round(ms.reduce((s, x) => s + (x.distance_m ?? 0), 0) / 1000), count: ms.length };
  });
  const big = months.slice().sort((p, q) => q.km - p.km || q.count - p.count)[0];
  const wd = new Map<number, number>();
  for (const x of a) wd.set(new Date(x.start_time).getUTCDay(), (wd.get(new Date(x.start_time).getUTCDay()) ?? 0) + 1);
  const fav = [...wd.entries()].sort((p, q) => q[1] - p[1])[0];
  const days = new Set([...a.map((x) => x.start_time.slice(0, 10)), ...l.filter((x) => x.done_sets > 0).map((x) => x.date)]);
  const sleeps = m.filter((x) => x.sleep_s);
  const best = sleeps.slice().sort((p, q) => (q.sleep_score ?? 0) - (p.sleep_score ?? 0) || (q.sleep_s ?? 0) - (p.sleep_s ?? 0))[0];
  const top = l.filter((x) => x.done_sets > 0).sort((p, q) => topKg(q) - topKg(p))[0];
  const stepVals = m.filter((x) => x.steps != null);
  return {
    year,
    count: a.length,
    km: Math.round(a.reduce((s, x) => s + (x.distance_m ?? 0), 0) / 1000),
    hours: Math.round(a.reduce((s, x) => s + (x.duration_s ?? 0), 0) / 3600),
    hm: Math.round(a.reduce((s, x) => s + (x.elevation_gain_m ?? 0), 0)),
    activeDays: days.size,
    topType: topType ? { type: topType[0], count: topType[1] } : null,
    longest: longest ? { title: longest.title ?? "", km: Math.round((longest.distance_m ?? 0) / 100) / 10, date: longest.start_time.slice(0, 10) } : null,
    biggestMonth: big && (big.km || big.count) ? big : null,
    favoriteWeekday: fav ? { day: WEEKDAYS[fav[0]], count: fav[1] } : null,
    earlyBird: a.filter((x) => {
      const h = new Date(x.start_time).getUTCHours();
      return h >= 3 && h < 6;
    }).length,
    strength: {
      workouts: new Set(l.filter((x) => x.done_sets > 0).map((x) => x.date)).size,
      tonnes: Math.round(l.reduce((s, x) => s + liftVolume(x), 0) / 100) / 10,
      topLift: top ? { name: top.name, kg: topKg(top) } : null,
    },
    sleep: sleeps.length
      ? { avgH: Math.round((sleeps.reduce((s, x) => s + (x.sleep_s ?? 0), 0) / sleeps.length / 3600) * 10) / 10, bestNight: best ? { date: best.date, h: Math.round(((best.sleep_s ?? 0) / 3600) * 10) / 10 } : null }
      : null,
    steps: stepVals.length ? stepVals.reduce((s, x) => s + (x.steps ?? 0), 0) : null,
    bestDayStreak: bestDayStreak(days),
    records,
    months,
  };
}

export { bestEfforts };

// ---------- Meilenstein-Abzeichen ----------

/** Abzeichen für Meilensteine über die ganze Zeit: Anzahl Trainings, Kilometer, Stunden, Tonnen. */
export function milestoneBadges(acts: ActivityLite[], trainingDays: number, tonnes: number): { id: string; name: string; earned: boolean; progress: number }[] {
  const count = acts.length;
  const km = acts.reduce((s, a) => s + (a.distance_m ?? 0), 0) / 1000;
  const hours = acts.reduce((s, a) => s + (a.duration_s ?? 0), 0) / 3600;
  const list: [string, string, number, number][] = [
    ["t50", "50 Trainings", count, 50],
    ["t100", "100 Trainings", count, 100],
    ["t250", "250 Trainings", count, 250],
    ["km500", "500 km gesamt", km, 500],
    ["km1000", "1.000 km gesamt", km, 1000],
    ["h100", "100 Stunden Sport", hours, 100],
    ["d100", "100 Trainingstage", trainingDays, 100],
    ["tonnes100", "100 Tonnen bewegt", tonnes, 100],
  ];
  return list.map(([id, name, v, goal]) => ({ id, name, earned: v >= goal, progress: Math.min(1, v / goal) }));
}
