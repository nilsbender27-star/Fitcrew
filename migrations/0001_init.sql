-- Nutzer: eine Zeile pro Person, die sich über Cloudflare Access anmeldet
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  garmin_key_enc TEXT,          -- persönlicher Garmin-API-Schlüssel, AES-GCM-verschlüsselt
  garmin_token_enc TEXT,        -- Zugriffstoken (max. 24 h gültig), verschlüsselt
  garmin_token_exp INTEGER,     -- Ablauf in Sekunden seit 1970
  garmin_last_sync TEXT,
  garmin_last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Freundschaften: Anfrage von requester an addressee
CREATE TABLE friendships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (requester_id, addressee_id)
);

-- Freigaben: was viewer von owner sehen darf (fehlende Zeile = Standard aus shares_default)
CREATE TABLE shares (
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('activities', 'plan', 'garmin', 'sleep', 'strength')),
  allowed INTEGER NOT NULL,
  PRIMARY KEY (owner_id, viewer_id, category)
);

CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('garmin', 'upload', 'manual')),
  external_id TEXT,
  type TEXT NOT NULL,            -- run, ride, swim, strength, walk, hike, other
  title TEXT NOT NULL,
  device TEXT,
  start_time TEXT NOT NULL,      -- ISO 8601 UTC
  duration_s INTEGER,
  distance_m REAL,
  elevation_gain_m REAL,
  avg_hr INTEGER,
  calories INTEGER,
  route TEXT,                    -- JSON [[lat, lon], ...], vereinfacht
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, source, external_id)
);
CREATE INDEX activities_user_time ON activities (user_id, start_time DESC);

CREATE TABLE reactions (
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('kudos', 'strong', 'respect')),
  PRIMARY KEY (activity_id, user_id, kind)
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX comments_activity ON comments (activity_id);

-- Tageswerte aus Garmin (Schlaf, HRV, Body Battery, ...)
CREATE TABLE daily_metrics (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,            -- YYYY-MM-DD
  steps INTEGER,
  resting_hr INTEGER,
  stress_avg INTEGER,
  body_battery_high INTEGER,
  body_battery_low INTEGER,
  hrv_avg INTEGER,               -- ms, Nachtdurchschnitt
  hrv_baseline_low INTEGER,
  hrv_baseline_high INTEGER,
  sleep_s INTEGER,
  sleep_score INTEGER,
  deep_s INTEGER,
  light_s INTEGER,
  rem_s INTEGER,
  awake_s INTEGER,
  sleep_start TEXT,
  sleep_end TEXT,
  respiration REAL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, date)
);

-- Trainingspläne; ein Plan kann mit Freunden geteilt werden
CREATE TABLE plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  goal TEXT,
  goal_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE plan_members (
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (plan_id, user_id)
);

-- Einheiten im Plan (jeder hat seine eigenen, auch in gemeinsamen Plänen)
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  date TEXT NOT NULL,            -- YYYY-MM-DD
  kind TEXT NOT NULL,            -- run, strength, ride, swim, mobility, rest
  title TEXT NOT NULL,
  detail TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  coach_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX sessions_user_date ON sessions (user_id, date);

-- Kraft-Log: Übungen, optional an eine Einheit gehängt
CREATE TABLE exercises (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  sets INTEGER NOT NULL,
  reps INTEGER NOT NULL,
  weight_kg REAL NOT NULL DEFAULT 0,
  done_sets INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX exercises_user_date ON exercises (user_id, date);
