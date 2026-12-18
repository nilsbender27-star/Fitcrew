-- Tägliche Datensicherung nach R2: Fortschritt pro Tag. Gesichert wird in kleinen Schritten,
-- damit jeder Cron-Aufruf unter der CPU-Grenze des Free-Plans bleibt.
CREATE TABLE backup_runs (
  date TEXT PRIMARY KEY,               -- YYYY-MM-DD (UTC)
  tables TEXT NOT NULL,                -- JSON-Liste der Tabellen in Sicherungs-Reihenfolge
  table_idx INTEGER NOT NULL DEFAULT 0,
  last_rowid INTEGER NOT NULL DEFAULT 0,
  part INTEGER NOT NULL DEFAULT 1,     -- nächste Teil-Datei, 0 ist das Schema
  rows INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER,
  status TEXT NOT NULL DEFAULT 'running', -- running | done (bei Fehler steht er in error, der nächste Aufruf macht weiter)
  error TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

-- Check-in: Alkohol und Koffein vom Vortag (freiwillig, NULL = nicht angegeben)
ALTER TABLE daily_checkins ADD COLUMN alcohol INTEGER;        -- Getränke gestern: 0, 1, 2, 3 (= 3 oder mehr)
ALTER TABLE daily_checkins ADD COLUMN caffeine INTEGER;       -- Tassen Kaffee/Energy gestern: 0 bis 4 (= 4 oder mehr)
ALTER TABLE daily_checkins ADD COLUMN caffeine_late INTEGER;  -- 1 = gestern nach 14 Uhr noch Koffein

-- Wiederkehrende Termine: jeder Termin der Reihe ist eine eigene Zeile in meetups mit derselben series_id.
-- So funktionieren Zusagen, Einladungen und Ändern pro Termin wie bisher.
CREATE TABLE meetup_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  freq TEXT NOT NULL,                  -- weekly | biweekly | monthly
  first_date TEXT NOT NULL,            -- erster Termin, von hier aus wird gezählt
  until TEXT,                          -- letzter möglicher Tag, NULL = ohne Ende
  generated_until TEXT NOT NULL,       -- bis hierhin sind Termine angelegt
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE meetups ADD COLUMN series_id INTEGER REFERENCES meetup_series(id) ON DELETE SET NULL;
CREATE INDEX meetups_series ON meetups (series_id, date);
