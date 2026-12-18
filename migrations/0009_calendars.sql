-- Eigene und gemeinsame Kalender. Freunde sehen Termine nicht mehr automatisch:
-- Termine ohne Kalender (calendar_id NULL) sieht nur, wer sie angelegt hat, und wer dazu eingeladen ist.
-- Termine in einem gemeinsamen Kalender sehen alle Mitglieder. Mitglied wird man nur per Einladung.
CREATE TABLE calendars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE calendar_members (
  calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited',   -- invited | member
  invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (calendar_id, user_id)
);
CREATE INDEX calendar_members_user ON calendar_members (user_id, status);

ALTER TABLE meetups ADD COLUMN calendar_id INTEGER REFERENCES calendars(id) ON DELETE SET NULL;
CREATE INDEX meetups_calendar_date ON meetups (calendar_id, date);
