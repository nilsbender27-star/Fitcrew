import { describe, expect, it } from "vitest";
import { togetherSlots } from "../shared/together";

const h = (x: number) => x * 60;

describe("Gemeinsame Einheit vorschlagen", () => {
  it("findet die Zeit, in der beide frei sind, zur gemeinsamen Lieblingszeit", () => {
    const slots = togetherSlots([{
      date: "2026-12-22",
      people: [
        { start: h(7), end: h(21), prefer: "evening", busy: [{ start: h(9), end: h(17), title: "Arbeit" }] },
        { start: h(8), end: h(22), prefer: "evening", busy: [{ start: h(17), end: h(18), title: "Zahnarzt" }] },
      ],
    }], 60);
    expect(slots[0]).toMatchObject({ date: "2026-12-22", start: "18:15", end: "19:15" });
    expect(slots[0].reason).toContain("abends");
    // Nie in einem belegten Block
    for (const s of slots) expect(s.start >= "17:00" && s.start < "18:15").toBe(false);
  });
  it("schlägt nichts vor, wenn kein gemeinsames Fenster lang genug ist", () => {
    expect(togetherSlots([{
      date: "2026-12-22",
      people: [
        { start: h(7), end: h(12), prefer: "any", busy: [] },
        { start: h(11), end: h(22), prefer: "any", busy: [] },
      ],
    }], 90)).toEqual([]);
  });
  it("beginnt heute nicht in der Vergangenheit", () => {
    const s = togetherSlots([{ date: "2026-12-22", now: h(15) + 10, people: [{ start: h(7), end: h(21), prefer: "any", busy: [] }, { start: h(7), end: h(21), prefer: "any", busy: [] }] }], 60);
    expect(s.every((x) => x.start >= "15:45")).toBe(true);
    expect(s[0].start).toBe("17:30"); // übliche Trainingszeit unter der Woche
  });
});
