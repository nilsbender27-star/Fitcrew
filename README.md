# FitCrew

Eine kleine Fitness-App für dich und ein paar Freunde. Garmin ist die Hauptquelle für die Daten. Alles läuft auf Cloudflare, und für eine Handvoll Leute reicht der kostenlose Plan.

**Was drin ist**

- **Heute:** Startseite mit Erholungs-Hinweis, Training des Tages, Schritten, Serie, nächstem Termin, Zielen, Wochenvorschau und neuen Rekorden der Crew
- **Täglicher Check-in:** morgens fünf Fragen per Tippen (Energie, Schlafgefühl, Muskelkater mit Körperstelle, Stimmung, Stress, dazu „krank“, freiwillig Alkohol und Koffein vom Vortag, optional Gewicht und Notiz). Daraus und aus den Garmin-Werten entsteht die Ausgangslage für den Tag: gemeinsamer Score (Gefühl zählt 35 %), Hinweis hart, locker oder Pause, Trainingsbelastung der letzten 7 Tage im Vergleich zu sonst, was heute und morgen ansteht und was gestern offen blieb. Fließt auch in Tagesplaner, Plan und Morgen-Mitteilung ein. Unter „Verlauf“ stehen alle Check-ins mit Wochenschnitt und Mustern, z. B. „Nach weniger als 6,5 h Schlaf liegt deine Energie im Schnitt bei 2,0 statt 3,8“ (Schlaf, Alkohol, spätes Koffein, Stress, Training am Vortag, Wochentag; ab 14 Check-ins)
- **Tagesplaner und Zeit-Optimierer (Kalender → Mein Tag):** Zeitachse mit Terminen und Einheiten, freie Fenster, Vorschläge für Einheiten ohne Uhrzeit (Lieblingszeit, Puffer um Termine, harte Einheiten nicht spät vor dem Schlafen, Schlafrhythmus aus Garmin), Wochen-Tipp und Laufwetter (Open-Meteo)
- **Erholungs-Hinweis:** Schlaf, Ruhepuls (neu, im Vergleich zum eigenen Schnitt), HRV, Body Battery und Stress ergeben „harter Tag“, „lieber locker“ oder „Pause“
- **Rekorde:** werden automatisch erkannt (längster Lauf, geschätzte Bestzeiten, Höhenmeter, schwerstes Gewicht pro Übung) und mit einer Mitteilung gefeiert
- **Challenges mit Freunden:** gegeneinander oder mit gemeinsamem Ziel, nach Schritten, Einheiten, Kilometern, Höhenmetern oder Trainingszeit. Dazu Wochen-Serien, Wochen-Rangliste und Meilenstein-Abzeichen
- **Statistik (Training → Statistik, auch von „Heute“):** Überblick mit den letzten 30 Tagen im Vergleich zum Vormonat, Volumen pro Woche und allen Übungen mit Bestwerten und Fortschritt in Prozent. Dazu Diagramm pro Übung (Gewicht, geschätztes 1RM, Volumen), 1RM-Rechner, Körperwerte mit Verlauf, Übungsbibliothek, Aufwärm- und Dehnroutinen mit Timer, Verletzungs-Tagebuch (pausiert betroffene Übungen)
- **Kraft-Log:** einmal eingetragene Übungen merkt sich die App und bietet sie mit den Werten vom letzten Mal zum Antippen an (gleiche Übung in anderer Schreibweise wird zusammengeführt), Pausen-Timer nach jedem Satz, Eintragen per Sprache, geschafftes Training im Feed teilen
- **Plan:** Plan-Generator aus Ziel und Trainingstagen, Uhrzeit und Dauer pro Einheit, Notizen und Fotos, Freunde zum gemeinsamen Training einladen
- **Mitteilungen:** Erinnerung vor Einheiten, morgens Tagesüberblick, sonntags um 19 Uhr Wochenbericht mit Vorschau, Einladungen, Rekorde, Challenge-Ergebnisse
- **Profil:** Ziele, Darstellung (dunkel, hell, wie Gerät, Akzentfarbe), Strava verbinden, Apple Health per Kurzbefehl oder Export-Datei, CSV-Export
- **Feed:** Aktivitäten der Crew mit Streckenbild, Reaktionen (Kudos, Stark, Respekt), Kommentaren und einem Wochenrückblick
- **Duelle:** Kilometer pro Woche, Höhenmeter pro Monat, Schlaf-Challenge, dazu Serien, Abzeichen und geschätzte Bestzeiten
- **Kalender:** dein eigener Kalender und gemeinsame Kalender. Freunde sehen deine Termine nicht automatisch: Im eigenen Kalender sehen sie nur du und wen du zu einem Termin einlädst. Einen gemeinsamen Kalender legst du an („+ Gemeinsamer Kalender“) und lädst Leute gezielt ein (Freunde oder per Einladungscode). Sie bekommen eine Mitteilung und nehmen oben im Kalender mit „Let’s go“ an. Danach sehen alle Mitglieder alle Termine darin, im Monat und in „Mein Tag“ (dort stehen die Pläne der anderen dabei, blockieren aber nicht deine freie Zeit). Oben wählst du, was angezeigt wird: Alle, Mein Kalender oder ein gemeinsamer. Termine trägst du in „Monat“ oder „Mein Tag“ ein (auch per Tipp auf eine freie Lücke), lädst Leute zu einzelnen Terminen ein, sagst zu oder ab und übernimmst sie in den Handy-Kalender. Trainingseinheiten der anderen erscheinen in einem gemeinsamen Kalender, wenn sie dir ihren Plan zeigen. Termine können sich wiederholen (jede Woche, alle 2 Wochen, jeden Monat, mit oder ohne Ende); ändern, löschen und zusagen geht für einen Termin oder für „diesen und alle folgenden“. „Gemeinsame Zeit finden“ schlägt Zeiten in den nächsten 7 oder 14 Tagen vor, in denen du und die Gewählten frei seid (Termine, geplante Einheiten, Tageszeiten aus den Einstellungen), und lädt mit einem Tipp ein. Was die anderen vorhaben, sieht man dabei nicht.
- **Plan:** feste Trainingspläne unter „Meine Pläne“ (Übungen mit Sätzen, Wiederholungen und Gewicht), die du mit einem Tipp startest oder in die Woche einplanst. Beim Start steht alles vorausgefüllt im Kraft-Log zum Abhaken, neue Gewichte merkt sich der Plan fürs nächste Mal, und sind alle Sätze geschafft, ist die Einheit in der Woche erledigt. Dazu eigene Einheiten pro Woche, Ziele (auch gemeinsam mit Freunden), ein Coach, der nach kurzen Nächten oder niedriger HRV harte Einheiten verschiebt, und ein Kraft-Log mit Sätzen, Wiederholungen und Gewicht
- **Garmin:** Erholungs-Check aus Schlaf, HRV, Body Battery und Stress, außerdem Schlafphasen, 7 Nächte Schlafdauer und Wochenkilometer
- **Freunde:** Einladungscode, Anfragen, und pro Freund legst du fest, was er sieht (Aktivitäten, Plan, Kraft, Garmin-Werte, Schlaf). Garmin-Werte und Schlaf sind am Anfang privat.
- **Profil:** Garmin verbinden, ältere Daten holen (Aktivitäten der letzten 2 Jahre, Schlaf und Werte der letzten 90 Tage), Upload von .fit- und .gpx-Dateien für Freunde ohne Garmin

