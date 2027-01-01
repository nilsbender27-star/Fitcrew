-- Login für alle: „Mit Apple anmelden“ und eigene Sitzungen, zusätzlich zu Cloudflare Access
ALTER TABLE users ADD COLUMN apple_sub TEXT;            -- Apples feste Kennung der Person
ALTER TABLE users ADD COLUMN apple_refresh_enc TEXT;    -- verschlüsselt, nur um den Zugriff beim Löschen zu widerrufen
ALTER TABLE users ADD COLUMN consent_at TEXT;           -- Einwilligung in die Verarbeitung der Gesundheitsdaten
CREATE UNIQUE INDEX users_apple ON users (apple_sub) WHERE apple_sub IS NOT NULL;

-- Gespeichert ist nur der SHA-256-Hash des Sitzungs-Cookies
CREATE TABLE auth_sessions (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL            -- Sekunden seit 1970
);
CREATE INDEX auth_sessions_user ON auth_sessions (user_id);

-- Begonnene Apple-Anmeldungen, 10 Minuten gültig
CREATE TABLE auth_pending (
  hash TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  link_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- gesetzt: Apple mit diesem Konto verknüpfen
  consent INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

-- Fehlversuche beim Testzugang für Apples Prüfer
CREATE TABLE auth_failures (at INTEGER NOT NULL);
