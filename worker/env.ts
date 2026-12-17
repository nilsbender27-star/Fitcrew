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
};

export type AppEnv = { Bindings: Env; Variables: { user: User } };
