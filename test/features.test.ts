import { describe, expect, it } from "vitest";
import {
  beats, challengeScores, computeRecords, dayHint, e1rm, exerciseProgress, fmtRecord, freeSlots, localParts, milestoneBadges, optimizeDay,
  canonicalName, sleepRhythm, strengthStats, weekStreak, yearReview,
} from "../shared/features";
import { generatePlan, pausedBy, toCsv, INJURY_AREAS, LIBRARY, ROUTINES } from "../shared/library";
import { recovery } from "../shared/logic";

describe("Uhrzeit in der Zeitzone", () => {
  it("rechnet UTC in deutsche Zeit um", () => {
    expect(localParts(new Date("2026-12-17T17:30:00Z"), "Europe/Berlin")).toEqual({ date: "2026-12-17", time: "18:30", minutes: 18 * 60 + 30 });
    expect(localParts(new Date("2026-07-01T23:15:00Z"), "Europe/Berlin").date).toBe("2026-07-02");
  });
  it("findet den üblichen Schlafrhythmus, auch nach Mitternacht", () => {
    const nights = [
      { sleep_start: "2026-12-10T22:30:00Z", sleep_end: "2026-12-11T05:45:00Z" },
      { sleep_start: "2026-12-11T23:10:00Z", sleep_end: "2026-12-12T06:00:00Z" },
      { sleep_start: "2026-12-12T22:50:00Z", sleep_end: "2026-12-13T06:15:00Z" },
    ];
    const r = sleepRhythm(nights, "Europe/Berlin");
    expect(r.wake).toBe(7 * 60);
    expect(r.bed).toBe(23 * 60 + 50);
  });
});

describe("Erholungs-Hinweis", () => {
  it("bezieht den Ruhepuls ein", () => {
    const base = { date: "2026-12-17", sleep_score: 80, body_battery_high: 80, stress_avg: 20 };
    const normal = recovery({ ...base, resting_hr: 50 }, [], [50, 51, 49, 50]);
    const high = recovery({ ...base, resting_hr: 58 }, [], [50, 51, 49, 50]);
    expect(normal.factors.some((f) => f.key === "restingHr")).toBe(true);
    expect(high.score!).toBeLessThan(normal.score!);
    expect(high.factors.find((f) => f.key === "restingHr")!.value).toBeLessThan(20);
  });
  it("sagt harter Tag bei guter Erholung und locker bei mittlerer", () => {
    const good = recovery({ date: "2026-12-17", sleep_score: 90, body_battery_high: 90, stress_avg: 10 });
    expect(dayHint(good, [{ kind: "run", title: "Intervalle" }]).tone).toBe("hard");
    const mid = recovery({ date: "2026-12-17", sleep_score: 60, body_battery_high: 60, stress_avg: 40 });
    const h = dayHint(mid, [{ kind: "run", title: "Intervalle" }]);
    expect(h.tone).toBe("easy");
    expect(h.text).toContain("Intervalle");
    expect(dayHint(recovery(null), []).tone).toBe("none");
  });
});

describe("Zeit-Optimierer", () => {
  it("findet freie Fenster mit Puffer", () => {
    expect(freeSlots(420, 1290, [{ start: 540, end: 1020, title: "Arbeit" }])).toEqual([{ start: 420, end: 525 }, { start: 1035, end: 1290 }]);
  });
  it("legt das Training ans Lieblingsfenster und nicht zu nah ans Schlafen", () => {
    const s = optimizeDay({
      dayStart: 420, dayEnd: 1320, prefer: "evening", bedtime: 23 * 60, now: null,
      busy: [{ start: 480, end: 1020, title: "Arbeit" }],
      items: [{ id: 1, kind: "run", title: "Intervalle" }, { id: 2, kind: "mobility", title: "Dehnen" }],
    });
    const run = s.find((x) => x.sessionId === 1)!;
    expect(run.start).toBe("17:15");
    expect(run.end).toBe("18:15");
    const mob = s.find((x) => x.sessionId === 2)!;
    expect(mob.start).not.toBeNull();
    expect(mob.start! >= "18:15" || mob.end! <= "17:15").toBe(true);
  });
  it("meldet, wenn kein Platz ist", () => {
    const s = optimizeDay({ dayStart: 420, dayEnd: 1260, prefer: "any", busy: [{ start: 400, end: 1250, title: "Ganzer Tag" }], items: [{ id: 1, kind: "strength", title: "Push" }] });
    expect(s[0].start).toBeNull();
  });
  it("plant heute nichts vor jetzt", () => {
    const s = optimizeDay({ dayStart: 420, dayEnd: 1320, prefer: "any", busy: [], now: 15 * 60 + 2, items: [{ id: 1, kind: "run", title: "Lauf" }] });
    expect(s[0].start).toBe("15:30");
  });
});

