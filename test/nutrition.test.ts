import { describe, expect, it } from "vitest";
import { FOODS, ageOn, basalRate, dailyNeed, portionOf, searchFoods, trainingKcal } from "../shared/nutrition";

const nils = { sex: "m", age: 30, heightCm: 180, weightKg: 80, activity: "sit", goal: "keep", trainingPerDay: 300 } as const;

describe("Bedarfsrechner", () => {
  it("rechnet das Alter in vollen Jahren", () => {
    expect(ageOn("2000-06-15", "2027-06-14")).toBe(26);
    expect(ageOn("2000-06-15", "2027-06-15")).toBe(27);
  });
  it("Grundumsatz nach Mifflin-St Jeor", () => {
    expect(basalRate("m", 80, 180, 30)).toBe(1780);
    expect(basalRate("f", 80, 180, 30)).toBe(1614);
    expect(basalRate("x", 80, 180, 30)).toBe(1697);
  });
  it("zählt Alltag und Training dazu, Nährstoffe ergeben das Ziel", () => {
    const n = dailyNeed(nils);
    expect(n).toMatchObject({ bmr: 1780, daily: 710, training: 300, total: 2790, target: 2790, protein: 128, note: null });
    expect(Math.abs(n.protein * 4 + n.carbs * 4 + n.fat * 9 - n.target)).toBeLessThan(10);
    expect(dailyNeed({ ...nils, goal: "lose" }).target).toBe(2240);
    expect(dailyNeed({ ...nils, goal: "gain" }).target).toBe(3070);
  });
  it("kein Abnehmziel unter 18, bei Untergewicht oder unter dem Grundumsatz", () => {
    expect(dailyNeed({ ...nils, age: 17, goal: "lose" })).toMatchObject({ goal: "keep" });
    expect(dailyNeed({ ...nils, weightKg: 55, goal: "lose_slow" })).toMatchObject({ goal: "keep" });
    const small = dailyNeed({ sex: "f", age: 60, heightCm: 155, weightKg: 55, activity: "sit", goal: "lose", trainingPerDay: 0 });
    expect(small.target).toBe(small.bmr);
    expect(small.note).toContain("Grundumsatz");
  });
  it("Training zählt ohne Grundumsatz, ohne Kalorien wird geschätzt", () => {
    expect(trainingKcal({ type: "run", duration_s: 3600, calories: 800 }, 80, 1800)).toBe(725);
    expect(trainingKcal({ type: "run", duration_s: 3600, calories: null }, 80, 1800)).toBe(640);
    expect(trainingKcal({ type: "run", duration_s: null }, 80, 1800)).toBe(0);
  });
});

describe("Kalorienrechner", () => {
  it("rechnet Portionen um", () => {
    expect(portionOf({ kcal: 370, protein: 13, carbs: 59, fat: 7 }, 60)).toEqual({ kcal: 222, protein: 7.8, carbs: 35.4, fat: 4.2 });
  });
  it("Liste ist vollständig, eindeutig und passt zu den Nährstoffen", () => {
    expect(new Set(FOODS.map((f) => f.name)).size).toBe(FOODS.length);
    for (const f of FOODS) {
      expect([f.kcal, f.protein, f.carbs, f.fat, f.portion].every(Number.isFinite), f.name).toBe(true);
      // Alkohol, Ballaststoffe und Kakao erklären Abweichungen, grobe Tippfehler nicht
      if (/Bier|Wein/.test(f.name)) continue;
      expect(Math.abs(f.protein * 4 + f.carbs * 4 + f.fat * 9 - f.kcal), f.name).toBeLessThanOrEqual(Math.max(15, f.kcal * 0.12));
    }
  });
  it("sucht auch ohne Umlaute, Treffer am Anfang zuerst", () => {
    expect(searchFoods(FOODS, "muesli")[0].name).toBe("Müsli ohne Zucker");
    expect(searchFoods(FOODS, "nudeln")[0].name).toBe("Nudeln, gekocht");
    expect(searchFoods(FOODS, "xyz")).toEqual([]);
  });
});
