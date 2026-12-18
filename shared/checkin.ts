// Täglicher Check-in: Selbsteinschätzung am Morgen und daraus zusammen mit den Werten der Uhr die Ausgangslage für den Tag.
// Ohne Datenbank, damit es im Worker und in Tests läuft.

import { dayHint, type DayHint } from "./features";
import { addDays, rateRecovery, type ActivityLite, type Recovery, type RecoveryFactor } from "./logic";

export type Checkin = {
  date: string;
  energy: number;      // 1 = leer, 5 = voller Energie
  sleep_feel: number;  // 1 = schlecht geschlafen, 5 = super
  soreness: number;    // 1 = kein Muskelkater, 5 = starker
  mood: number;        // 1 = mies, 5 = top
  stress: number;      // 1 = entspannt, 5 = sehr gestresst
  sick: boolean | number;
  sore_areas: string[];
  note?: string | null;
  alcohol?: number | null;       // Getränke gestern: 0, 1, 2, 3 (= 3 oder mehr), null = nicht angegeben
  caffeine?: number | null;      // Tassen Kaffee/Energy gestern: 0 bis 4 (= 4 oder mehr)
  caffeine_late?: boolean | number | null; // gestern nach 14 Uhr noch Koffein
};

/** Auswahl für Alkohol und Koffein im Check-in (freiwillig). */
export const ALCOHOL_OPTIONS = [
  { value: 0, label: "keinen" }, { value: 1, label: "1 Glas" }, { value: 2, label: "2" }, { value: 3, label: "3+" },
] as const;
export const CAFFEINE_OPTIONS = [
  { value: 0, label: "keins" }, { value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }, { value: 4, label: "4+" },
] as const;

export const CHECKIN_QUESTIONS = [
  { key: "energy", label: "Energie", low: "leer", high: "voller Energie", emoji: ["😩", "😕", "😐", "🙂", "⚡"] },
  { key: "sleep_feel", label: "Schlaf gefühlt", low: "schlecht", high: "super", emoji: ["😵", "🥱", "😐", "😌", "😴"] },
  { key: "soreness", label: "Muskelkater", low: "keiner", high: "stark", emoji: ["✨", "🙂", "😬", "😣", "🥵"] },
  { key: "mood", label: "Stimmung", low: "mies", high: "top", emoji: ["😞", "😕", "😐", "🙂", "😄"] },
  { key: "stress", label: "Stress im Kopf", low: "entspannt", high: "sehr gestresst", emoji: ["🧘", "🙂", "😐", "😓", "🤯"] },
] as const;
export type CheckinKey = (typeof CHECKIN_QUESTIONS)[number]["key"];

export const SORE_AREAS = ["Beine", "Po/Hüfte", "Rücken", "Brust", "Schultern", "Arme", "Bauch", "Waden"] as const;

/** Wie stark das eigene Gefühl in die Ausgangslage eingeht, wenn es auch Werte von der Uhr gibt. */
export const FEEL_WEIGHT = 0.35;

/** Selbsteinschätzung als 0–100: Energie und Schlafgefühl zählen am meisten. */
export function feelScore(c: Pick<Checkin, CheckinKey>): number {
  const pos = (v: number) => (v - 1) / 4; // 1–5 → 0–1
  const neg = (v: number) => (5 - v) / 4; // bei Muskelkater und Stress ist wenig gut
  const s = pos(c.energy) * 0.3 + pos(c.sleep_feel) * 0.25 + neg(c.soreness) * 0.2 + pos(c.mood) * 0.1 + neg(c.stress) * 0.15;
  return Math.round(10 + s * 85); // 10–95, damit ein guter Morgen nicht schon 100 ist
}

/**
 * Erholung von der Uhr und Selbsteinschätzung zusammen. Ohne Uhr zählt nur das Gefühl,
 * ohne Check-in bleibt alles wie bisher. Wer sich krank fühlt, kommt höchstens auf 40.
 */
