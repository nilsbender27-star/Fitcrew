// Spielt eine Datensicherung aus R2 (backups/fitcrew-<Datum>.sql) in eine LEERE D1-Datenbank ein.
//
//   node scripts/restore-backup.mjs <datei.sql> <D1-ID>            einspielen
//   node scripts/restore-backup.mjs <datei.sql> --check            nur lokal prüfen, nichts hochladen
//
// Die Datei wird in Stücke geteilt und mit "npx cf d1 query" Stück für Stück ausgeführt.
// Gibt es eine Tabelle schon, bricht das erste Stück ab: Die Ziel-Datenbank muss leer sein.
// Vollständige Anleitung: README, Abschnitt „Datensicherung“.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Teilt SQL in einzelne Anweisungen. Strichpunkte in Texten ('…') und Namen ("…") zählen nicht. */
export function splitSql(sql) {
  const out = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      cur += ch;
      if (ch === quote) {
        if (sql[i + 1] === quote) cur += sql[++i];
        else quote = null;
      }
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    if (ch === ";") {
      if (cur.trim()) out.push(cur.trim() + ";");
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim() + ";");
  return out;
}

/** Fasst Anweisungen zu Stücken zusammen, jedes mit aufgeschobener Fremdschlüssel-Prüfung. */
export function chunks(statements, maxBytes) {
  const head = "PRAGMA defer_foreign_keys = ON;";
  const body = statements.filter((s) => !/^PRAGMA\s+defer_foreign_keys/i.test(s));
  const out = [];
  let cur = [];
  let size = head.length;
  for (const s of body) {
    const n = Buffer.byteLength(s) + 1;
    if (cur.length && size + n > maxBytes) {
      out.push([head, ...cur].join("\n"));
      cur = [];
      size = head.length;
    }
    cur.push(s);
    size += n;
  }
  if (cur.length) out.push([head, ...cur].join("\n"));
  return out;
}

async function main() {
  const [file, target] = process.argv.slice(2);
  if (!file || !target) {
    console.error("Aufruf: node scripts/restore-backup.mjs <datei.sql> <D1-ID>   oder   … <datei.sql> --check");
    process.exit(1);
  }
  const statements = splitSql(readFileSync(file, "utf8"));
  const tables = statements.filter((s) => /^CREATE TABLE/i.test(s)).length;
  const rows = statements.filter((s) => /^INSERT/i.test(s)).length;
  console.log(`${file}: ${tables} Tabellen, ${rows} Zeilen`);
  if (target === "--check") {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(file, "utf8"));
    console.log("Lässt sich fehlerfrei einspielen.");
    return;
  }
  // Windows begrenzt die Länge einer Befehlszeile stärker
  const parts = chunks(statements, process.platform === "win32" ? 24_000 : 90_000);
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  for (let i = 0; i < parts.length; i++) {
    process.stdout.write(`Stück ${i + 1} von ${parts.length} … `);
    execFileSync(npx, ["cf", "d1", "query", target, "--sql", parts[i]], { stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
    console.log("ok");
  }
  console.log("Fertig. Jetzt in cloudflare.config.ts bei DB die neue ID eintragen und npm run deploy.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e) => (console.error(e.message ?? e), process.exit(1)));
