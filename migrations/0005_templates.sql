-- Feste Trainingspläne (Vorlagen): einmal anlegen, beliebig oft starten.
-- Beim Start entsteht eine Einheit im Wochenplan und die Übungen landen vorausgefüllt im Kraft-Log.
CREATE TABLE templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'strength',   -- run, strength, ride, swim, mobility
  note TEXT,
  last_used TEXT,                          -- YYYY-MM-DD des letzten Starts
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX templates_user ON templates (user_id);

CREATE TABLE template_exercises (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  sets INTEGER NOT NULL,
  reps INTEGER NOT NULL,
  weight_kg REAL NOT NULL DEFAULT 0
);
CREATE INDEX template_exercises_template ON template_exercises (template_id, position);

-- Aus welchem Plan eine Einheit gestartet wurde
ALTER TABLE sessions ADD COLUMN template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL;
