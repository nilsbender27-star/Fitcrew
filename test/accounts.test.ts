/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { createUser } from "../worker/auth";
import { accountForApple } from "../worker/login";

/** Kleine D1-Nachbildung auf SQLite, mit den echten Migrationen. */
function d1(): D1Database {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  const prepare = (sql: string) => ({
    bind: (...args: never[]) => ({ first: async () => db.prepare(sql).get(...args) ?? null, run: async () => db.prepare(sql).run(...args) }),
  });
  return { prepare } as unknown as D1Database;
}

describe("Konto zu einer Apple-Anmeldung", () => {
  let db: D1Database;
  beforeEach(() => void (db = d1()));
  const opts = { linkUserId: null, consent: true, name: "Lea" };

  it("legt neue Konten nur mit Einwilligung an und findet sie wieder", async () => {
    expect(await accountForApple(db, { sub: "a", email: "lea@x.de" }, { ...opts, consent: false })).toEqual({ error: "einwilligung" });
    const first = await accountForApple(db, { sub: "a", email: "lea@x.de" }, opts);
    expect(first).toMatchObject({ user: { email: "lea@x.de", name: "Lea", apple_sub: "a" } });
    expect((first as any).user.consent_at).toBeTruthy();
    expect(await accountForApple(db, { sub: "a", email: null }, { ...opts, consent: false })).toEqual(first);
  });
  it("führt dieselbe bestätigte E-Mail zum bisherigen Konto", async () => {
    const old = await createUser(db, "nils@x.de", "Nils");
    expect(await accountForApple(db, { sub: "n", email: "nils@x.de" }, { ...opts, consent: false })).toMatchObject({ user: { id: old.id, name: "Nils" } });
  });
  it("gibt ein schon verknüpftes Konto nie an eine andere Apple-ID", async () => {
    const old = await createUser(db, "nils@x.de", "Nils");
    await accountForApple(db, { sub: "n", email: "relay@x.de" }, { ...opts, linkUserId: old.id });
    expect(await accountForApple(db, { sub: "fremd", email: "nils@x.de" }, opts)).toEqual({ error: "verknuepft" });
    const other = await createUser(db, "max@x.de", "Max");
    expect(await accountForApple(db, { sub: "n", email: null }, { ...opts, linkUserId: other.id })).toEqual({ error: "verknuepft" });
  });
});