export function combineRecovery(rec: Recovery, ci: Checkin | null): Recovery & { device: number | null; feel: number | null } {
  if (!ci) return { ...rec, device: rec.score, feel: null };
  const feel = feelScore(ci);
  const feelFactor: RecoveryFactor = { key: "feel", label: "Dein Gefühl", value: feel, weight: rec.score == null ? 1 : FEEL_WEIGHT };
  // Gewichte so verteilen, dass sie zusammen 100 % ergeben, auch wenn der Uhr ein Wert fehlt
  const wsum = rec.factors.reduce((a, f) => a + f.weight, 0) || 1;
  const factors = rec.score == null ? [feelFactor] : [...rec.factors.map((f) => ({ ...f, weight: (f.weight / wsum) * (1 - FEEL_WEIGHT) })), feelFactor];
  let score = rec.score == null ? feel : Math.round(rec.score * (1 - FEEL_WEIGHT) + feel * FEEL_WEIGHT);
  if (ci.sick) score = Math.min(score, 40);
  const rated = rateRecovery(score, factors);
  return {
    score,
    label: rated.label,
    advice: ci.sick ? "Du fühlst dich krank. Heute kein Training, lieber auskurieren." : rated.advice,
    factors,
    device: rec.score,
    feel,
  };
}

type HintSession = { kind: string; title: string; detail?: string | null; done?: number | boolean };
const LEG_RE = /bein|squat|kniebeuge|kreuzheben|deadlift|lunge|ausfallschritt|lauf|run|rad|ride|sprint|berg|waden|po|glute|hip/i;
const UPPER_RE = /brust|bank|push|drück|schulter|arm|bizeps|trizeps|rücken|pull|klimm|rudern|row|oberkörper/i;

/** Der Tageshinweis mit Check-in: Krankheit und starker Muskelkater gehen vor. */
export function checkinHint(r: Recovery, ci: Checkin | null, sessions: HintSession[]): DayHint {
  const open = sessions.filter((s) => !s.done && s.kind !== "rest");
  if (ci?.sick) {
    return {
      tone: "rest",
      title: "Heute auskurieren",
      text: (open.length ? `„${open[0].title}“ fällt heute besser aus. ` : "") + "Mit Infekt zu trainieren verlängert ihn oft. Viel trinken, schlafen, morgen neu einchecken.",
    };
  }
  const base = withDrinks(dayHint(r, sessions), ci);
  if (!ci || ci.soreness < 4) return base;
  const areas = ci.sore_areas ?? [];
  const legs = areas.some((a) => /bein|po|hüfte|waden/i.test(a));
  const upper = areas.some((a) => /rücken|brust|schulter|arm/i.test(a));
  const hit = open.find((s) => {
    const t = `${s.kind} ${s.title} ${s.detail ?? ""}`;
    if (!areas.length) return s.kind === "strength";
    return (legs && LEG_RE.test(t)) || (upper && UPPER_RE.test(t));
  });
  const where = areas.length ? ` (${areas.join(", ")})` : "";
  const sore = hit
    ? ` Starker Muskelkater${where}: bei „${hit.title}“ diese Muskeln heute schonen oder die Einheit leichter machen.`
    : ` Starker Muskelkater${where}: lockere Bewegung hilft, schwere Sätze für diese Muskeln lieber erst in ein, zwei Tagen.`;
  return { ...base, tone: base.tone === "hard" ? "easy" : base.tone, title: base.tone === "hard" ? "Heute lieber locker" : base.title, text: base.text + sore };
}

/** Hinweis zu Alkohol und spätem Koffein vom Vortag, nur wenn es eine Rolle spielt. */
function withDrinks(h: DayHint, ci: Checkin | null): DayHint {
  if (!ci) return h;
  const notes: string[] = [];
  if ((ci.alcohol ?? 0) >= 2) notes.push("Alkohol gestern drückt meist Schlafqualität und HRV, intensive Einheiten fühlen sich heute oft schwerer an. Viel trinken.");
  if (ci.caffeine_late && ci.sleep_feel <= 2) notes.push("Koffein am Nachmittag kann den Schlaf stören. Heute lieber vor 14 Uhr die letzte Tasse.");
  if (!notes.length) return h;
  const hard = h.tone === "hard" && (ci.alcohol ?? 0) >= 3;
  return { ...h, tone: hard ? "easy" : h.tone, title: hard ? "Heute lieber locker" : h.title, text: `${h.text} ${notes.join(" ")}` };
}

