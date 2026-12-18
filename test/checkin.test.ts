import { describe, expect, it } from "vitest";
import { agenda, checkinHint, combineRecovery, feelScore, trainingLoad, type Checkin } from "../shared/checkin";
import { recovery } from "../shared/logic";

const ci = (o: Partial<Checkin> = {}): Checkin => ({ date: "2026-12-18", energy: 4, sleep_feel: 4, soreness: 1, mood: 4, stress: 2, sick: false, sore_areas: [], ...o });
const goodWatch = { date: "2026-12-18", sleep_score: 85, body_battery_high: 85, stress_avg: 20 };

describe("Täglicher Check-in", () => {
  it("bewertet das Gefühl zwischen 10 und 95", () => {
    expect(feelScore(ci({ energy: 5, sleep_feel: 5, soreness: 1, mood: 5, stress: 1 }))).toBe(95);
    expect(feelScore(ci({ energy: 1, sleep_feel: 1, soreness: 5, mood: 1, stress: 5 }))).toBe(10);
  });
  it("lässt ohne Check-in alles wie bisher", () => {
    const rec = recovery(goodWatch);
    expect(combineRecovery(rec, null).score).toBe(rec.score);
  });
  it("mischt Uhr und Gefühl, ein schlechtes Gefühl zieht den Score runter", () => {
    const rec = recovery(goodWatch);
    const bad = combineRecovery(rec, ci({ energy: 1, sleep_feel: 1, soreness: 4, mood: 2, stress: 4 }));
    expect(bad.score!).toBeLessThan(rec.score!);
    expect(bad.factors.find((f) => f.key === "feel")?.weight).toBeCloseTo(0.35);
    expect(bad.factors.reduce((a, f) => a + f.weight, 0)).toBeCloseTo(1);
  });
  it("nimmt ohne Uhr-Werte nur das Gefühl", () => {
    const r = combineRecovery(recovery(null), ci());
    expect(r.score).toBe(feelScore(ci()));
    expect(r.device).toBeNull();
  });
  it("schickt Kranke in die Pause", () => {
    const r = combineRecovery(recovery(goodWatch), ci({ sick: true }));
    expect(r.score).toBeLessThanOrEqual(40);
    const h = checkinHint(r, ci({ sick: true }), [{ kind: "run", title: "Intervalle", done: 0 }]);
    expect(h.tone).toBe("rest");
    expect(h.text).toContain("Intervalle");
  });
  it("warnt bei starkem Muskelkater vor der passenden Einheit", () => {
    const c = ci({ soreness: 5, sore_areas: ["Beine"] });
    const h = checkinHint(combineRecovery(recovery(goodWatch), c), c, [{ kind: "strength", title: "Kniebeugen schwer", done: 0 }]);
    expect(h.tone).not.toBe("hard");
    expect(h.text).toContain("Kniebeugen schwer");
  });
});

describe("Trainingsbelastung", () => {
  const act = (day: string, min: number) => ({ start_time: `${day}T08:00:00Z`, duration_s: min * 60, type: "run" });
  it("erkennt deutlich mehr als üblich", () => {
    const acts = [act("2026-11-25", 60), act("2026-12-02", 60), act("2026-12-09", 60), act("2026-12-14", 60), act("2026-12-16", 60), act("2026-12-17", 60)];
    const l = trainingLoad(acts, "2026-12-18");
    expect(l.last7Min).toBe(180);
    expect(l.usualMin).toBe(60);
    expect(l.label).toBe("hoch");
  });
  it("sagt ohne Verlauf nur die Summe", () => {
    expect(trainingLoad([act("2026-12-17", 45)], "2026-12-18").label).toBe("neu");
  });
});

describe("Was ansteht", () => {
  it("sortiert nach Uhrzeit, ohne Uhrzeit ans Ende, ohne Ruhetage", () => {
    const a = agenda(
      [{ id: 1, time: null, title: "Mobility", kind: "mobility", done: 0 }, { id: 2, time: "18:00", title: "Lauf", kind: "run", done: 0 }, { id: 3, time: null, title: "Ruhe", kind: "rest", done: 0 }],
      [{ id: 9, time: "09:00", title: "Uni", kind: "work" }],
    );
    expect(a.map((x) => x.title)).toEqual(["Uni", "Lauf", "Mobility"]);
  });
});

describe("Check-in-Muster", async () => {
  const { checkinPatterns, checkinHint } = await import("../shared/checkin");
  const day = (i: number, over: Partial<import("../shared/checkin").HistoryDay> = {}) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`, energy: 4, sleep_feel: 4, soreness: 2, mood: 4, stress: 2, sick: false,
    alcohol: 0, caffeine: 1, caffeine_late: false, sleep_s: 7.5 * 3600, sleep_score: 80, hrv: 60, resting_hr: 50, train_prev_min: 30, ...over,
  });
  it("findet: nach wenig Schlaf ist die Energie niedrig", () => {
    const days = Array.from({ length: 20 }, (_, i) => (i % 4 === 0 ? day(i, { sleep_s: 5.5 * 3600, energy: 2 }) : day(i)));
    const p = checkinPatterns(days);
    expect(p[0].text).toContain("Nach weniger als 6,5 h Schlaf liegt deine Energie im Schnitt bei 2,0 statt 4,0 (5 von 20 Tagen)");
    expect(p[0].tone).toBe("bad");
  });
  it("findet Alkohol und HRV, aber nichts bei zu wenigen Tagen", () => {
    const days = Array.from({ length: 20 }, (_, i) => (i % 5 === 0 ? day(i, { alcohol: 2, hrv: 45 }) : day(i)));
    expect(checkinPatterns(days).some((p) => p.id === "alcohol-hrv")).toBe(true);
    expect(checkinPatterns(days.slice(0, 6))).toEqual([]);
  });
  it("Alkohol gestern landet im Tageshinweis", () => {
    const r = { score: 80, label: "gut", advice: "", factors: [] };
    const ci = { date: "2026-12-18", energy: 4, sleep_feel: 3, soreness: 1, mood: 4, stress: 2, sick: false, sore_areas: [], alcohol: 3 };
    const h = checkinHint(r, ci, [{ kind: "run", title: "Intervalle" }]);
    expect(h.text).toContain("Alkohol gestern");
    expect(h.tone).not.toBe("hard");
  });
});
