-- Bedarfs- und Kalorienrechner. Beides sieht nur die Person selbst.
CREATE TABLE nutrition_profile (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sex TEXT NOT NULL CHECK (sex IN ('m', 'f', 'x')),                 -- x = keine Angabe, rechnet mit dem Mittelwert
  birth_date TEXT NOT NULL,                                        -- YYYY-MM-DD
  height_cm REAL NOT NULL,
  activity TEXT NOT NULL CHECK (activity IN ('sit', 'mixed', 'stand', 'heavy')), -- Alltag ohne Sport
  training_h REAL,                                                 -- Stunden pro Woche, NULL = aus den Aktivitäten
  goal TEXT NOT NULL CHECK (goal IN ('lose', 'lose_slow', 'keep', 'gain')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE food_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,             -- YYYY-MM-DD, Ortszeit
  meal TEXT NOT NULL CHECK (meal IN ('breakfast', 'lunch', 'dinner', 'snack')),
  name TEXT NOT NULL,
  grams REAL,                     -- NULL = ohne Menge eingetragen
  kcal REAL NOT NULL,             -- für die ganze Portion, ebenso die Nährstoffe in Gramm
  protein REAL,
  carbs REAL,
  fat REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX food_entries_user_date ON food_entries (user_id, date);
