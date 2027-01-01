import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "fitcrew",
    compatibilityDate: "2026-12-01",
    entrypoint: "worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/datenschutz", "/support"],
    },
    // Garmin-Sync, Rekorde und Challenges jede Stunde zur Minute 7, Trainings-Erinnerungen alle 15 Minuten
    triggers: [triggers.scheduled({ schedule: "7 * * * *" }), triggers.scheduled({ schedule: "*/15 * * * *" })],
    env: {
      // Team-Domain von Cloudflare Access, z. B. "deinteam.cloudflareaccess.com"
      ACCESS_TEAM_DOMAIN: bindings.text(mode === "development" ? "" : "fitcrew-nils.cloudflareaccess.com"),
      // "Application Audience (AUD) Tag" der Access-App
      ACCESS_AUD: bindings.text(mode === "development" ? "" : "2c42e9919de05aa22734d71d5b8f245ac1e2795f09e723286af25520b18e01d3"),
      // Adresse der App, für Mitteilungen aus dem Cron (Erinnerungen, Rekorde)
      APP_ORIGIN: bindings.text(mode === "development" ? "http://localhost:5173" : "https://fitcrew.nilsbender27.workers.dev"),
      GARMIN_API_BASE: bindings.text(process.env.GARMIN_MOCK ?? "https://personal.connectapi.garmin.com"),
      // 32 Byte als Base64 (openssl rand -base64 32), verschlüsselt die Garmin-Schlüssel
      ENCRYPTION_KEY: bindings.secret(),
      // Schlüsselpaar für Push-Mitteilungen, erzeugen mit "npm run push:keys"
      VAPID_PUBLIC_KEY: bindings.secret(),
      VAPID_PRIVATE_KEY: bindings.secret(),
      // Strava-API-App von strava.com/settings/api (optional). Ohne beide Werte bleibt Strava aus.
      STRAVA_CLIENT_ID: bindings.secret(),
      STRAVA_CLIENT_SECRET: bindings.secret(),
      // Apple-Push für die iPhone-App (optional), siehe ios-app/ANLEITUNG.md. Ohne alle drei bleibt Apple-Push aus.
      APNS_KEY: bindings.secret(),
      APNS_KEY_ID: bindings.secret(),
      APPLE_TEAM_ID: bindings.secret(),
      // E-Mail der Person, die gemeldete Inhalte prüft (optional)
      ADMIN_EMAIL: bindings.secret(),
      // „Mit Apple anmelden“, Testzugang für Apples Prüfer und Kontakt für /datenschutz (alle optional), siehe ios-app/APPSTORE.md
      APPLE_SERVICES_ID: bindings.secret(),
      APPLE_SIGNIN_KEY: bindings.secret(),
      APPLE_SIGNIN_KEY_ID: bindings.secret(),
      REVIEW_PASSWORD: bindings.secret(),
      LEGAL_CONTACT: bindings.secret(),
      // Nur bei "npm run dev": Login ohne Cloudflare Access als diese Person
      // (andere Personen per Header X-Dev-User). In Produktion immer leer.
      DEV_USER_EMAIL: bindings.text(mode === "development" ? "dev@example.com" : ""),
      DB: bindings.d1({
        name: "fitcrew",
        // Nach "cf d1 create" hier die echte ID eintragen
        id: "1e0eade6-9d7d-4863-b46b-827cc5eb4298",
      }),
    },
  },
}));
