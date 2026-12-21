-- Check-in: welches Training man heute startet
ALTER TABLE daily_checkins ADD COLUMN session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL; -- gewählte Einheit von heute
ALTER TABLE daily_checkins ADD COLUMN rest_day INTEGER NOT NULL DEFAULT 0;                           -- 1 = heute bewusst Ruhetag
