import { describe, expect, it } from "vitest";
// @ts-ignore: Node-Typen sind nicht installiert, node:sqlite gibt es ab Node 22
import { DatabaseSync } from "node:sqlite";
import { computeRecords, exerciseProgress, strengthStats } from "../shared/features";
import { VOLUME_SQL, doneVolume, parseSetDetail, setsLabel, setsOf, summarizeSets } from "../shared/sets";

const pyramid = [{ reps: 12, kg: 60 }, { reps: 10, kg: 65 }, { reps: 8, kg: 70 }];

describe("Sätze einzeln", () => {
  it("speichert gleiche Sätze ohne Liste und verschiedene mit", () => {
    expect(summarizeSets([{ reps: 10, kg: 50 }, { reps: 10, kg: 50 }])).toEqual({ sets: 2, reps: 10, weightKg: 50, setDetail: null });
    const s = summarizeSets(pyramid);
    expect(s).toMatchObject({ sets: 3, reps: 8, weightKg: 70 });
    expect(parseSetDetail(s.setDetail)).toEqual(pyramid);
  });
  it("liest alte Zeilen ohne Liste und kaputtes JSON wie gleiche Sätze", () => {
    expect(setsOf({ sets: 2, reps: 5, weight_kg: 100 })).toEqual([{ reps: 5, kg: 100 }, { reps: 5, kg: 100 }]);
    expect(setsOf({ sets: 1, reps: 5, weight_kg: 100, set_detail: "kaputt" })).toEqual([{ reps: 5, kg: 100 }]);
  });
  it("rechnet das Volumen nur aus geschafften Sätzen", () => {
    const e = { sets: 3, reps: 8, weight_kg: 70, set_detail: summarizeSets(pyramid).setDetail, done_sets: 2 };
    expect(doneVolume(e)).toBe(12 * 60 + 10 * 65);
  });
  it("schreibt kurze Texte", () => {
    expect(setsLabel([{ reps: 10, kg: 0 }, { reps: 10, kg: 0 }, { reps: 10, kg: 0 }])).toBe("3 × 10");
    expect(setsLabel(pyramid)).toBe("3 × 12/10/8 Wdh. · 60/65/70 kg");
    expect(setsLabel([{ reps: 10, kg: 60 }, { reps: 10, kg: 62.5 }])).toBe("2 × 10 · 60/62,5 kg");
  });
  it("rechnet im SQL dasselbe Volumen", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE exercises (sets INTEGER, reps INTEGER, weight_kg REAL, done_sets INTEGER, set_detail TEXT)");
    const ins = db.prepare("INSERT INTO exercises VALUES (?, ?, ?, ?, ?)");
    ins.run(3, 8, 70, 2, summarizeSets(pyramid).setDetail);
    ins.run(3, 10, 50, 3, null);
    const row = db.prepare(`SELECT SUM(${VOLUME_SQL}) AS v FROM exercises`).get() as { v: number };
    expect(row.v).toBe(12 * 60 + 10 * 65 + 3 * 10 * 50);
  });
  it("zählt für Rekorde und Statistik nur geschaffte Sätze", () => {
    const detail = summarizeSets(pyramid).setDetail;
    const lifts = [{ name: "Bankdrücken", date: "2026-12-02", sets: 3, weight_kg: 70, reps: 8, done_sets: 2, set_detail: detail }];
    expect(computeRecords([], lifts).find((r) => r.key === "kg:bankdrücken")?.value).toBe(65);
    const p = exerciseProgress(lifts)[0]!;
    expect(p).toMatchObject({ kg: 65, reps: 10, volume: 1370 });
    expect(strengthStats(lifts, "2026-12-20").exercises[0]).toMatchObject({ bestKg: 65, bestReps: 12, volume: 1370 });
  });
});
