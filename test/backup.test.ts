import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { backupKey, backupStatus, backupStep, insertSql, sqlValue } from "../worker/backup";
import type { Env } from "../worker/env";
import { fakeR2, migratedD1, polyfillFixedLengthStream } from "./fakes";

polyfillFixedLengthStream();

describe("SQL-Werte", () => {
  it("schreibt Texte, Zahlen, NULL und Bytes richtig", () => {
    expect(sqlValue(null)).toBe("NULL");
    expect(sqlValue(3.5)).toBe("3.5");
    expect(sqlValue("Alma's Lauf")).toBe("'Alma''s Lauf'");
    expect(sqlValue(new Uint8Array([0, 255]))).toBe("X'00ff'");
    expect(insertSql("t", [{ __rid: 1, a: 1, "b\"c": "x" }])).toBe(`INSERT INTO "t" ("a", "b""c") VALUES (1, 'x');\n`);
  });
});

describe("Datensicherung", () => {
  it("sichert alle Tabellen in Schritten und lässt sich in eine leere Datenbank einspielen", async () => {
    const { db, sqlite } = migratedD1();
    sqlite.exec("INSERT INTO users (email, name, invite_code) VALUES ('a@x.de', 'Nils', 'A1'), ('b@x.de', 'Alma', 'B2')");
    const ins = sqlite.prepare("INSERT INTO daily_checkins (user_id, date, energy, sleep_feel, soreness, mood, stress, note) VALUES (1, ?, 3, 3, 2, 4, 2, ?)");
    for (let i = 0; i < 700; i++) ins.run(`2025-${String((i % 12) + 1).padStart(2, "0")}-${String((Math.floor(i / 12) % 28) + 1).padStart(2, "0")}-${i}`, i % 7 ? null : "Knie zwickt, 'leicht'");
    const bucket = fakeR2();
    const env = { DB: db, BACKUP: bucket } as unknown as Env;

    expect(await backupStep(env, new Date("2026-12-18T00:30:00Z"))).toBe("waiting");
    const at = new Date("2026-12-18T01:00:00Z");
    expect(await backupStep(env, at)).toBe("started");
    let r: string;
    let steps = 0;
    do r = await backupStep(env, at); while (r === "progress" && ++steps < 100);
    expect(r).toBe("done");
    expect(steps).toBeGreaterThan(0);
    expect(await backupStep(env, at)).toBe("idle");
    // Nur noch die fertige Datei, keine Teile
    expect([...bucket.store.keys()]).toEqual([backupKey("2026-12-18")]);

    const sql = new TextDecoder().decode(bucket.store.get(backupKey("2026-12-18")));
    const fresh = new DatabaseSync(":memory:");
    fresh.exec(sql);
    expect(fresh.prepare("SELECT COUNT(*) AS n FROM daily_checkins").get()).toEqual({ n: 700 });
    expect(fresh.prepare("SELECT name FROM users ORDER BY id").all()).toEqual([{ name: "Nils" }, { name: "Alma" }]);
    // Neue Zeilen nach dem Einspielen bekommen neue IDs
    fresh.exec("INSERT INTO users (email, name, invite_code) VALUES ('c@x.de', 'Max', 'C3')");
    expect(fresh.prepare("SELECT id FROM users WHERE name = 'Max'").get()).toEqual({ id: 3 });

    // Wie das Einspiel-Skript: in kleinen Stücken, mit Fremdschlüssel-Prüfung
    // @ts-expect-error Skript ohne Typen
    const { splitSql, chunks } = await import("../scripts/restore-backup.mjs");
    const pieces: string[] = chunks(splitSql(sql), 4000);
    expect(pieces.length).toBeGreaterThan(10);
    const viaScript = new DatabaseSync(":memory:");
    viaScript.exec("PRAGMA foreign_keys = ON");
    for (const p of pieces) viaScript.exec(`BEGIN; ${p} COMMIT;`);
    expect(viaScript.prepare("SELECT COUNT(*) AS n FROM daily_checkins WHERE note LIKE '%''leicht''%'").get()).toEqual({ n: 100 });

    const status = await backupStatus(env);
    expect(status).toMatchObject({ enabled: true, count: 1, last: { date: "2026-12-18", rows: 702 } });
  });

  it("löscht Sicherungen nach 30 Tagen", async () => {
    const { db } = migratedD1();
    const bucket = fakeR2();
    await bucket.put(backupKey("2026-11-01"), "alt");
    await bucket.put(backupKey("2026-12-01"), "neu");
    await bucket.put("backups/parts/2026-12-10/00000.sql", "liegengeblieben");
    const env = { DB: db, BACKUP: bucket } as unknown as Env;
    const at = new Date("2026-12-18T03:00:00Z");
    while ((await backupStep(env, at)) !== "done");
    expect([...bucket.store.keys()].sort()).toEqual([backupKey("2026-12-01"), backupKey("2026-12-18")]);
  });

  it("macht ohne R2 nichts", async () => {
    const { db } = migratedD1();
    expect(await backupStep({ DB: db } as unknown as Env)).toBe("off");
  });
});

describe("Reihenfolge der Tabellen", () => {
  it("legt Tabellen nach denen an, auf die sie verweisen", async () => {
    const { tableOrder } = await import("../worker/backup");
    const order = tableOrder([
      { name: "meetups", sql: "CREATE TABLE meetups (id INTEGER, series_id INTEGER REFERENCES meetup_series(id), creator_id INTEGER REFERENCES users(id))" },
      { name: "users", sql: "CREATE TABLE users (id INTEGER)" },
      { name: "meetup_series", sql: "CREATE TABLE meetup_series (id INTEGER, creator_id INTEGER REFERENCES users(id))" },
    ]);
    expect(order).toEqual(["users", "meetup_series", "meetups"]);
  });
});