describe("Persönliche Rekorde", () => {
  const acts = [
    { id: 1, user_id: 1, type: "run", start_time: "2026-12-01T07:00:00Z", distance_m: 10000, duration_s: 3000, elevation_gain_m: 80 },
    { id: 2, user_id: 1, type: "run", start_time: "2026-12-15T07:00:00Z", distance_m: 12000, duration_s: 3480, elevation_gain_m: 120 },
  ];
  const lifts = [
    { name: "Bankdrücken", date: "2026-12-02", weight_kg: 80, reps: 5, done_sets: 3 },
    { name: "Bankdrücken", date: "2026-12-09", weight_kg: 85, reps: 3, done_sets: 1 },
    { name: "Bankdrücken", date: "2026-12-16", weight_kg: 90, reps: 1, done_sets: 0 },
  ];
  it("erkennt Bestwerte aus Läufen und Kraft-Log", () => {
    const r = computeRecords(acts, lifts);
    expect(r.find((x) => x.key === "run_longest")).toMatchObject({ value: 12000, date: "2026-12-15", activityId: 2 });
    expect(r.find((x) => x.key === "est_10k")).toMatchObject({ value: 2900, date: "2026-12-15" });
    expect(r.find((x) => x.key === "kg:bankdrücken")).toMatchObject({ value: 85, date: "2026-12-09" }); // 90 kg ohne geschafften Satz zählt nicht
  });
  it("vergleicht richtig herum", () => {
    expect(beats({ key: "est_5k", label: "", value: 1400, date: "", activityId: null, lowerIsBetter: true }, { value: 1450 })).toBe(true);
    expect(beats({ key: "est_5k", label: "", value: 1460, date: "", activityId: null, lowerIsBetter: true }, { value: 1450 })).toBe(false);
    expect(beats({ key: "run_longest", label: "", value: 5000, date: "", activityId: null, lowerIsBetter: false }, undefined)).toBe(true);
  });
  it("formatiert Rekorde", () => {
    expect(fmtRecord("est_10k", 2900)).toBe("48:20 min");
    expect(fmtRecord("run_longest", 12000)).toBe("12 km");
    expect(fmtRecord("kg:bankdrücken", 82.5)).toBe("82,5 kg");
  });
});

describe("Fortschritt pro Übung", () => {
  it("schätzt das 1RM", () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(80, 10)).toBe(106.7);
  });
  it("macht einen Punkt pro Tag", () => {
    const p = exerciseProgress([
      { name: "Kniebeuge", date: "2026-12-01", weight_kg: 100, reps: 5, done_sets: 3 },
      { name: "Kniebeuge", date: "2026-12-01", weight_kg: 60, reps: 10, done_sets: 1 },
      { name: "Kniebeuge", date: "2026-12-08", weight_kg: 105, reps: 5, done_sets: 0 },
    ]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kg: 100, reps: 5, volume: 2100 });
  });
});

