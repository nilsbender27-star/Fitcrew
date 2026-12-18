-- Täglicher Check-in: kurze Selbsteinschätzung am Morgen, ergänzt die Werte der Uhr
CREATE TABLE daily_checkins (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                 -- YYYY-MM-DD, Ortszeit
  energy INTEGER NOT NULL CHECK (energy BETWEEN 1 AND 5),         -- 1 = leer, 5 = voller Energie
  sleep_feel INTEGER NOT NULL CHECK (sleep_feel BETWEEN 1 AND 5), -- 1 = schlecht geschlafen, 5 = super
  soreness INTEGER NOT NULL CHECK (soreness BETWEEN 1 AND 5),     -- 1 = kein Muskelkater, 5 = starker
  mood INTEGER NOT NULL CHECK (mood BETWEEN 1 AND 5),             -- 1 = mies, 5 = top
  stress INTEGER NOT NULL CHECK (stress BETWEEN 1 AND 5),         -- 1 = entspannt, 5 = sehr gestresst
  sick INTEGER NOT NULL DEFAULT 0,    -- 1 = fühlt sich krank
  sore_areas TEXT NOT NULL DEFAULT '[]', -- JSON-Liste, z. B. ["Beine"]
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, date)
);
