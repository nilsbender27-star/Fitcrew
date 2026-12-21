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
  session_id?: number | null;  // welches Training man heute startet
  rest_day?: boolean | number; // heute bewusst Ruhetag
};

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

type HintSession = { id?: number; kind: string; title: string; detail?: string | null; done?: number | boolean };
const LEG_RE = /bein|squat|kniebeuge|kreuzheben|deadlift|lunge|ausfallschritt|lauf|run|rad|ride|sprint|berg|waden|po|glute|hip/i;
const UPPER_RE = /brust|bank|push|drück|schulter|arm|bizeps|trizeps|rücken|pull|klimm|rudern|row|oberkörper/i;

/** Das im Check-in gewählte Training zuerst, damit sich der Hinweis darauf bezieht. */
export function chosenFirst<T extends HintSession>(sessions: T[], chosenId: number | null | undefined): T[] {
  if (chosenId == null) return sessions;
  return [...sessions.filter((s) => s.id === chosenId), ...sessions.filter((s) => s.id !== chosenId)];
}

/** Der Tageshinweis mit Check-in: Krankheit, Ruhetag und starker Muskelkater gehen vor. */
export function checkinHint(r: Recovery, ci: Checkin | null, allSessions: HintSession[]): DayHint {
  const sessions = chosenFirst(allSessions, ci?.session_id);
  const open = sessions.filter((s) => !s.done && s.kind !== "rest");
  if (ci?.sick) {
    return {
      tone: "rest",
      title: "Heute auskurieren",
      text: (open.length ? `„${open[0].title}“ fällt heute besser aus. ` : "") + "Mit Infekt zu trainieren verlängert ihn oft. Viel trinken, schlafen, morgen neu einchecken.",
    };
  }
  if (ci?.rest_day) {
    const low = r.score != null && r.score < 55;
    return {
      tone: "rest",
      title: "Heute Ruhetag",
      text: (low ? "Passt gut, dein Körper braucht die Pause. " : "Pausen gehören zum Training, dabei wirst du stärker. ")
        + (open.length ? `„${open[0].title}“ kannst du im Plan auf einen anderen Tag schieben.` : "Ein Spaziergang oder etwas Dehnen tut trotzdem gut."),
    };
  }
  const base = dayHint(r, sessions);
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
