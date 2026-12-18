import { describe, expect, it } from "vitest";
import { dayDiff, nthDate, seriesDates } from "../shared/series";

describe("Wiederkehrende Termine", () => {
  it("jede Woche dienstags bis zum Ende der Reihe", () => {
    expect(seriesDates("2026-12-22", "weekly", { to: "2027-01-31", until: "2027-01-12" })).toEqual(["2026-12-22", "2026-12-29", "2027-01-05", "2027-01-12"]);
  });
  it("alle 2 Wochen, nach einem Stichtag weiter", () => {
    expect(seriesDates("2026-12-01", "biweekly", { after: "2026-12-15", to: "2027-01-15" })).toEqual(["2026-12-29", "2027-01-12"]);
  });
  it("monatlich am 31. nimmt den letzten Tag im Monat", () => {
    expect([1, 2, 3].map((n) => nthDate("2027-01-31", "monthly", n))).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(nthDate("2026-11-15", "monthly", 3)).toBe("2027-02-15");
  });
  it("begrenzt die Anzahl", () => {
    expect(seriesDates("2026-01-01", "weekly", { to: "2030-01-01", max: 5 })).toHaveLength(5);
    expect(dayDiff("2026-12-30", "2027-01-02")).toBe(3);
  });
});

describe("Terminreihen in der Datenbank", async () => {
  const { migratedD1 } = await import("./fakes");
  const { createSeries, extendSeries } = await import("../worker/series");
  const t = { time: "18:00", end_time: "19:00", kind: "run", title: "Training mit Alma", place: null, note: null, calendar_id: null };
  it("legt Termine mit Einladungen an und legt später nach", async () => {
    const { db, sqlite } = migratedD1();
    sqlite.exec("INSERT INTO users (email, name, invite_code) VALUES ('a@x.de', 'Nils', 'A1'), ('b@x.de', 'Alma', 'B2')");
    const r = await createSeries(db, 1, "2026-12-22", "weekly", null, t, [2], "2026-12-18");
    expect(r.count).toBe(18); // 120 Tage Horizont ab 22.12.
    const n = () => (sqlite.prepare("SELECT COUNT(*) AS n FROM meetups WHERE series_id = ?").get(r.seriesId) as { n: number }).n;
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM meetup_participants WHERE user_id = 2 AND status = 'invited'").get() as { n: number }).n).toBe(18);
    expect(await extendSeries(db, "2026-12-18")).toBe(0);
    // Sechs Wochen später kommt Nachschub, Alma hat beim letzten zugesagt und bleibt dabei
    sqlite.exec("UPDATE meetup_participants SET status = 'yes' WHERE meetup_id = (SELECT MAX(id) FROM meetups)");
    expect(await extendSeries(db, "2027-02-01")).toBe(6);
    expect(n()).toBe(24);
    expect((sqlite.prepare("SELECT status FROM meetup_participants WHERE meetup_id = (SELECT MAX(id) FROM meetups)").get() as { status: string }).status).toBe("yes");
  });
  it("hört am Ende der Reihe auf", async () => {
    const { db, sqlite } = migratedD1();
    sqlite.exec("INSERT INTO users (email, name, invite_code) VALUES ('a@x.de', 'Nils', 'A1')");
    const r = await createSeries(db, 1, "2026-12-01", "monthly", "2027-02-28", t, [], "2026-12-01");
    expect(r.count).toBe(3);
    expect(await extendSeries(db, "2027-03-01")).toBe(0);
  });
});