## Aufbau

| Teil | Technik |
| --- | --- |
| Oberfläche | React, Vite, als App auf den Homescreen legbar (`src/`) |
| Homescreen-App | Icons, Startbildschirme, Service Worker für Offline und Push (`public/`, `src/pwa.ts`) |
| Push-Mitteilungen | Web Push mit VAPID, ohne Bibliothek (`worker/push.ts`) |
| API und Sync | Cloudflare Worker mit Hono (`worker/`) |
| Datenbank | Cloudflare D1 (`migrations/`) |
| Garmin- und Strava-Sync | Cron Trigger, stündlich zur Minute 7 (`worker/garmin.ts`, `worker/strava.ts`), danach Rekorde und Challenges |
| Apple Health per Kurzbefehl | `POST /api/hook/health/<geheimer Link>` (`worker/healthHook.ts`) |
| Erinnerungen | Cron Trigger alle 15 Minuten (`worker/features.ts`) |
| Neue Features | `worker/features.ts`, `shared/features.ts`, `shared/library.ts` |
| Login | Cloudflare Access vor der ganzen App (`worker/auth.ts`) |
| Datensicherung | nachts nach R2, 30 Tage aufgehoben (`worker/backup.ts`, `scripts/restore-backup.mjs`) |
| Terminreihen | `worker/series.ts`, `shared/series.ts`, gemeinsame Zeit in `shared/together.ts` |
| Rechenlogik | Erholung, Coach, Serien, Abzeichen, Duelle (`shared/logic.ts`) |

