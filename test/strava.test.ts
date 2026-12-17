import { describe, expect, it } from "vitest";
import { decodePolyline, mapSport, mapStravaActivity } from "../worker/strava";
import { hookDate, parseHookBody, parseNum, parseSleepS } from "../worker/healthHook";

describe("Strava-Zuordnung", () => {
  it("liest eine Aktivität", () => {
    const a = mapStravaActivity({
      id: 987654321, name: "Abendlauf", sport_type: "TrailRun", start_date: "2026-12-16T17:30:00Z", moving_time: 3600, elapsed_time: 3800,
      distance: 10234.5, total_elevation_gain: 120, average_heartrate: 148.6, external_id: "garmin_ping_123", map: { summary_polyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
    });
    expect(a).toMatchObject({
      external_id: "sv:987654321", type: "run", title: "Abendlauf", start_time: "2026-12-16T17:30:00.000Z", duration_s: 3600,
      distance_m: 10234.5, elevation_gain_m: 120, avg_hr: 149, calories: null, from_garmin: true,
    });
    expect(JSON.parse(a!.route!)).toHaveLength(3);
  });
  it("ohne Start oder ID nichts", () => {
    expect(mapStravaActivity({ name: "x" })).toBeNull();
    expect(mapStravaActivity({ id: 1, start_date: "kaputt" })).toBeNull();
  });
  it("ordnet Sportarten zu", () => {
    expect(mapSport("Run")).toBe("run");
    expect(mapSport("VirtualRun")).toBe("run");
    expect(mapSport("GravelRide")).toBe("ride");
    expect(mapSport("Swim")).toBe("swim");
    expect(mapSport("WeightTraining")).toBe("strength");
    expect(mapSport("Hike")).toBe("hike");
    expect(mapSport("Yoga")).toBe("other");
  });
  it("entpackt Polylines", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  });
});

describe("Apple-Health-Kurzbefehl", () => {
  it("liest Zahlen in jeder Form", () => {
    expect(parseNum(8214)).toBe(8214);
    expect(parseNum("8.214")).toBe(8214);
    expect(parseNum("8,214")).toBe(8214);
    expect(parseNum("7,5")).toBe(7.5);
    expect(parseNum("72 count/min")).toBe(72);
    expect(parseNum([1000, "2.000"])).toBe(3000);
    expect(parseNum("abc")).toBeNull();
  });
  it("liest Schlaf", () => {
    expect(parseSleepS(450, "min")).toBe(27000);
    expect(parseSleepS("7,5", "min")).toBe(27000);
    expect(parseSleepS(27000, "min")).toBe(27000);
    expect(parseSleepS("7 Std. 30 Min.", "min")).toBe(27000);
    expect(parseSleepS("7 hr 30 min", "min")).toBe(27000);
    expect(parseSleepS("7:30", "min")).toBe(27000);
  });
  it("Datum aus dem Kurzbefehl oder heute in der eigenen Zeitzone", () => {
    expect(hookDate("2026-12-16", "Europe/Berlin")).toBe("2026-12-16");
    expect(hookDate("16.12.2026", "Europe/Berlin")).toBe("2026-12-16");
    expect(hookDate(undefined, "Europe/Berlin", new Date("2026-12-16T23:30:00Z"))).toBe("2026-12-17");
  });
  it("übernimmt nur plausible Werte", () => {
    const d = parseHookBody({ steps: "12.345", restingHr: 54, weightKg: "81,26", bodyFatPct: 0.183, sleepMin: 420, junk: 1 }, "Europe/Berlin", new Date("2026-12-17T12:00:00Z"));
    expect(d).toEqual({ date: "2026-12-17", steps: 12345, restingHr: 54, sleepS: 25200, weightKg: 81.3, bodyFatPct: 18.3 });
    expect(parseHookBody({ steps: -5, restingHr: 500, weightKg: 3 }, "Europe/Berlin")).toMatchObject({ steps: null, restingHr: null, weightKg: null });
  });
});
