import { describe, expect, it } from "vitest";
import { addMonths, daysInMonth, monthOverview, pctChange, weekOverview, type ActivityLite, type DailyMetrics } from "../shared/logic";

const act = (date: string, type: string, km: number, min: number, elev = 0): ActivityLite => ({
  user_id: 1, type, start_time: date + "T07:00:00Z", distance_m: km * 1000, duration_s: min * 60, elevation_gain_m: elev,
});

describe("Monatsrechnung", () => {
  it("kennt Monatslängen und springt über Jahresgrenzen", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-12")).toBe(31);
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
  });
  it("Prozent nur mit Vergleichswert", () => {
    expect(pctChange(120, 100)).toBe(20);
    expect(pctChange(5, 0)).toBeNull();
    expect(pctChange(null, 4)).toBeNull();
  });
});

describe("Monatsüberblick", () => {
  const acts = [
    act("2026-11-03", "run", 10, 55, 80),
    act("2026-11-20", "run", 12, 65), // nach dem 17. -> zählt im laufenden Vergleich nicht
    act("2026-12-02", "run", 8, 44, 50),
    act("2026-12-02", "strength", 0, 45),
    act("2026-12-10", "ride", 40, 90, 300),
  ];
  const metrics: DailyMetrics[] = [
    { date: "2026-11-05", steps: 8000, sleep_s: 6 * 3600, sleep_score: 60, resting_hr: 52 },
    { date: "2026-12-05", steps: 12000, sleep_s: 8 * 3600, sleep_score: 80, resting_hr: 50, hrv_avg: 60 },
    { date: "2026-12-06", steps: 9000, sleep_s: 7 * 3600, sleep_score: 70, resting_hr: 48, hrv_avg: 50 },
  ];

  it("laufender Monat wird mit denselben Tagen des Vormonats verglichen", () => {
    const o = monthOverview("2026-12", "2026-12-17", acts, metrics);
    expect(o.running).toBe(true);
    expect(o.current.to).toBe("2026-12-17");
    expect(o.previous.from).toBe("2026-11-01");
    expect(o.previous.to).toBe("2026-11-17");
    expect(o.current.activities.count).toBe(3);
    expect(o.current.activities.activeDays).toBe(2);
    expect(o.current.activities.distance_m).toBe(48000);
    expect(o.current.activities.elevation_gain_m).toBe(350);
    expect(o.previous.activities.count).toBe(1);
    expect(o.current.activities.byType.map((t) => t.type)).toEqual(["ride", "run", "strength"]);
  });

  it("abgeschlossener Monat nimmt den ganzen Vormonat", () => {
    const o = monthOverview("2026-11", "2026-12-17", acts, metrics);
    expect(o.running).toBe(false);
    expect(o.current.to).toBe("2026-11-30");
    expect(o.current.activities.count).toBe(2);
    expect(o.previous.to).toBe("2026-10-31");
  });

  it("rechnet Durchschnitte aus den Garmin-Tageswerten", () => {
    const o = monthOverview("2026-12", "2026-12-17", acts, metrics);
    expect(o.current.days).toBe(2);
    expect(o.current.steps).toEqual({ total: 21000, avg: 10500, days10k: 1 });
    expect(o.current.sleep.avg_s).toBe(7.5 * 3600);
    expect(o.current.sleep.nights7h).toBe(2);
    expect(o.current.sleep.avgScore).toBe(75);
    expect(o.current.restingHr).toBe(49);
    expect(o.current.hrv).toBe(55);
    expect(o.previous.hrv).toBeNull();
    expect(o.previous.sleep.avg_s).toBe(6 * 3600);
  });

  it("Monatsende im kürzeren Vormonat", () => {
    const o = monthOverview("2027-03", "2027-03-31", [], []);
    expect(o.previous.to).toBe("2027-02-28");
  });
});

describe("Wochenüberblick", () => {
  const acts = [act("2026-12-07", "run", 10, 50), act("2026-12-10", "run", 8, 40), act("2026-12-14", "run", 12, 60), act("2026-12-16", "ride", 30, 70)];
  const metrics: DailyMetrics[] = [{ date: "2026-12-08", steps: 6000 }, { date: "2026-12-15", steps: 11000 }];

  it("laufende Woche wird mit denselben Wochentagen der Vorwoche verglichen", () => {
    const o = weekOverview("2026-12-17", "2026-12-17", acts, metrics); // Donnerstag
    expect(o.week).toBe("2026-12-14");
    expect(o.running).toBe(true);
    expect([o.current.from, o.current.to]).toEqual(["2026-12-14", "2026-12-17"]);
    expect([o.previous.from, o.previous.to]).toEqual(["2026-12-07", "2026-12-10"]);
    expect(o.current.activities.distance_m).toBe(42000);
    expect(o.previous.activities.distance_m).toBe(18000);
    expect(o.current.steps.avg).toBe(11000);
  });

  it("abgeschlossene Woche läuft Montag bis Sonntag", () => {
    const o = weekOverview("2026-12-07", "2026-12-17", acts, metrics);
    expect(o.running).toBe(false);
    expect([o.current.from, o.current.to]).toEqual(["2026-12-07", "2026-12-13"]);
    expect(o.previous.to).toBe("2026-12-06");
  });
});
