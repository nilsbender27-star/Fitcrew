# FitCrew als iPhone-App über TestFlight

Die iPhone-App ist eine Hülle um die Live-Version von FitCrew, ergänzt um Apple Health und Apple-Mitteilungen. Alles, was live geht, ist sofort auch in der App. Einen neuen Build braucht es nur, wenn sich etwas in `ios-app/` ändert, und spätestens alle 90 Tage, weil TestFlight-Builds dann ablaufen.

Kosten: 99 US-Dollar im Jahr für das Apple Developer Program. Ein eigener Mac ist nicht nötig, GitHub baut die App.

**Sicherheit:** Die Schlüssel (`.p8`-Dateien) gehören nur in die Secrets bei GitHub und Cloudflare. Nie in den Chat schreiben und nie ins Repo legen, das Repo ist öffentlich.

## Einmal einrichten

Schritt 4 geht am Computer deutlich leichter als am iPhone, der Rest klappt auch in Safari.

### 1. Beim Apple Developer Program anmelden

Auf [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll/) als Einzelperson. Apple prüft die Anmeldung, das kann ein paar Tage dauern.

### 2. App-ID anlegen

[Certificates, Identifiers & Profiles → Identifiers](https://developer.apple.com/account/resources/identifiers/list) → **+** → *App IDs* → *App*:

- Description: `FitCrew`
- Bundle ID (Explicit): `de.nilsbender.fitcrew`
- Haken bei **HealthKit** und **Push Notifications**

### 3. App in App Store Connect anlegen

[App Store Connect → Apps](https://appstoreconnect.apple.com/apps) → **+** → *Neue App*: iOS, Sprache Deutsch, Bundle-ID von oben, SKU `fitcrew`. Der Name muss im ganzen App Store einmalig sein, auch wenn die App dort nie erscheint. Ist „FitCrew“ vergeben, einen Zusatz nehmen. Auf dem iPhone heißt sie trotzdem FitCrew.

### 4. Schlüssel für GitHub

1. [App Store Connect → Benutzer und Zugriff → Integrationen](https://appstoreconnect.apple.com/access/integrations/api) → *Team-Schlüssel* → neuer Schlüssel mit der Rolle **Admin**. Admin ist nötig, weil Xcode damit das Zertifikat anlegt. Die `.p8`-Datei lässt sich nur einmal laden.
2. Im Repo unter [Settings → Secrets and variables → Actions](https://github.com/nilsbender27-star/fitcrew/settings/secrets/actions) vier Secrets anlegen:

   | Secret | Wert |
   | --- | --- |
   | `APPLE_TEAM_ID` | 10 Zeichen, steht auf [developer.apple.com/account](https://developer.apple.com/account) unter *Membership details* |
   | `ASC_KEY_ID` | *Schlüssel-ID* aus der Liste |
   | `ASC_ISSUER_ID` | *Issuer ID*, steht über der Liste |
   | `ASC_KEY_P8` | ganzer Inhalt der `.p8`-Datei, mit den Zeilen `BEGIN` und `END` (mit einem Texteditor öffnen) |

### 5. Bauen und hochladen

[Actions → iPhone-App](https://github.com/nilsbender27-star/fitcrew/actions/workflows/ios.yml) → **Run workflow**, Haken bei „Zu TestFlight hochladen“. Danach verarbeitet Apple den Build noch, dann steht er in App Store Connect unter *TestFlight*.

### 6. Dich und deine Freunde einladen

Als **interne Tester**, dann prüft Apple nichts vorab:

1. [Benutzer und Zugriff](https://appstoreconnect.apple.com/access/users) → **+**: jede Person mit der E-Mail ihrer Apple-ID einladen. Rolle *Marketing* reicht, Zugriff nur auf diese App. Sie bekommt eine Mail und nimmt an.
2. In der App unter *TestFlight → Interne Tests* eine Gruppe anlegen und alle hinzufügen.
3. Jede Person lädt die App **TestFlight** aus dem App Store und installiert FitCrew darüber.

Zum Anmelden in FitCrew muss die E-Mail wie bisher in Cloudflare Access freigegeben sein.

Ein öffentlicher Einladungslink geht auch, zählt aber als externer Test: Apple prüft die App dann vorher und braucht dafür einen Testzugang, den es mit Cloudflare Access noch nicht gibt.

### 7. Mitteilungen einschalten (optional)

1. [Keys](https://developer.apple.com/account/resources/authkeys/list) → **+** → *Apple Push Notifications service (APNs)*, Umgebung *Production* (oder beide). Das ist ein anderer Schlüssel als in Schritt 4.
2. Im Cloudflare-Dashboard beim Worker `fitcrew` unter *Settings → Variables and Secrets* als **Secret** anlegen: `APNS_KEY` (Inhalt der `.p8`), `APNS_KEY_ID` und `APPLE_TEAM_ID`.
3. In der App: Profil → Mitteilungen.

## Meldungen prüfen

Mit dem Cloudflare-Secret `ADMIN_EMAIL` (deine Login-E-Mail) siehst du gemeldete Inhalte unter Profil → Konto und kannst sie löschen.

## Was für den öffentlichen App Store noch fehlt

Drin sind Apple Health, Apple-Push, Konto löschen, Melden und Blockieren. Offen sind:

- ein Login, der für alle geht (bisher lässt Cloudflare Access nur freigegebene E-Mails rein, im Gratis-Plan höchstens 50), und damit auch der Testzugang für Apples Prüfer
- Datenschutzerklärung und Support-Kontakt auf einer öffentlich erreichbaren Seite
- ein Filter für anstößige Texte, sobald Fremde mitmachen
- Garmin: Die Personal API ist für die eigenen Daten gedacht, nicht für eine öffentliche App. Strava muss die App für weitere Nutzer freigeben.
- Screenshots, Beschreibung und Angaben zum Datenschutz in App Store Connect

## Technik

| Datei | Wofür |
| --- | --- |
| `capacitor.config.json` | App-ID und Adresse der Web-App |
| `ios/App/App/FitCrewNativePlugin.swift` | Brücke zur Web-App (Health, Push), Gegenstück ist `src/native.ts` |
| `ios/App/App/HealthReader.swift` | liest Apple Health |
| `www/index.html` | Seite, wenn kein Internet da ist |
| `.github/workflows/ios.yml` | baut und lädt hoch |

Ohne bezahltes Konto geht es mit Einschränkungen über AltStore: [ALTSTORE.md](ALTSTORE.md).
