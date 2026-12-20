// ---------- Sätze einzeln ----------
// Eine Übung hat entweder in jedem Satz dieselben Werte (sets × reps × weight_kg) oder pro Satz eigene
// Wiederholungen und eigenes Gewicht, z. B. 12/10/8 Wdh. bei 60/65/70 kg. Dann steht die Liste als JSON
// [[wdh, kg], …] in set_detail. sets, reps und weight_kg bleiben trotzdem gefüllt (Anzahl, schwerster Satz),
// damit Listen, Rekorde und ältere Auswertungen ohne Umweg weiterlaufen.

export type SetRow = { reps: number; kg: number };
type Stored = { sets: number; reps: number; weight_kg: number; set_detail?: string | null };

/** Liest set_detail. Kaputtes oder leeres JSON zählt wie „alle Sätze gleich“. */
export function parseSetDetail(raw: string | null | undefined): SetRow[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v) || !v.length) return null;
    const rows = v.map((x) => (Array.isArray(x) ? { reps: Number(x[0]), kg: Number(x[1]) } : null));
    return rows.every((r) => r && Number.isFinite(r.reps) && Number.isFinite(r.kg)) ? (rows as SetRow[]) : null;
  } catch {
    return null;
  }
}

/** Alle Sätze einer Übung, auch wenn sie gleich sind. */
export function setsOf(e: Stored): SetRow[] {
  const d = parseSetDetail(e.set_detail);
  if (d) return d;
  return Array.from({ length: Math.max(0, e.sets) }, () => ({ reps: e.reps, kg: e.weight_kg }));
}

/**
 * Macht aus einer Liste von Sätzen die gespeicherten Spalten. Sind alle Sätze gleich, bleibt set_detail leer.
 * Sonst gilt der schwerste Satz als reps und weight_kg (bei gleichem Gewicht der mit den meisten Wiederholungen).
 */
export function summarizeSets(rows: SetRow[]): { sets: number; reps: number; weightKg: number; setDetail: string | null } {
  const first = rows[0]!;
  if (rows.every((r) => r.reps === first.reps && r.kg === first.kg)) return { sets: rows.length, reps: first.reps, weightKg: first.kg, setDetail: null };
  const top = rows.reduce((a, r) => (r.kg > a.kg || (r.kg === a.kg && r.reps > a.reps) ? r : a));
  return { sets: rows.length, reps: top.reps, weightKg: top.kg, setDetail: JSON.stringify(rows.map((r) => [r.reps, r.kg])) };
}

/** Geschaffte Sätze (die ersten done_sets). */
export const doneSetsOf = (e: Stored & { done_sets: number }) => setsOf(e).slice(0, Math.max(0, e.done_sets));

/** Bewegtes Gewicht der geschafften Sätze. */
export const doneVolume = (e: Stored & { done_sets: number }) => doneSetsOf(e).reduce((a, s) => a + s.reps * s.kg, 0);

/** Dasselbe als SQL-Ausdruck für eine Zeile aus exercises, zum Summieren. */
export const VOLUME_SQL =
  "(CASE WHEN set_detail IS NULL THEN done_sets * reps * weight_kg ELSE " +
  "(SELECT COALESCE(SUM(json_extract(j.value, '$[0]') * json_extract(j.value, '$[1]')), 0) FROM json_each(set_detail) j WHERE j.key < done_sets) END)";

const kgText = (kg: number) => kg.toLocaleString("de-DE");

/** Kurzer Text wie „3 × 10 · 60 kg“ oder „3 Sätze · 12/10/8 Wdh. · 60/65/70 kg“. */
export function setsLabel(rows: SetRow[]): string {
  if (!rows.length) return "";
  const reps = rows.map((r) => r.reps);
  const kgs = rows.map((r) => r.kg);
  const sameReps = reps.every((r) => r === reps[0]);
  const sameKg = kgs.every((k) => k === kgs[0]);
  if (sameReps && sameKg) return `${rows.length} × ${reps[0]}${kgs[0] ? ` · ${kgText(kgs[0]!)} kg` : ""}`;
  const r = sameReps ? `${reps[0]}` : reps.join("/");
  const k = !kgs.some(Boolean) ? "" : sameKg ? ` · ${kgText(kgs[0]!)} kg` : ` · ${kgs.map(kgText).join("/")} kg`;
  return `${rows.length} × ${r}${sameReps ? "" : " Wdh."}${k}`;
}