describe("Challenges mit Freunden", () => {
  it("zählt Einheiten aus Aktivitäten und erledigten Plan-Einheiten ohne Doppelung", () => {
    const acts = [
      { user_id: 1, type: "run", start_time: "2026-12-14T07:00:00Z", distance_m: 8000, duration_s: 2400 },
      { user_id: 2, type: "ride", start_time: "2026-12-15T07:00:00Z", distance_m: 30000, duration_s: 3600 },
    ];
    const sessions = [{ user_id: 1, date: "2026-12-14", kind: "run" }, { user_id: 1, date: "2026-12-16", kind: "strength" }, { user_id: 2, date: "2026-12-16", kind: "rest" }];
    const s = challengeScores("sessions", [1, 2], "2026-12-14", "2026-12-20", acts, [], sessions);
    expect(s.get(1)).toBe(2);
    expect(s.get(2)).toBe(1);
    expect(challengeScores("km", [1, 2], "2026-12-14", "2026-12-20", acts, [], []).get(2)).toBe(30);
    expect(challengeScores("steps", [1], "2026-12-14", "2026-12-20", [], [{ user_id: 1, date: "2026-12-15", steps: 12000 }, { user_id: 1, date: "2026-12-30", steps: 5 }], []).get(1)).toBe(12000);
  });
});

describe("Serien und Meilensteine", () => {
  it("zählt Wochen am Stück", () => {
    const days = ["2026-11-24", "2026-12-02", "2026-12-03", "2026-12-08", "2026-12-16"];
    const r = weekStreak(days, "2026-12-17");
    expect(r.weeks).toBe(4);
    expect(r.thisWeek).toBe(1);
    expect(weekStreak(days, "2026-12-17", 2).best).toBe(1);
  });
  it("zeigt Fortschritt zu Meilensteinen", () => {
    const m = milestoneBadges([{ user_id: 1, type: "run", start_time: "2026-01-01T00:00:00Z", distance_m: 600000 }], 10, 120);
    expect(m.find((x) => x.id === "km500")!.earned).toBe(true);
    expect(m.find((x) => x.id === "km1000")!.progress).toBeCloseTo(0.6);
    expect(m.find((x) => x.id === "tonnes100")!.earned).toBe(true);
  });
});

describe("Jahresrückblick", () => {
  it("fasst das Jahr zusammen", () => {
    const r = yearReview(2026, [
      { user_id: 1, type: "run", title: "Lauf", start_time: "2026-03-02T07:00:00Z", distance_m: 10000, duration_s: 3000 },
      { user_id: 1, type: "run", title: "Halbmarathon", start_time: "2026-03-09T07:00:00Z", distance_m: 21100, duration_s: 6600 },
      { user_id: 1, type: "ride", title: "Rad", start_time: "2025-03-09T07:00:00Z", distance_m: 50000, duration_s: 6600 },
    ], [{ name: "Kniebeuge", date: "2026-05-01", weight_kg: 100, reps: 5, done_sets: 5 }], [{ date: "2026-05-01", sleep_s: 8 * 3600, sleep_score: 88, steps: 10000 }], 3);
    expect(r.count).toBe(2);
    expect(r.km).toBe(31);
    expect(r.longest?.title).toBe("Halbmarathon");
    expect(r.biggestMonth?.month).toBe("2026-03");
    expect(r.favoriteWeekday?.day).toBe("Montag");
    expect(r.strength).toMatchObject({ workouts: 1, tonnes: 2.5, topLift: { name: "Kniebeuge", kg: 100 } });
    expect(r.activeDays).toBe(3);
    expect(r.records).toBe(3);
  });
});

