/// <reference types="node" />
// Kleine Nachbauten von D1 und R2 für Tests, auf Basis von node:sqlite.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

export function fakeD1(sqlite = new DatabaseSync(":memory:")) {
  sqlite.exec("PRAGMA foreign_keys = ON");
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async <T = Row>() => ({ results: sqlite.prepare(sql).all(...(args as never[])) as T[] }),
    first: async <T = Row>() => (sqlite.prepare(sql).get(...(args as never[])) as T | undefined) ?? null,
    run: async () => {
      const r = sqlite.prepare(sql).run(...(args as never[]));
      return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    _exec: () => sqlite.prepare(sql).run(...(args as never[])),
  });
  const db = {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: ReturnType<typeof stmt>[]) => {
      sqlite.exec("BEGIN");
      try {
        for (const s of list) s._exec();
        sqlite.exec("COMMIT");
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
      return [];
    },
    exec: async (sql: string) => sqlite.exec(sql),
  };
  return { db: db as unknown as D1Database, sqlite };
}

/** Datenbank mit allen Migrationen. */
export function migratedD1() {
  const f = fakeD1();
  const dir = join(import.meta.dirname, "..", "migrations");
  for (const file of readdirSync(dir).filter((x: string) => x.endsWith(".sql")).sort()) f.sqlite.exec(readFileSync(join(dir, file), "utf8"));
  return f;
}

async function toBytes(v: unknown): Promise<Uint8Array> {
  if (typeof v === "string") return new TextEncoder().encode(v);
  if (v instanceof ReadableStream) return new Uint8Array(await new Response(v).arrayBuffer());
  if (v instanceof Uint8Array) return v;
  throw new Error("unbekannter Typ");
}

export function fakeR2() {
  const store = new Map<string, Uint8Array>();
  const bucket = {
    store,
    put: async (key: string, v: unknown) => void store.set(key, await toBytes(v)),
    get: async (key: string) => {
      const b = store.get(key);
      return b ? { body: new Response(b as BodyInit).body!, text: async () => new TextDecoder().decode(b) } : null;
    },
    delete: async (keys: string | string[]) => void (Array.isArray(keys) ? keys : [keys]).forEach((k) => store.delete(k)),
    list: async ({ prefix = "", cursor, delimiter }: { prefix?: string; cursor?: string; delimiter?: string }) => {
      const all = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = all.slice(start, start + 2); // kleine Seiten, damit das Blättern mitgetestet wird
      return {
        objects: page.map((key) => ({ key, size: store.get(key)!.length })),
        delimitedPrefixes: delimiter ? [] : [],
        truncated: start + 2 < all.length,
        cursor: String(start + 2),
      };
    },
  };
  return bucket;
}

/** FixedLengthStream gibt es nur in Workers. */
export function polyfillFixedLengthStream() {
  (globalThis as Record<string, unknown>).FixedLengthStream ??= class extends TransformStream {
    constructor(_n: number) {
      super();
    }
  };
}
