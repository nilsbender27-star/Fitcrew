export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  GARMIN_API_BASE: string;
  ENCRYPTION_KEY: string;
  DEV_USER_EMAIL?: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  /** Adresse der App, z. B. https://fitcrew.example.workers.dev. Für Mitteilungen aus dem Cron. */
  APP_ORIGIN: string;
  /** Strava-API-App (strava.com/settings/api). Ohne beide Werte ist Strava aus. */
  STRAVA_CLIENT_ID?: string;
  STRAVA_CLIENT_SECRET?: string;
  /** Apple-Push für die iPhone-App: Inhalt der .p8-Datei, Key ID und Team ID. Ohne alle drei ist Apple-Push aus. */
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APPLE_TEAM_ID?: string;
  /** Wer gemeldete Inhalte sieht und entfernen darf. */
  ADMIN_EMAIL?: string;
  /** „Mit Apple anmelden“: Services ID und eigener Schlüssel. Ohne diese Werte (und APPLE_TEAM_ID) ist der Login aus. */
  APPLE_SERVICES_ID?: string;
  APPLE_SIGNIN_KEY?: string;
  APPLE_SIGNIN_KEY_ID?: string;
  /** Testzugang für Apples Prüfer, mindestens 16 Zeichen. Leer = aus. */
  REVIEW_PASSWORD?: string;
  /** Name, Anschrift und E-Mail für /datenschutz und /support. */
  LEGAL_CONTACT?: string;
};

export type User = {
  id: number;
  email: string;
  name: string;
  invite_code: string;
  garmin_key_enc: string | null;
  garmin_token_enc: string | null;
  garmin_token_exp: number | null;
  garmin_last_sync: string | null;
  garmin_last_error: string | null;
  strava_athlete_id: number | null;
  strava_refresh_enc: string | null;
  strava_access_enc: string | null;
  strava_access_exp: number | null;
  strava_state: string | null;
  strava_last_sync: string | null;
  strava_last_error: string | null;
  health_hook_hash: string | null;
  health_hook_last: string | null;
  apple_sub: string | null;
  apple_refresh_enc: string | null;
  consent_at: string | null;
};

export type AppEnv = { Bindings: Env; Variables: { user: User; via: "access" | "session" } };
