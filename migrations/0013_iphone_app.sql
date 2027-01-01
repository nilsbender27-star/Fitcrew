-- iPhone-App: Geräte für Apple-Push. Ein Gerät gehört immer der Person, die sich zuletzt darauf angemeldet hat.
CREATE TABLE apns_devices (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX apns_devices_user ON apns_devices (user_id);

-- Blockieren: gilt in beide Richtungen (keine Anfragen, Einladungen, Kommentare)
CREATE TABLE blocks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX blocks_blocked ON blocks (blocked_id);

-- Gemeldete Inhalte. content hält den Wortlaut zum Zeitpunkt der Meldung fest.
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('comment', 'activity', 'user')),
  ref_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  UNIQUE (reporter_id, kind, ref_id)
);
