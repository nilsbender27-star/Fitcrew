// Gemeinsame Einheit vorschlagen: freie Zeit finden, in der zwei (oder mehr) Leute können.
// Ohne Datenbank, damit es im Worker und in Tests läuft.

import { PREFER_LABEL, freeSlots, fromMin, type Block, type Prefer } from "./features";

const PREFER_WINDOW: Record<Exclude<Prefer, "any">, [number, number]> = { morning: [6 * 60, 10 * 60], noon: [11 * 60, 14 * 60], evening: [16 * 60 + 30, 20 * 60] };
const WEEKDAY = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

export type PersonDay = { start: number; end: number; busy: Block[]; prefer: Prefer };
export type TogetherDay = { date: string; people: PersonDay[]; now?: number | null };
export type TogetherSlot = { date: string; start: string; end: string; freeUntil: string; score: number; reason: string };

const roundUp = (m: number) => Math.ceil(m / 15) * 15;

/**
 * Freie Zeiten, in denen alle können. Pro Tag ein Vorschlag (bei kurzem Zeitraum zwei), insgesamt die besten `max`.
 * Bevorzugt: Lieblingszeit von allen, Wochenende, früher in der Woche, etwas Luft drumherum.
 */
export function togetherSlots(days: TogetherDay[], durationMin: number, max = 6): TogetherSlot[] {
  const out: TogetherSlot[] = [];
  days.forEach((day, idx) => {
    if (!day.people.length) return;
    const from = Math.max(...day.people.map((p) => p.start), day.now != null ? roundUp(day.now + 30) : 0);
    const to = Math.min(...day.people.map((p) => p.end));
    if (to - from < durationMin) return;
    const busy = day.people.flatMap((p) => p.busy);
    const slots = freeSlots(from, to, busy).filter((s) => s.end - roundUp(s.start) >= durationMin);
    const cands: TogetherSlot[] = [];
    const weekday = new Date(day.date + "T12:00:00Z").getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    for (const s of slots) {
      // Startzeiten im Fenster: Anfang, und wenn es passt der Beginn jeder Lieblingszeit
      const starts = new Set([roundUp(s.start), roundUp(Math.max(s.start, weekend ? 9 * 60 : 17 * 60 + 30))]);
      for (const p of day.people) if (p.prefer !== "any") starts.add(roundUp(Math.max(s.start, PREFER_WINDOW[p.prefer][0])));
      for (const st of starts) {
        if (st + durationMin > s.end) continue;
        const fits = day.people.filter((p) => p.prefer === "any" || (st >= PREFER_WINDOW[p.prefer][0] - 30 && st + durationMin <= PREFER_WINDOW[p.prefer][1] + 30));
        const allFit = fits.length === day.people.length;
        const room = Math.min(s.end - (st + durationMin), 120);
        // Ohne Lieblingszeit: übliche Trainingszeiten bevorzugen (unter der Woche abends, am Wochenende vormittags)
        const usual = weekend ? st >= 9 * 60 && st <= 11 * 60 : st >= 17 * 60 && st <= 19 * 60;
        const score = (allFit ? 50 : fits.length * 10) + (weekend ? 10 : 0) + (usual ? 8 : 0) + room / 12 - idx * 2;
        const prefs = [...new Set(day.people.map((p) => p.prefer).filter((p) => p !== "any"))];
        const reason = allFit && prefs.length
          ? `passt allen ${prefs.map((p) => PREFER_LABEL[p]).join(" und ")}`
          : allFit ? "beide frei" : "beide frei, nicht zur Lieblingszeit von allen";
        cands.push({ date: day.date, start: fromMin(st), end: fromMin(st + durationMin), freeUntil: fromMin(s.end), score: Math.round(score), reason: `${WEEKDAY[weekday]}: ${reason}` });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    // Bei wenigen Tagen zwei Vorschläge pro Tag, die nicht fast gleich sind
    const picked: TogetherSlot[] = [];
    for (const c of cands) {
      if (picked.some((p) => Math.abs(toM(p.start) - toM(c.start)) < 120)) continue;
      picked.push(c);
      if (picked.length === (days.length <= 3 ? 2 : 1)) break;
    }
    out.push(...picked);
  });
  return out.sort((a, b) => b.score - a.score).slice(0, max).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

const toM = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
