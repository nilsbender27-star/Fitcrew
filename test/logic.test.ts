import { describe, expect, it } from "vitest";
import {
  activeDays, addDays, badges, bestEfforts, coachSuggestion, fmtDuration, recovery, simplifyRoute, streak, sumBy, weekStart,
} from "../shared/logic";

describe("Datum", () => {
  it("findet den Montag der Woche", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-14"); // Mittwoch
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sonntag
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });
  it("rechnet über Monatsgrenzen", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("Erholungs-Check", () => {
  it("ohne Daten gibt es keinen Score", () => {
    expect(recovery(null).score).toBeNull();
  });
  it("gute Nacht ergibt bereit", () => {
    const r = recovery({ date: "2026-12-16", sleep_score: 85, hrv_avg: 58, hrv_baseline_low: 50, hrv_baseline_high: 65, body_battery_high: 80, stress_avg: 20 });
    expect(r.score).toBeGreaterThanOrEqual(75);
    expect(r.label).toBe("bereit");
    expect(r.factors).toHaveLength(4);
  });
  it("schlechte Nacht und niedrige HRV ergibt erholen", () => {
    const r = recovery({ date: "2026-12-16", sleep_score: 40, hrv_avg: 35, hrv_baseline_low: 50, hrv_baseline_high: 65, body_battery_high: 35, stress_avg: 55 });
    expect(r.label).toBe("erholen");
    expect(r.advice).toContain("am schwächsten".replace("am", "Am"));
  });
  it("rechnet mit fehlenden Werten", () => {
    const r = recovery({ date: "2026-12-16", sleep_s: 8 * 3600 });
    expect(r.score).toBe(90);
  });
});

describe("Coach", () => {
  const sessions = [
    { id: 1, date: "2026-12-17", kind: "run", title: "Intervalle", detail: "6 × 800 m", done: 0 },
    { id: 2, date: "2026-12-18", kind: "run", title: "Lockerer Lauf", detail: "Zone 2", done: 0 },
  ];
  it("schiebt die harte Einheit nach zwei kurzen Nächten", () => {
    const m = [
      { date: "2026-12-14", sleep_s: 6 * 3600 },
      { date: "2026-12-15", sleep_s: 6 * 3600 },
      { date: "2026-12-16", sleep_s: 7.8 * 3600 },
    ];
    const s = coachSuggestion("2026-12-16", m, sessions);
    expect(s?.sessionId).toBe(1);
    expect(s?.moveTo).toBe("2026-12-18");
    expect(s?.easy.date).toBe("2026-12-17");
  });
  it("schweigt bei gutem Schlaf", () => {
    const m = [
      { date: "2026-12-15", sleep_s: 8 * 3600 },
      { date: "2026-12-16", sleep_s: 7.5 * 3600 },
    ];
    expect(coachSuggestion("2026-12-16", m, sessions)).toBeNull();
  });
  it("schweigt, wenn keine harte Einheit ansteht", () => {
    const m = [
      { date: "2026-12-15", sleep_s: 5 * 3600 },
      { date: "2026-12-16", sleep_s: 5 * 3600 },
    ];
    expect(coachSuggestion("2026-12-16", m, [sessions[1]])).toBeNull();
  });
});

describe("Serien, Abzeichen, Duelle", () => {
  const acts = [
    { user_id: 1, type: "run", start_time: "2026-12-14T06:00:00Z", duration_s: 2700, distance_m: 10000, elevation_gain_m: 50 },
    { user_id: 1, type: "run", start_time: "2026-12-15T17:00:00Z", duration_s: 6300, distance_m: 21100, elevation_gain_m: 120 },
    { user_id: 2, type: "ride", start_time: "2026-12-16T16:00:00Z", duration_s: 5400, distance_m: 48000, elevation_gain_m: 620 },
  ];
  it("zählt die Serie bis heute oder gestern", () => {
    const days = activeDays(acts, [{ date: "2026-12-13", steps: 12000 }]);
    expect(streak(days, "2026-12-16")).toBe(4);
    expect(streak(days, "2026-12-17")).toBe(4);
    expect(streak(days, "2026-12-19")).toBe(0);
  });
  it("vergibt Abzeichen", () => {
    const b = Object.fromEntries(badges(acts, []).map((x) => [x.id, x.earned]));
    expect(b.hm).toBe(true);
    expect(b["10k48"]).toBe(true);
    expect(b.marathon).toBe(false);
  });
  it("summiert pro Person im Zeitraum", () => {
    const km = sumBy(acts, "2026-12-14", "2026-12-20", "distance_m");
    expect(km.get(1)).toBe(31100);
    expect(km.get(2)).toBe(48000);
    expect(sumBy(acts, "2026-12-16", "2026-12-16", "distance_m", ["run"]).size).toBe(0);
  });
  it("schätzt Bestzeiten aus der Pace", () => {
    const best = bestEfforts(acts);
    expect(best.map((b) => b.label)).toEqual(["5 km", "10 km", "Halbmarathon"]);
    expect(fmtDuration(best[1].seconds)).toBe("45:00");
  });
});

describe("Strecke", () => {
  it("dünnt lange Strecken aus", () => {
    const pts = Array.from({ length: 1000 }, (_, i) => [50 + i / 1e4, 8 + i / 1e4] as [number, number]);
    const s = simplifyRoute(pts, 100);
    expect(s.length).toBe(101);
    expect(s[s.length - 1]).toEqual([50.0999, 8.0999]);
  });
});