Dateien (.fit, .gpx) werden im Browser gelesen. Der Worker muss also nichts parsen und bleibt im Free-Plan unter der Grenze von 10 ms CPU pro Aufruf.

## Garmin

Seit Oktober 2026 gibt es die **Garmin Connect Personal API**. Jeder erzeugt in Garmin Connect unter den Kontoeinstellungen einen eigenen Schlüssel. Die Laufzeit wählst du selbst, von 30 Tagen bis zu einem Jahr. Den Schlüssel trägst du in der App unter Profil ein. Er wird mit AES-GCM verschlüsselt in D1 gespeichert, und der Worker tauscht ihn gegen ein Zugriffstoken, das bis zu 24 Stunden gilt.

Bitte beachten:

- Die Endpunkte stammen aus Garmins Python-Client ([garmin/connect-personal-api-python](https://github.com/garmin/connect-personal-api-python)). Die Feldnamen der Antworten sind dort nicht beschrieben. `worker/garmin.ts` liest deshalb mehrere übliche Namen, ist aber **noch nicht mit einem echten Schlüssel getestet**. Kommt ein Wert leer an, steht in `garmin_last_error` oder in den Worker-Logs, was fehlt.
- Garmin beschreibt die Personal API als Zugang zu den eigenen Daten, nicht für Apps mit vielen Nutzern. Hier holt jeder seine eigenen Daten mit seinem eigenen Schlüssel und gibt sie selbst für Freunde frei. Ob das für Garmin in Ordnung ist, entscheidest du selbst.
- Workouts auf die Uhr schicken geht mit der Personal API nicht.

## Strava

Jeder verbindet sein Strava-Konto unter Profil → Datenquellen. Aktivitäten kommen stündlich, dazu auf Knopfdruck die letzten 2 Jahre (`worker/strava.ts`).

Nach Stravas API-Vereinbarung (Stand Juni 2026) darf eine fremde App die Strava-Daten einer Person **nur ihr selbst zeigen**. Strava-Aktivitäten werden deshalb mit `owner_only = 1` gespeichert und erscheinen nie bei Freunden: nicht im Feed, nicht in Ranglisten, Challenges, Rekorden der Crew oder im Freundesprofil. Gibt es dieselbe Einheit auch von Garmin, aus einem Upload oder aus Apple Health (Start höchstens 3 Minuten auseinander), wird die Strava-Kopie verworfen und die andere Quelle gilt.

Einrichten:

1. Auf [strava.com/settings/api](https://www.strava.com/settings/api) eine API-App anlegen. Website: die Adresse der App. **Authorization Callback Domain:** nur der Hostname, z. B. `fitcrew.nilsbender27.workers.dev`.
2. Client ID und Client Secret als Secrets setzen: `npx cf workers secrets update STRAVA_CLIENT_ID --worker fitcrew --text "<ID>"` und genauso `STRAVA_CLIENT_SECRET`.
3. Neue API-Apps laufen bei Strava im „Single Player Mode“: Verbinden kann sich nur das Konto, das die API-App angelegt hat. Damit Freunde ihr Strava verbinden können, muss die API-App über Stravas Formular für das Developer Program geprüft werden. Die erlaubte Zahl steht in den API-Einstellungen bei Strava.

Beim Trennen widerruft FitCrew den Zugriff bei Strava und löscht die Strava-Aktivitäten.

## Apple Health

Eine Web-App darf HealthKit nicht lesen, das geht nur mit einer nativen iPhone-App. Es gibt zwei Wege ohne App Store:

- **Kurzbefehl (automatisch, täglich):** Unter Profil → „Apple Health automatisch“ einen geheimen Link erzeugen. Ein iOS-Kurzbefehl liest Schritte, Ruhepuls, Gewicht, Körperfett und auf Wunsch Schlaf aus Health und schickt sie per „Inhalte von URL abrufen“ als JSON an diesen Link (`worker/healthHook.ts`). Die Anleitung steht in der App. Grenzen: Trainings der Apple Watch kommen so nicht mit (dafür Strava oder den Export), und bei gesperrtem iPhone gibt iOS keine Health-Daten heraus, eine Automation zur festen Uhrzeit kann dann leer ausgehen.
- **Export-Datei (einmalig oder ab und zu):** alle Daten inklusive Trainings, siehe Profil → „Apple Health: Export einlesen“.

Ist Garmin verbunden, füllen beide Wege nur Lücken.

Der Kurzbefehl kann sich nicht bei Cloudflare Access anmelden. Für `/api/hook` braucht es deshalb eine zweite Access-App mit der Regel **Bypass**: Zero Trust → Access → Applications → *Self-hosted*, Domain wie die App, Pfad `api/hook`, Regel *Bypass* für *Everyone*. Der Worker prüft dort selbst den geheimen Link (gespeichert ist nur sein SHA-256-Hash). Ein neuer Link macht den alten sofort ungültig.

## Lokal starten

```bash
npm install
cp .dev.vars.example .dev.vars        # ENCRYPTION_KEY eintragen: openssl rand -base64 32
npm run db:migrate:local
npm run dev
```

Lokal bist du ohne Login automatisch `dev@example.com`. Andere Personen spielst du mit dem Header `X-Dev-User: max@example.com` nach. Diese Abkürzung gibt es nur bei `npm run dev`.

Garmin lokal gegen einen eigenen Test-Server: `GARMIN_MOCK=http://127.0.0.1:5299 npm run dev`.

Push lokal: `npm run push:keys` und die Ausgabe in `.dev.vars` eintragen. `npm run db:migrate:local` legt auch die Push-Tabelle an.

Tests: `npm test`. Typprüfung: `npm run typecheck`.

## Auf Cloudflare bringen

Du brauchst einen kostenlosen Cloudflare-Account.

1. **Anmelden:** `npx cf auth login`
2. **Datenbank anlegen:** `npx cf d1 create --name fitcrew --jurisdiction eu`. Die ausgegebene ID trägst du in `cloudflare.config.ts` bei `DB` → `id` ein.
3. **Tabellen anlegen:** `npx cf d1 migrations apply <DEINE_D1_ID>`. Nach einem Update mit neuen Dateien in `migrations/` diesen Befehl wiederholen.
4. **Hochladen:** `npm run deploy`. Danach läuft die App unter `https://fitcrew.<dein-name>.workers.dev`.
5. **Schlüssel setzen:** `npx cf workers secrets update ENCRYPTION_KEY --worker fitcrew --text "$(openssl rand -base64 32)"`. Diesen Wert danach nicht mehr ändern, sonst lassen sich die gespeicherten Garmin-Schlüssel nicht mehr entschlüsseln.
6. **Login einrichten (Cloudflare Access):**
   - Im Cloudflare-Dashboard unter **Zero Trust** einmal ein Team anlegen. Der Free-Plan reicht für bis zu 50 Personen.
   - Unter **Access → Applications** eine *Self-hosted*-App für die Adresse aus Schritt 4 anlegen.
   - Als Regel *Allow* mit den E-Mail-Adressen von dir und deinen Freunden. Zum Anmelden reicht dann ein Einmal-Code per E-Mail.
   - Aus der App den **Application Audience (AUD) Tag** kopieren. In `cloudflare.config.ts` trägst du ihn bei `ACCESS_AUD` ein und bei `ACCESS_TEAM_DOMAIN` deine Team-Domain (`<team>.cloudflareaccess.com`). Danach `npm run deploy` wiederholen.
7. **Push-Mitteilungen einrichten (optional):** `npm run push:keys` ausführen und die beiden Werte als Secrets setzen:
   `npx cf workers secrets update VAPID_PUBLIC_KEY --worker fitcrew --text "<Wert>"` und genauso `VAPID_PRIVATE_KEY`. Auch diese Werte danach nicht mehr ändern, sonst muss jeder die Mitteilungen neu einschalten.
8. **Datensicherung einrichten:** R2 einmal im Dashboard aktivieren (Storage & databases → R2 → Overview, braucht ein hinterlegtes Zahlungsmittel, bis 10 GB kostenlos). Dann den Bucket anlegen: `npx cf r2 buckets create --name fitcrew-backup --cf-r2-jurisdiction eu` (falls `npm run deploy` ihn nicht selbst anlegt). Siehe Abschnitt „Datensicherung“.
9. Auf dem Handy die Adresse öffnen und über „Zum Home-Bildschirm“ wie eine App ablegen (siehe unten).

## Als App auf dem iPhone

FitCrew ist eine Web-App, die sich auf dem iPhone wie eine eigene App verhält. Dafür braucht es kein Apple-Developer-Konto und keinen App Store.

1. Die Adresse in **Safari** öffnen und mit dem Einmal-Code anmelden.
2. Unten auf **Teilen** tippen, dann **Zum Home-Bildschirm**.
3. FitCrew ab jetzt über das Icon starten. Die App läuft dann ohne Adressleiste, mit eigenem Startbildschirm, und zeigt ohne Netz den zuletzt geladenen Stand.
4. Unter **Profil → Mitteilungen** den Schalter antippen und erlauben. Dann kommt eine Mitteilung bei Kudos, Kommentaren und Freundschaftsanfragen. Das geht auf dem iPhone ab iOS 16.4 und nur aus der Home-Bildschirm-App heraus, nicht in Safari.

Die Home-Bildschirm-App hat ihr eigenes Login, getrennt von Safari. Wie lange es hält, legt die **Session Duration** der Access-App fest (Zero Trust → Access → Applications). Läuft es ab, lädt die App neu und zeigt die Login-Seite.

Neue Versionen kommen mit jedem `npm run deploy` von selbst. Ändert sich `public/sw.js`, dort `VERSION` erhöhen, damit alte Zwischenspeicher gelöscht werden.

Ohne `ACCESS_AUD` lässt der Worker in Produktion niemanden rein.

Einen neuen Freund lädst du so ein: Erst seine E-Mail in der Access-Regel freigeben, dann schickst du ihm deinen Einladungscode unter Crew → Freunde.

## Datensicherung

Zwei Ebenen:

- **Time Travel von D1** ist immer an: Die Datenbank lässt sich auf jede Minute der letzten 7 Tage zurücksetzen (Free-Plan, 30 Tage mit Workers Paid). Hilft bei einem Fehler, den man schnell bemerkt: `npx cf d1 time-travel restore <D1-ID> --timestamp 2026-12-18T08:00:00Z`.
- **Tägliche Kopie in R2** (`worker/backup.ts`): Ab 1 Uhr UTC sichert der 15-Minuten-Cron die ganze Datenbank in kleinen Schritten (damit jeder Aufruf unter 10 ms CPU bleibt) und legt sie als `backups/fitcrew-<Datum>.sql` im Bucket `fitcrew-backup` ab. Aufgehoben werden 30 Tage. Diese Kopie bleibt auch, wenn die Datenbank selbst gelöscht wird. Den Stand zeigt die App unter Profil → Daten exportieren. Ohne R2-Bucket läuft die App normal weiter, es wird nur nicht gesichert.

Wiederherstellen aus R2:

1. Datei holen: im Dashboard unter R2 → fitcrew-backup → `backups/` herunterladen, oder `npx cf r2 objects get backups/fitcrew-2026-12-18.sql --bucket-name fitcrew-backup --cf-r2-jurisdiction eu > backup.sql`.
2. Prüfen: `node scripts/restore-backup.mjs backup.sql --check` spielt sie lokal in eine leere Datenbank.
3. Neue, leere D1-Datenbank anlegen: `npx cf d1 create --name fitcrew-restore --jurisdiction eu`.
4. Einspielen: `node scripts/restore-backup.mjs backup.sql <neue D1-ID>`.
5. Die neue ID in `cloudflare.config.ts` bei `DB` eintragen und `npm run deploy`. Die Tabelle `d1_migrations` ist mitgesichert, spätere Migrationen laufen also normal weiter.

## Kosten (Free-Plan, Stand Dezember 2026)

Workers: 100.000 Anfragen am Tag, 10 ms CPU pro Aufruf. D1: 5 GB Speicher, 5 Mio. gelesene und 100.000 geschriebene Zeilen am Tag. R2 (für die Datensicherung): 10 GB Speicher und 1 Mio. Schreibvorgänge im Monat frei. Für drei Leute ist das weit mehr als genug.
