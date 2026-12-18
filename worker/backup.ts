// Tägliche Datensicherung der ganzen Datenbank nach R2, als SQL-Datei zum Wiederherstellen.
//
// Ablauf: Ab 1 Uhr UTC beginnt jeden Tag eine neue Sicherung. Jeder Aufruf des 15-Minuten-Crons
// sichert ein paar hundert Zeilen als Teil-Datei, damit ein Aufruf unter der CPU-Grenze des Free-Plans
// bleibt. Sind alle Tabellen durch, werden die Teile zu einer Datei backups/fitcrew-<Datum>.sql
// zusammengefügt (ohne sie in den Speicher zu laden) und Sicherungen älter als KEEP_DAYS gelöscht.
//
// Wiederherstellen: siehe README, Abschnitt „Datensicherung“.

import type { Env } from "./env";

export const KEEP_DAYS = 30;
const PAGE_ROWS = 300;
const PAGES_PER_RUN = 4;
const START_HOUR_UTC = 1;
const PREFIX = "backups/";

type Run = { date: string; tables: string; table_idx: number; last_rowid: number; part: number; rows: number; status: string };
type Value = null | number | bigint | string | ArrayBuffer | Uint8Array | number[];

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** Ein Wert als SQL-Literal. */
export function sqlValue(v: Value | boolean | undefined): string {
  if (v == null) return "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return `'${v.replace(/'/g, "''")}'`;
  const bytes = v instanceof Uint8Array ? v : Array.isArray(v) ? Uint8Array.from(v) : new Uint8Array(v);
  return `X'${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}'`;
}

/** INSERT-Anweisungen für Zeilen einer Tabelle, eine pro Zeile (D1 begrenzt die Länge einer Anweisung). */
export function insertSql(table: string, rows: Record<string, Value>[]): string {
  if (!rows.length) return "";
  return rows.map((r) => {
    const cols = Object.keys(r).filter((k) => k !== "__rid");
    return `INSERT INTO ${ident(table)} (${cols.map(ident).join(", ")}) VALUES (${cols.map((c) => sqlValue(r[c])).join(", ")});\n`;
  }).join("");
}

/**
 * Tabellen so sortiert, dass jede nach den Tabellen kommt, auf die sie verweist (REFERENCES).
 * So passen die Fremdschlüssel auch, wenn die Datei in mehreren Stücken eingespielt wird.
 */
