# FitCrew als iPhone-App

Die iPhone-App ist eine native Hülle (Capacitor) um die Web-App auf Cloudflare. Sie hat ein eigenes Icon, startet ohne Safari-Leiste, bleibt angemeldet und wird über TestFlight installiert. Die Oberfläche lädt sie direkt von `https://fitcrew.nilsbender27.workers.dev`.

Das heißt: **Jedes `npm run deploy` ist sofort in der App.** Einen neuen App-Build brauchst du nur, wenn sich etwas in `ios/`, `app-shell/` oder `capacitor.config.ts` ändert, oder alle 90 Tage, weil TestFlight-Builds dann ablaufen.

| Datei | Wofür |
| --- | --- |
| `capacitor.config.ts` | App-ID, Adresse der Web-App, Splash und Statusleiste |
| `ios/` | Xcode-Projekt (Swift Package Manager, kein CocoaPods) |
| `app-shell/offline.html` | Seite, die die App ohne Internet zeigt |
| `.github/workflows/ios-testflight.yml` | Baut die App auf einem Mac von GitHub und lädt sie zu TestFlight hoch |

## Was du brauchst

1. **Apple Developer Program**, 99 € im Jahr, auf [developer.apple.com/programs](https://developer.apple.com/programs/). Ohne geht TestFlight nicht.
2. **Einen Mac mit Xcode 27 oder neuer** *oder* **GitHub Actions**. Das Repo ist öffentlich, damit sind die Mac-Rechner von GitHub kostenlos. Du brauchst also keinen eigenen Mac.
3. Für Alma: nur ihr iPhone und die App **TestFlight** aus dem App Store.

## Einmal einrichten

### 1. App in App Store Connect anlegen

- Auf [developer.apple.com/account](https://developer.apple.com/account) unter *Certificates, Identifiers & Profiles → Identifiers* eine App-ID mit der Bundle-ID `de.nilsbender.fitcrew` anlegen. Falls die Bundle-ID schon vergeben ist, eine andere wählen und in `capacitor.config.ts` (`appId`) und im Xcode-Projekt (`PRODUCT_BUNDLE_IDENTIFIER`) ändern.
- In [App Store Connect](https://appstoreconnect.apple.com) unter *Apps → +* eine neue App mit dieser Bundle-ID anlegen. Name z. B. „FitCrew Crew" (der Name muss im App Store eindeutig sein, auch wenn die App nie dort erscheint).

### 2a. Bauen mit GitHub Actions (ohne Mac)

1. In App Store Connect unter *Benutzer und Zugriff → Integrationen → App Store Connect API* einen Schlüssel mit der Rolle **Admin** erzeugen. Admin ist nötig, weil Xcode das Verteilungszertifikat selbst anlegt. Die `.p8`-Datei kannst du nur einmal laden, gut aufheben.
2. Im GitHub-Repo unter *Settings → Secrets and variables → Actions* vier Secrets anlegen:

   | Secret | Wert |
   | --- | --- |
   | `APPLE_TEAM_ID` | 10-stellige Team-ID (developer.apple.com → Membership) |
   | `ASC_KEY_ID` | Key ID des API-Schlüssels |
   | `ASC_ISSUER_ID` | Issuer ID (steht über der Schlüsselliste) |
   | `ASC_KEY_P8_BASE64` | Inhalt der .p8-Datei als Base64: `base64 -i AuthKey_XXXX.p8` |

3. *Actions → iOS → TestFlight → Run workflow*. Nach etwa 10 bis 15 Minuten ist der Build hochgeladen, Apple braucht danach noch ein paar Minuten zum Verarbeiten.

### 2b. Bauen mit Xcode (mit Mac)

```bash
npm ci
npm run ios:sync     # kopiert capacitor.config.ts ins Xcode-Projekt
npm run ios:open     # öffnet Xcode
```

In Xcode beim Target *App → Signing & Capabilities* dein Team wählen. iPhone per Kabel anschließen und auf ▶ drücken, dann läuft die App direkt auf deinem Handy. Für TestFlight: *Product → Archive → Distribute App → TestFlight & App Store*.

### 3. Alma einladen

- In App Store Connect unter *Benutzer und Zugriff* Alma mit ihrer Apple-ID-E-Mail einladen (Rolle z. B. *Marketing*, reicht für TestFlight).
- Bei der App unter *TestFlight → Interne Tests* eine Gruppe anlegen, euch beide hinzufügen und den Build auswählen.
- Alma bekommt eine Mail, öffnet sie auf dem iPhone und installiert über TestFlight. Interne Tests brauchen keine Prüfung durch Apple.

## Login (Cloudflare Access)

Access bleibt wie es ist. Die App öffnet die Login-Seite von Access in sich selbst (nicht in Safari), damit das Login-Cookie in der App landet. Der Einmal-Code per E-Mail funktioniert dort ganz normal.

Zwei Einstellungen im Cloudflare-Dashboard machen es angenehmer:

- **Session Duration** der Access-App (Zero Trust → Access → Applications → FitCrew) auf **1 Monat** stellen. Sonst fragt die App jeden Tag nach einem Code.
- Als Login-Methode bei **One-time PIN** bleiben. Google-Login über Access würde in der App nicht klappen, weil Google Logins in eingebetteten Browsern blockiert.

Läuft die Sitzung ab, lädt die App die Seite neu und zeigt wieder die Login-Seite (`src/api.ts`). Dafür muss die Web-App einmal neu deployt werden.

## Ohne bezahltes Konto

Mit einer normalen Apple-ID kannst du die App über Xcode auf dein eigenes iPhone spielen. Sie läuft dann aber nur 7 Tage und lässt sich nicht an Alma weitergeben. Für euch beide führt kein Weg am Developer Program vorbei.

## Was als Nächstes ginge

- **Push-Benachrichtigungen** bei Kudos, Kommentaren oder Duell-Ergebnissen (Apple Push über den Worker).
- **Apple Health** als zweite Datenquelle neben Garmin, z. B. für Alma, falls sie keine Garmin-Uhr hat.

Beides braucht nativen Code und einen neuen Build, die Grundlage dafür ist mit `ios/` jetzt da.
