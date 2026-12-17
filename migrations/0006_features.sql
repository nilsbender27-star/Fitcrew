-- Tagesplaner, Zeit-Optimierer und Erinnerungen: Einheiten bekommen eine Uhrzeit und eine Dauer
ALTER TABLE sessions ADD COLUMN time TEXT;              -- HH:MM, Ortszeit
ALTER TABLE sessions ADD COLUMN duration_min INTEGER;   -- geplante Dauer in Minuten

-- Einstellungen pro Person für Tagesplaner und Erinnerungen
CREATE TABLE user_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tz TEXT NOT NULL DEFAULT 'Europe/Berlin',
  day_start TEXT NOT NULL DEFAULT '07:00',       -- frühester Trainingsbeginn
  day_end TEXT NOT NULL DEFAULT '21:30',         -- spätestes Trainingsende
  prefer TEXT NOT NULL DEFAULT 'any',            -- morning | noon | evening | any
  remind_before_min INTEGER NOT NULL DEFAULT 60, -- Erinnerung vor Einheiten mit Uhrzeit, 0 = aus
  remind_morning INTEGER NOT NULL DEFAULT 1      -- morgens Überblick über den Trainingstag
);

-- Welche Erinnerungen schon verschickt wurden, damit keine doppelt kommt
CREATE TABLE reminder_log (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref TEXT NOT NULL,                              -- z. B. s:12:2026-12-17 18:00 oder day:2026-12-17
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, ref)
);

-- Persönliche Rekorde: der aktuelle Bestwert pro Art
CREATE TABLE personal_records (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,                  -- z. B. run_longest, est_10k, kg:Bankdrücken
  label TEXT NOT NULL,
  value REAL NOT NULL,
  previous REAL,                      -- Wert davor, falls es einen gab
  date TEXT NOT NULL,                 -- YYYY-MM-DD, an dem der Rekord aufgestellt wurde
  activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL,
  fresh INTEGER NOT NULL DEFAULT 0,   -- 1 = frisch erkannt und gefeiert (nicht aus alten Daten nachgetragen)
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX personal_records_fresh ON personal_records (fresh, date);

-- Challenges mit Freunden: selbst angelegt, mit Zeitraum und Messgröße
CREATE TABLE friend_challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('steps', 'sessions', 'km', 'hm', 'minutes')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  finished_notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE friend_challenge_members (
  challenge_id INTEGER NOT NULL REFERENCES friend_challenges(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'joined')),
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX friend_challenge_members_user ON friend_challenge_members (user_id);

-- Körperwerte: Gewicht, Körperfett und Umfänge
CREATE TABLE body_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  weight_kg REAL,
  body_fat_pct REAL,
  waist_cm REAL,
  chest_cm REAL,
  hip_cm REAL,
  arm_cm REAL,
  thigh_cm REAL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, date)
);


-- Ziele mit Fortschrittsbalken, z. B. 50 km im Monat
CREATE TABLE goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric TEXT NOT NULL CHECK (metric IN ('steps', 'sessions', 'km', 'hm', 'minutes')),
  period TEXT NOT NULL CHECK (period IN ('week', 'month', 'year')),
  target REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX goals_user ON goals (user_id);

-- Trainingsnotizen und Fotos zu Einheiten
ALTER TABLE sessions ADD COLUMN note TEXT;
CREATE TABLE session_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  data TEXT NOT NULL,                 -- verkleinertes JPEG als data:-URL (max. ca. 300 KB)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX session_photos_session ON session_photos (session_id);

-- Verletzungs-Tagebuch: solange ein Eintrag offen ist, werden die betroffenen Übungen ausgeblendet
CREATE TABLE injuries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area TEXT NOT NULL,                 -- z. B. Knie, Schulter
  note TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT,                      -- NULL = noch nicht verheilt
  exercises TEXT NOT NULL DEFAULT '[]', -- JSON-Liste der Übungen, die pausieren
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX injuries_user ON injuries (user_id, end_date);

-- Apple-Health-Import: Aktivitäten dürfen auch aus Apple Health kommen
-- (activities.source hat einen CHECK, deshalb laufen Importe als 'upload' mit external_id "ah:...")

-- Gruppen-Challenges: alle zusammen auf ein gemeinsames Ziel statt gegeneinander
ALTER TABLE friend_challenges ADD COLUMN mode TEXT NOT NULL DEFAULT 'versus';  -- versus | team
ALTER TABLE friend_challenges ADD COLUMN target REAL;                          -- gemeinsames Ziel bei team