export function tableOrder(tables: { name: string; sql: string | null }[]): string[] {
  const names = new Set(tables.map((t) => t.name));
  const deps = new Map(tables.map((t) => [
    t.name,
    [...(t.sql ?? "").matchAll(/REFERENCES\s+["`\[]?(\w+)/gi)].map((m) => m[1]).filter((d) => d !== t.name && names.has(d)),
  ]));
  const out: string[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (n: string) => {
    if (state.get(n) === 2) return;
    if (state.get(n) === 1) return; // Kreis: Reihenfolge wie im Schema
    state.set(n, 1);
    for (const d of deps.get(n) ?? []) visit(d);
    state.set(n, 2);
    out.push(n);
  };
  for (const t of tables) visit(t.name);
  return out;
}

const partKey = (date: string, n: number) => `${PREFIX}parts/${date}/${String(n).padStart(5, "0")}.sql`;
export const backupKey = (date: string) => `${PREFIX}fitcrew-${date}.sql`;

type SchemaRow = { type: string; name: string; sql: string | null };

async function schema(db: D1Database): Promise<SchemaRow[]> {
  const { results } = await db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'backup_runs' ORDER BY rowid")
    .all<SchemaRow>();
  return results;
}

/**
 * Ein Schritt der Sicherung. Gibt zurück, was passiert ist, für Logs und Tests.
 * Ohne R2-Bucket (Binding BACKUP) passiert nichts.
 */
export async function backupStep(env: Env, now = new Date()): Promise<"off" | "waiting" | "started" | "progress" | "done" | "idle"> {
  const bucket = env.BACKUP;
  if (!bucket) return "off";
  const db = env.DB;
  const date = now.toISOString().slice(0, 10);
  let run = await db.prepare("SELECT date, tables, table_idx, last_rowid, part, rows, status FROM backup_runs WHERE date = ?").bind(date).first<Run>();
  // Nach einem Fehler geht es beim nächsten Aufruf an derselben Stelle weiter
  if (run && run.status === "done") return "idle";
  if (!run) {
    if (now.getUTCHours() < START_HOUR_UTC) return "waiting";
    const s = await schema(db);
    const tables = tableOrder(s.filter((x) => x.type === "table"));
    const head = [
      `-- FitCrew Datensicherung vom ${date}, erstellt ${now.toISOString()}`,
      "-- In eine LEERE D1-Datenbank einspielen, siehe README (Abschnitt Datensicherung).",
      "PRAGMA defer_foreign_keys = ON;",
      ...tables.map((t) => `${s.find((x) => x.name === t)!.sql};`),
      "",
    ].join("\n");
    await bucket.put(partKey(date, 0), head);
    await db.prepare("INSERT OR IGNORE INTO backup_runs (date, tables) VALUES (?, ?)").bind(date, JSON.stringify(tables)).run();
    run = { date, tables: JSON.stringify(tables), table_idx: 0, last_rowid: 0, part: 1, rows: 0, status: "running" };
    return "started";
  }

  try {
    const tables: string[] = JSON.parse(run.tables);
    // Pro Aufruf höchstens PAGES_PER_RUN volle Seiten; leere und kleine Tabellen zählen kaum
    for (let pages = 0, queries = 0; pages < PAGES_PER_RUN && queries < 20 && run.table_idx < tables.length; queries++) {
      const t = tables[run.table_idx];
      const { results } = await db
        .prepare(`SELECT rowid AS __rid, * FROM ${ident(t)} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE_ROWS}`)
        .bind(run.last_rowid)
        .all<Record<string, Value>>();
      if (results.length) {
        await bucket.put(partKey(date, run.part), insertSql(t, results));
        run.part++;
        run.rows += results.length;
        if (results.length > PAGE_ROWS / 3) pages++;
      }
      if (results.length < PAGE_ROWS) {
        run.table_idx++;
        run.last_rowid = 0;
      } else {
        run.last_rowid = Number(results[results.length - 1].__rid);
      }
      await db.prepare("UPDATE backup_runs SET table_idx = ?, last_rowid = ?, part = ?, rows = ? WHERE date = ?")
        .bind(run.table_idx, run.last_rowid, run.part, run.rows, date).run();
    }
    if (run.table_idx < tables.length) return "progress";

    // Indizes und Trigger zum Schluss, das spielt sich schneller ein
    const s = await schema(db);
    await bucket.put(partKey(date, run.part), s.filter((x) => x.type !== "table").map((x) => `${x.sql};\n`).join(""));
    const bytes = await assemble(bucket, date);
    await prune(bucket, date);
    await db.prepare("UPDATE backup_runs SET status = 'done', error = NULL, bytes = ?, finished_at = datetime('now') WHERE date = ?").bind(bytes, date).run();
    await db.prepare("DELETE FROM backup_runs WHERE date < ?").bind(shiftDate(date, -KEEP_DAYS)).run();
    return "done";
  } catch (e) {
    await db.prepare("UPDATE backup_runs SET error = ? WHERE date = ?").bind(String((e as Error).message ?? e).slice(0, 500), date).run();
    throw e;
  }
}

async function listAll(bucket: R2Bucket, prefix: string, delimiter?: string): Promise<{ objects: R2Object[]; prefixes: string[] }> {
  const objects: R2Object[] = [];
  const prefixes: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await bucket.list({ prefix, cursor, delimiter });
    objects.push(...r.objects);
    prefixes.push(...(r.delimitedPrefixes ?? []));
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return { objects, prefixes };
}

/** Fügt die Teile zu einer Datei zusammen. Gestreamt, damit nichts davon durch die CPU des Workers muss. */
async function assemble(bucket: R2Bucket, date: string): Promise<number> {
  const { objects } = await listAll(bucket, `${PREFIX}parts/${date}/`);
  objects.sort((a, b) => a.key.localeCompare(b.key));
  const total = objects.reduce((a, o) => a + o.size, 0);
  const stream = new FixedLengthStream(total);
  const pump = (async () => {
    for (const o of objects) {
      const body = await bucket.get(o.key);
      if (body) await body.body.pipeTo(stream.writable, { preventClose: true });
    }
    await stream.writable.close();
  })();
  await Promise.all([bucket.put(backupKey(date), stream.readable, { httpMetadata: { contentType: "application/sql; charset=utf-8" } }), pump]);
  await bucket.delete(objects.map((o) => o.key));
  return total;
}

function shiftDate(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Löscht Sicherungen, die älter als KEEP_DAYS sind, und liegengebliebene Teile von abgebrochenen Tagen. */
async function prune(bucket: R2Bucket, today: string) {
  const oldest = shiftDate(today, -KEEP_DAYS);
  const { objects } = await listAll(bucket, `${PREFIX}fitcrew-`);
  const old = objects.filter((o) => o.key.slice(`${PREFIX}fitcrew-`.length, `${PREFIX}fitcrew-`.length + 10) < oldest).map((o) => o.key);
  const { objects: parts } = await listAll(bucket, `${PREFIX}parts/`);
  const stale = parts.filter((o) => o.key.slice(`${PREFIX}parts/`.length, `${PREFIX}parts/`.length + 10) < today).map((o) => o.key);
  const keys = [...old, ...stale];
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
}

/** Stand der Sicherung für die App: letzte fertige Sicherung und ob gerade eine läuft. */
export async function backupStatus(env: Env) {
  if (!env.BACKUP) return { enabled: false as const };
  const last = await env.DB.prepare("SELECT date, rows, bytes, finished_at FROM backup_runs WHERE status = 'done' ORDER BY date DESC LIMIT 1")
    .first<{ date: string; rows: number; bytes: number; finished_at: string }>();
  const failed = await env.DB.prepare("SELECT date, error FROM backup_runs WHERE status != 'done' AND error IS NOT NULL ORDER BY date DESC LIMIT 1").first<{ date: string; error: string }>();
  const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM backup_runs WHERE status = 'done'").first<{ n: number }>()) ?? { n: 0 };
  return { enabled: true as const, last, count: n, keepDays: KEEP_DAYS, failed: failed && (!last || failed.date > last.date) ? failed : null };
}
