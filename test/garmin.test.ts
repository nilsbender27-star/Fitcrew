import { describe, expect, it } from "vitest";
import { byDate, mapActivity, mapHrv, mapSleep, mapType, pickBodyBattery, pickSteps } from "../worker/garmin";

describe("Garmin-Zuordnung", () => {
  it("liest eine Aktivität", () => {
    const a = mapActivity({
      activityId: 123, activityName: "Lockerer Lauf", startTimeGMT: "2026-12-16 06:30:00",
      activityType: { typeKey: "running" }, distance: 12100.5, duration: 4011.2, elevationGain: 64, averageHR: 141.4, calories: 800,
    });
    expect(a).toEqual({
      external_id: "123", type: "run", title: "Lockerer Lauf", device: null, start_time: "2026-12-16T06:30:00.000Z",
      duration_s: 4011, distance_m: 12100.5, elevation_gain_m: 64, avg_hr: 141, calories: 800,
    });
  });
  it("ordnet Sportarten zu", () => {
    expect(mapType("trail_running")).toBe("run");
    expect(mapType("road_biking")).toBe("ride");
    expect(mapType("lap_swimming")).toBe("swim");
    expect(mapType("strength_training")).toBe("strength");
    expect(mapType("yoga")).toBe("other");
  });
  it("liest Schlaf und HRV", () => {
    expect(mapSleep({ dailySleepDTO: { sleepTimeSeconds: 27720, deepSleepSeconds: 5280, sleepScores: { overall: { value: 84 } } } })).toMatchObject({ sleep_s: 27720, deep_s: 5280, sleep_score: 84 });
    expect(mapHrv({ hrvSummary: { lastNightAvg: 58, baseline: { balancedLow: 50, balancedUpper: 66 } } })).toEqual({ hrv_avg: 58, hrv_baseline_low: 50, hrv_baseline_high: 66 });
    expect(mapSleep(null)).toEqual({});
  });
  it("liest Tageslisten", () => {
    const s = byDate([{ calendarDate: "2026-12-15", totalSteps: 8214 }], pickSteps);
    expect(s.get("2026-12-15")).toEqual({ steps: 8214 });
    const bb = byDate([{ date: "2026-12-15", bodyBatteryValuesArray: [[1, 20], [2, 78], [3, 40]] }], pickBodyBattery);
    expect(bb.get("2026-12-15")).toEqual({ body_battery_high: 78, body_battery_low: 20 });
  });
});
