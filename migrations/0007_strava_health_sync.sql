-- Strava per OAuth: Tokens AES-GCM-verschlüsselt wie bei Garmin
ALTER TABLE users ADD COLUMN strava_athlete_id INTEGER;
ALTER TABLE users ADD COLUMN strava_refresh_enc TEXT;
ALTER TABLE users ADD COLUMN strava_access_enc TEXT;
ALTER TABLE users ADD COLUMN strava_access_exp INTEGER;   -- Sekunden seit 1970
ALTER TABLE users ADD COLUMN strava_state TEXT;           -- Schutz beim Verbinden (OAuth state)
ALTER TABLE users ADD COLUMN strava_last_sync TEXT;
ALTER TABLE users ADD COLUMN strava_last_error TEXT;

-- Apple Health über einen iOS-Kurzbefehl: geheimer Link pro Person, gespeichert wird nur der SHA-256-Hash
ALTER TABLE users ADD COLUMN health_hook_hash TEXT;
ALTER TABLE users ADD COLUMN health_hook_last TEXT;      -- wann der Kurzbefehl zuletzt Daten geschickt hat
CREATE UNIQUE INDEX users_health_hook ON users (health_hook_hash) WHERE health_hook_hash IS NOT NULL;

-- Nach Stravas API-Regeln dürfen Strava-Daten nur der Person selbst gezeigt werden.
-- owner_only = 1: nie im Feed, in Ranglisten, Challenges oder Profilen von Freunden.
ALTER TABLE activities ADD COLUMN owner_only INTEGER NOT NULL DEFAULT 0;
