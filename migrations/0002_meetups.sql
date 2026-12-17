-- Gemeinsamer Kalender: Trainingstermine, die Freunde sehen und denen sie beitreten können
CREATE TABLE meetups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,            -- YYYY-MM-DD
  time TEXT,                     -- HH:MM, Ortszeit
  kind TEXT NOT NULL,            -- run, strength, ride, swim, mobility, walk, hike, other
  title TEXT NOT NULL,
  place TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX meetups_date ON meetups (date);

CREATE TABLE meetup_participants (
  meetup_id INTEGER NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (meetup_id, user_id)
);
