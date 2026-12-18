// Wiederkehrende Termine: Tage einer Reihe berechnen. Ohne Datenbank, damit es in Tests läuft.

import { addDays } from "./logic";

export const SERIES_FREQS = ["weekly", "biweekly", "monthly"] as const;
export type SeriesFreq = (typeof SERIES_FREQS)[number];
export const FREQ_LABEL: Record<SeriesFreq, string> = { weekly: "jede Woche", biweekly: "alle 2 Wochen", monthly: "jeden Monat" };

/** So weit im Voraus werden Termine einer Reihe angelegt. Der Cron legt laufend nach. */
export const SERIES_HORIZON_DAYS = 120;
/** Höchstens so viele Termine auf einmal, damit eine Anfrage klein bleibt. */
export const SERIES_MAX_BATCH = 60;

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Das n-te Vorkommen der Reihe ab dem ersten Tag (n = 0 ist der erste Tag). Monatlich: gleicher Tag im Monat, am Monatsende der letzte Tag. */
export function nthDate(first: string, freq: SeriesFreq, n: number): string {
  if (freq === "weekly") return addDays(first, 7 * n);
  if (freq === "biweekly") return addDays(first, 14 * n);
  const [y, m, d] = first.split("-").map(Number);
  const total = m - 1 + n;
  const yy = y + Math.floor(total / 12);
  const mm = ((total % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}-${String(Math.min(d, daysIn(yy, mm))).padStart(2, "0")}`;
}

/**
 * Tage der Reihe nach `after` (ausschließlich) bis einschließlich `to`, höchstens `max` Stück.
 * `until` ist das Ende der Reihe (null = ohne Ende).
 */
export function seriesDates(first: string, freq: SeriesFreq, opts: { after?: string | null; to: string; until?: string | null; max?: number }): string[] {
  const end = opts.until && opts.until < opts.to ? opts.until : opts.to;
  const out: string[] = [];
  for (let n = 0; n < 2000 && out.length < (opts.max ?? SERIES_MAX_BATCH); n++) {
    const d = nthDate(first, freq, n);
    if (d > end) break;
    if (!opts.after || d > opts.after) out.push(d);
  }
  return out;
}

/** Tage zwischen zwei Daten (b − a). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}