// ---------- Trainingsbelastung ----------

export type Load = { last7Min: number; usualMin: number | null; ratio: number | null; label: string; text: string };

/**
 * Trainingszeit der letzten 7 Tage im Vergleich zum Wochenschnitt der 3 Wochen davor.
 * Deutlich mehr als üblich heißt: Verletzungsrisiko steigt, lieber nicht noch draufpacken.
 */
export function trainingLoad(acts: Pick<ActivityLite, "start_time" | "duration_s" | "type">[], today: string): Load {
  const day = (a: { start_time: string }) => a.start_time.slice(0, 10);
  const from7 = addDays(today, -6);
  const from28 = addDays(today, -27);
  const train = acts.filter((a) => a.type !== "walk");
  const mins = (xs: typeof train) => Math.round(xs.reduce((s, a) => s + (a.duration_s ?? 0), 0) / 60);
  const last7Min = mins(train.filter((a) => day(a) >= from7 && day(a) <= today));
  const before = train.filter((a) => day(a) >= from28 && day(a) < from7);
  const usualMin = before.length ? Math.round(mins(before) / 3) : null;
  const h = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h` : `${m} min`);
  if (usualMin == null || usualMin < 30) {
    return { last7Min, usualMin, ratio: null, label: "neu", text: last7Min ? `${h(last7Min)} Training in den letzten 7 Tagen.` : "In den letzten 7 Tagen kein Training." };
  }
  const ratio = Math.round((last7Min / usualMin) * 100) / 100;
  if (ratio > 1.4) return { last7Min, usualMin, ratio, label: "hoch", text: `${h(last7Min)} in 7 Tagen, sonst etwa ${h(usualMin)}. Deutlich mehr als üblich, heute nicht noch mehr draufpacken.` };
  if (ratio < 0.6) return { last7Min, usualMin, ratio, label: "niedrig", text: `${h(last7Min)} in 7 Tagen, sonst etwa ${h(usualMin)}. Weniger als üblich, du hast Luft nach oben.` };
  return { last7Min, usualMin, ratio, label: "normal", text: `${h(last7Min)} in 7 Tagen, etwa wie sonst (${h(usualMin)}).` };
}

// ---------- Was ansteht ----------

export type AgendaItem = { time: string | null; title: string; kind: string; type: "session" | "event"; done: boolean; id: number };

/** Einheiten und Termine eines Tages, nach Uhrzeit sortiert, Einheiten ohne Uhrzeit am Ende. */
export function agenda(
  sessions: { id: number; time: string | null; title: string; kind: string; done: number | boolean }[],
  events: { id: number; time: string | null; title: string; kind: string }[],
): AgendaItem[] {
  return [
    ...events.map((e) => ({ id: e.id, time: e.time, title: e.title, kind: e.kind, type: "event" as const, done: false })),
    ...sessions.filter((s) => s.kind !== "rest").map((s) => ({ id: s.id, time: s.time, title: s.title, kind: s.kind, type: "session" as const, done: !!s.done })),
  ].sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));
}

// ---------- Verlauf und Muster ----------

/** Ein Tag im Verlauf: Check-in, Werte der Uhr und Training am Vortag. */
export type HistoryDay = {
  date: string;
  energy: number; sleep_feel: number; soreness: number; mood: number; stress: number; sick: boolean;
  alcohol: number | null; caffeine: number | null; caffeine_late: boolean | null;
  sleep_s: number | null; sleep_score: number | null; hrv: number | null; resting_hr: number | null;
  train_prev_min: number; // Trainingsminuten am Vortag
};

export type Pattern = { id: string; text: string; strength: number; n: number; tone: "good" | "bad" };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const de1 = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const WEEKDAY = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

/** Kleinste Gruppengröße, damit ein Muster gezeigt wird. */
export const MIN_GROUP = 3;

type Target = { key: string; label: string; unit: string; get: (d: HistoryDay) => number | null; minDiff: number; higherIsBetter: boolean; fmt: (v: number) => string };
const T = {
  energy: { key: "energy", label: "deine Energie", unit: "", get: (d) => d.energy, minDiff: 0.7, higherIsBetter: true, fmt: de1 },
  mood: { key: "mood", label: "deine Stimmung", unit: "", get: (d) => d.mood, minDiff: 0.7, higherIsBetter: true, fmt: de1 },
  sleep_feel: { key: "sleep_feel", label: "dein Schlafgefühl", unit: "", get: (d) => d.sleep_feel, minDiff: 0.7, higherIsBetter: true, fmt: de1 },
  soreness: { key: "soreness", label: "dein Muskelkater", unit: "", get: (d) => d.soreness, minDiff: 0.7, higherIsBetter: false, fmt: de1 },
  hrv: { key: "hrv", label: "deine HRV", unit: " ms", get: (d) => d.hrv, minDiff: 5, higherIsBetter: true, fmt: (v) => String(Math.round(v)) },
  sleep_score: { key: "sleep_score", label: "dein Schlaf-Score", unit: "", get: (d) => d.sleep_score, minDiff: 6, higherIsBetter: true, fmt: (v) => String(Math.round(v)) },
} satisfies Record<string, Target>;

/**
 * Sucht einfache Zusammenhänge im Verlauf, z. B. „nach wenig Schlaf ist die Energie niedriger“.
 * Verglichen werden Tage mit und ohne Bedingung. Gezeigt wird ein Muster nur, wenn beide Gruppen
 * mindestens MIN_GROUP Tage haben und der Unterschied spürbar ist. Das ist kein Beweis für Ursache
 * und Wirkung, nur ein Hinweis, worauf man achten kann.
 */
export function checkinPatterns(days: HistoryDay[]): Pattern[] {
  const out: Pattern[] = [];
  const compare = (id: string, when: string, cond: (d: HistoryDay) => boolean | null, t: Target) => {
    const yes: number[] = [];
    const no: number[] = [];
    for (const d of days) {
      const c = cond(d);
      const v = t.get(d);
      if (c == null || v == null) continue;
      (c ? yes : no).push(v);
    }
    if (yes.length < MIN_GROUP || no.length < MIN_GROUP) return;
    const a = mean(yes), b = mean(no);
    const diff = a - b;
    if (Math.abs(diff) < t.minDiff) return;
    const worse = t.higherIsBetter ? diff < 0 : diff > 0;
    out.push({
      id: `${id}-${t.key}`,
      text: `${when} liegt ${t.label} im Schnitt bei ${t.fmt(a)}${t.unit} statt ${t.fmt(b)}${t.unit} (${yes.length} von ${yes.length + no.length} Tagen).`,
      strength: Math.abs(diff) / t.minDiff,
      n: yes.length,
      tone: worse ? "bad" : "good",
    });
  };
  const has = <K extends keyof HistoryDay>(k: K) => (d: HistoryDay) => d[k] != null;
  const shortSleep = (d: HistoryDay) => (d.sleep_s == null ? null : d.sleep_s < 6.5 * 3600);
  const longSleep = (d: HistoryDay) => (d.sleep_s == null ? null : d.sleep_s >= 7.5 * 3600);

  compare("short-sleep", "Nach weniger als 6,5 h Schlaf", shortSleep, T.energy);
  compare("short-sleep", "Nach weniger als 6,5 h Schlaf", shortSleep, T.mood);
  compare("long-sleep", "Nach 7,5 h Schlaf oder mehr", longSleep, T.energy);
  compare("bad-sleep-feel", "Wenn du dich schlecht ausgeschlafen fühlst (1 oder 2),", (d) => d.sleep_feel <= 2, T.energy);
  compare("alcohol", "Nach 2 oder mehr Gläsern Alkohol", (d) => (has("alcohol")(d) ? d.alcohol! >= 2 : null), T.hrv);
  compare("alcohol", "Nach 2 oder mehr Gläsern Alkohol", (d) => (has("alcohol")(d) ? d.alcohol! >= 2 : null), T.sleep_score);
  compare("alcohol", "Nach 2 oder mehr Gläsern Alkohol", (d) => (has("alcohol")(d) ? d.alcohol! >= 2 : null), T.energy);
  compare("caffeine-late", "Nach Koffein am Nachmittag", (d) => d.caffeine_late, T.sleep_feel);
  compare("caffeine-late", "Nach Koffein am Nachmittag", (d) => d.caffeine_late, T.sleep_score);
  compare("caffeine-many", "Nach 3 oder mehr Tassen Koffein", (d) => (has("caffeine")(d) ? d.caffeine! >= 3 : null), T.sleep_feel);
  compare("stress", "An stressigen Tagen (4 oder 5)", (d) => d.stress >= 4, T.energy);
  compare("stress", "An stressigen Tagen (4 oder 5)", (d) => d.stress >= 4, T.mood);
  compare("hard-yesterday", "Nach 60 Minuten Training oder mehr am Vortag", (d) => d.train_prev_min >= 60, T.soreness);
  compare("hard-yesterday", "Nach 60 Minuten Training oder mehr am Vortag", (d) => d.train_prev_min >= 60, T.energy);
  compare("rest-yesterday", "Nach einem Tag ohne Training", (d) => d.train_prev_min === 0, T.energy);

  // Wochentag mit der niedrigsten Energie, wenn er klar heraussticht
  const byDay = new Map<number, number[]>();
  for (const d of days) {
    const wd = new Date(d.date + "T12:00:00Z").getUTCDay();
    byDay.set(wd, [...(byDay.get(wd) ?? []), d.energy]);
  }
  const ok = [...byDay.entries()].filter(([, v]) => v.length >= MIN_GROUP);
  if (ok.length >= 4) {
    const [wd, vals] = ok.sort((x, y) => mean(x[1]) - mean(y[1]))[0];
    const rest = days.filter((d) => new Date(d.date + "T12:00:00Z").getUTCDay() !== wd).map((d) => d.energy);
    if (rest.length >= MIN_GROUP && mean(rest) - mean(vals) >= 0.7) {
      out.push({
        id: "weekday-energy",
        text: `${WEEKDAY[wd]}s ist deine Energie am niedrigsten: im Schnitt ${de1(mean(vals))} statt ${de1(mean(rest))}.`,
        strength: (mean(rest) - mean(vals)) / 0.7,
        n: vals.length,
        tone: "bad",
      });
    }
  }
  // Pro Auslöser nur das stärkste Muster, die stärksten zuerst
  const best = new Map<string, Pattern>();
  for (const p of out) {
    const k = p.id.replace(/-[a-z_]+$/, "");
    if (!best.has(k) || best.get(k)!.strength < p.strength) best.set(k, p);
  }
  return [...best.values()].sort((a, b) => b.strength - a.strength).slice(0, 6);
}

/** Durchschnitt der Check-in-Werte pro Woche, für das Diagramm im Verlauf. */
export function weeklyAverages(days: Pick<HistoryDay, "date" | "energy" | "mood" | "sleep_feel" | "stress">[], weekStartOf: (d: string) => string) {
  const m = new Map<string, typeof days>();
  for (const d of days) m.set(weekStartOf(d.date), [...(m.get(weekStartOf(d.date)) ?? []), d]);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, xs]) => ({
    week, n: xs.length,
    energy: Math.round(mean(xs.map((x) => x.energy)) * 10) / 10,
    mood: Math.round(mean(xs.map((x) => x.mood)) * 10) / 10,
    sleep_feel: Math.round(mean(xs.map((x) => x.sleep_feel)) * 10) / 10,
    stress: Math.round(mean(xs.map((x) => x.stress)) * 10) / 10,
  }));
}
