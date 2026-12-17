import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "fitcrew",
    compatibilityDate: "2026-12-01",
    entrypoint: "worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    // Garmin-Sync jede Stunde zur Minute 7
    triggers: [triggers.scheduled({ schedule: "7 * * * *" })],
    env: {
      // Team-Domain von Cloudflare Access, z. B. "deinteam.cloudflareaccess.com"
      ACCESS_TEAM_DOMAIN: bindings.text(mode === "development" ? "" : "fitcrew-nils.cloudflareaccess.com"),
      // "Application Audience (AUD) Tag" der Access-App
      ACCESS_AUD: bindings.text(mode === "development" ? "" : "2c42e9919de05aa22734d71d5b8f245ac1e2795f09e723286af25520b18e01d3"),
      GARMIN_API_BASE: bindings.text(process.env.GARMIN_MOCK ?? "https://personal.connectapi.garmin.com"),
      // 32 Byte als Base64 (openssl rand -base64 32), verschlüsselt die Garmin-Schlüssel
      ENCRYPTION_KEY: bindings.secret(),
      // Schlüsselpaar für Push-Mitteilungen, erzeugen mit "npm run push:keys"
      VAPID_PUBLIC_KEY: bindings.secret(),
      VAPID_PRIVATE_KEY: bindings.secret(),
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
