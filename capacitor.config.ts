import type { CapacitorConfig } from "@capacitor/cli";

// Die iPhone-App ist eine native Hülle um die laufende Web-App auf Cloudflare.
// Sie lädt die Seite direkt vom Worker: Jedes "npm run deploy" landet sofort in der App,
// ohne neuen TestFlight-Build. Ein neuer Build ist nur nötig, wenn sich hier oder in ios/ etwas ändert.
//
// Wenn sich die Adresse ändert: FITCREW_URL setzen (oder hier ändern) und app-shell/offline.html anpassen.
const SERVER_URL = process.env.FITCREW_URL ?? "https://fitcrew.nilsbender27.workers.dev";

const config: CapacitorConfig = {
  // Muss mit der App-ID im Apple-Developer-Konto übereinstimmen und weltweit eindeutig sein.
  appId: "de.nilsbender.fitcrew",
  appName: "FitCrew",
  // Nur Ersatzseiten (offline), die eigentliche Oberfläche kommt von SERVER_URL.
  webDir: "app-shell",
  backgroundColor: "#0F1115",
  server: {
    url: SERVER_URL,
    // Login über Cloudflare Access muss in der App bleiben, sonst landet er in Safari
    // und das Login-Cookie fehlt der App.
    allowNavigation: [new URL(SERVER_URL).host, "*.cloudflareaccess.com"],
    errorPath: "offline.html",
  },
  ios: {
    contentInset: "never",
    appendUserAgent: "FitCrewApp",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 600,
      launchAutoHide: true,
      backgroundColor: "#0F1115",
      showSpinner: false,
    },
    StatusBar: {
      style: "DARK",
      overlaysWebView: true,
    },
  },
};

export default config;