describe("Plan-Generator", () => {
  it("baut einen Kraftplan mit wechselnden Vorlagen", () => {
    const p = generatePlan({ goal: "muscle", weekdays: [0, 2, 4], weeks: 2, start: "2026-12-14", beginner: false });
    expect(p.templates.map((t) => t.name)).toEqual(["Push", "Pull", "Beine"]);
    expect(p.sessions).toHaveLength(6);
    expect(p.sessions[0]).toMatchObject({ date: "2026-12-14", title: "Push" });
    expect(p.sessions[3]).toMatchObject({ date: "2026-12-21", title: "Push" });
  });
  it("baut einen Laufplan mit langem Lauf am Ende der Woche und Steigerung", () => {
    const p = generatePlan({ goal: "run10k", weekdays: [1, 3, 6], weeks: 3, start: "2026-12-14", beginner: false });
    expect(p.templates).toHaveLength(0);
    const long = p.sessions.filter((s) => s.title === "Langer Lauf");
    expect(long).toHaveLength(3);
    expect(long[0].date).toBe("2026-12-20");
    expect(parseFloat(long[2].detail)).toBeGreaterThan(parseFloat(long[0].detail));
  });
  it("lässt Tage vor dem Start aus", () => {
    const p = generatePlan({ goal: "fit", weekdays: [0, 3], weeks: 1, start: "2026-12-17", beginner: true });
    expect(p.sessions.every((s) => s.date >= "2026-12-17")).toBe(true);
  });
  it("Übungen der Vorlagen stehen alle in der Bibliothek", () => {
    for (const goal of ["muscle", "strength", "fit", "hm"] as const) {
      for (const t of generatePlan({ goal, weekdays: [0, 1, 3, 5], weeks: 1, start: "2026-12-14", beginner: false }).templates)
        for (const e of t.exercises) expect(LIBRARY.some((l) => l.name === e.name)).toBe(true);
    }
  });
});

describe("Bibliothek, Verletzungen, Routinen", () => {
  it("Verletzungs-Übungen gibt es in der Bibliothek", () => {
    for (const a of Object.values(INJURY_AREAS)) for (const e of a.exercises) expect(LIBRARY.some((l) => l.name === e)).toBe(true);
  });
  it("blendet Übungen bei Verletzung aus", () => {
    expect(pausedBy("kniebeuge", [{ area: "Knie", exercises: INJURY_AREAS.Knie.exercises }])).toBe("Knie");
    expect(pausedBy("Bankdrücken", [{ area: "Knie", exercises: INJURY_AREAS.Knie.exercises }])).toBeNull();
  });
  it("Routinen haben Schritte mit Zeit", () => {
    for (const r of ROUTINES) expect(r.steps.every((s) => s.seconds > 0)).toBe(true);
  });
});

describe("CSV-Export", () => {
  it("schreibt Excel-taugliches CSV", () => {
    const csv = toCsv([{ a: 1.5, b: 'Lauf; "schnell"' }, { a: null, b: "=HYPERLINK()" }], ["a", "b"]);
    expect(csv).toBe('\uFEFFa;b\r\n1,5;"Lauf; ""schnell"""\r\n;\'=HYPERLINK()\r\n');
  });
});

describe("Kraft-Statistik", () => {
  const L = (name: string, date: string, weight_kg: number, reps = 5, done_sets = 3) => ({ name, date, weight_kg, reps, done_sets });
  it("fasst Übungen, Wochen und 30 Tage zusammen", () => {
    const s = strengthStats([
      L("Bankdrücken", "2026-10-01", 60), L("Bankdrücken", "2026-12-10", 70), L("Bankdrücken", "2026-12-16", 72.5),
      L("Kniebeuge", "2026-12-15", 100), L("Kniebeuge", "2026-12-14", 0, 5, 0),
    ], "2026-12-17");
    expect(s.exercises.map((e) => e.name)).toEqual(["Bankdrücken", "Kniebeuge"]);
    const b = s.exercises[0]!;
    expect(b.days).toBe(3);
    expect(b.bestKg).toBe(72.5);
    expect(b.lastKg).toBe(72.5);
    expect(b.changePct).toBe(20.9);
    expect(b.rising).toBe(true);
    expect(s.exercises[1]!.changePct).toBeNull();
    expect(s.weeks).toHaveLength(12);
    expect(s.weeks.at(-1)).toEqual({ week: "2026-12-14", days: 2, sets: 6, volume: 2588 });
    expect(s.last30.days).toBe(3);
    expect(s.prev30.days).toBe(0);
  });
  it("vereinheitlicht die Schreibweise", () => {
    expect(canonicalName("  bankdrücken ", ["Bankdrücken"])).toBe("Bankdrücken");
    expect(canonicalName("Face  Pulls", [])).toBe("Face Pulls");
  });
});
