# FitCrew

Eine kleine Fitness-App für dich und ein paar Freunde. Garmin ist die Hauptquelle für die Daten. Alles läuft auf Cloudflare, und für eine Handvoll Leute reicht der kostenlose Plan.

**Was drin ist**

- **Heute:** Startseite mit Erholungs-Hinweis, Training des Tages, Schritten, Serie, nächstem Termin, Zielen, Wochenvorschau und neuen Rekorden der Crew
- **Tagesplaner und Zeit-Optimierer (Kalender → Mein Tag):** Zeitachse mit Terminen und Einheiten, freie Fenster, Vorschläge für Einheiten ohne Uhrzeit (Lieblingszeit, Puffer um Termine, harte Einheiten nicht spät vor dem Schlafen, Schlafrhythmus aus Garmin), Wochen-Tipp und Laufwetter (Open-Meteo)
- **Erholungs-Hinweis:** Schlaf, Ruhepuls (neu, im Vergleich zum eigenen Schnitt), HRV, Body Battery und Stress ergeben „harter Tag“, „lieber locker“ oder „Pause“
- **Rekorde:** werden automatisch erkannt (längster Lauf, geschätzte Bestzeiten, Höhenmeter, schwerstes Gewicht pro Übung) und mit einer Mitteilung gefeiert
- **Challenges mit Freunden:** gegeneinander oder mit gemeinsamem Ziel, nach Schritten, Einheiten, Kilometern, Höhenmetern oder Trainingszeit. Dazu Wochen-Serien, Wochen-Rangliste und Meilenstein-Abzeichen
- **Fortschritt:** Diagramm pro Übung (Gewicht, geschätztes 1RM, Volumen), 1RM-Rechner, Körperwerte mit Verlauf, Übungsbibliothek, Aufwärm- und Dehnroutinen mit Timer, Verletzungs-Tagebuch (pausiert betroffene Übungen)
- **Kraft-Log:** Pausen-Timer nach jedem Satz, Eintragen per Sprache, geschafftes Training im Feed teilen
- **Plan:** Plan-Generator aus Ziel und Trainingstagen, Uhrzeit und Dauer pro Einheit, Notizen und Fotos, Freunde zum gemeinsamen Training einladen
- **Mitteilungen:** Erinnerung vor Einheiten, morgens Tagesüberblick, sonntags um 19 Uhr Wochenbericht mit Vorschau, Einladungen, Rekorde, Challenge-Ergebnisse
- **Profil:** Ziele, Darstellung (dunkel, hell, wie Gerät, Akzentfarbe), Apple-Health-Import aus dem Export der Health-App, CSV-Export
- **Feed:** Aktivitäten der Crew mit Streckenbild, Reaktionen (Kudos, Stark, Respekt), Kommentaren und einem Wochenrückblick
- **Duelle:** Kilometer pro Woche, Höhenmeter pro Monat, Schlaf-Challenge, dazu Serien, Abzeichen und geschätzte Bestzeiten
- **Kalender:** gemeinsamer Monatskalender für dich und deine Freunde. Termine mit Uhrzeit oder ganztägig, Freunde einladen, zusagen oder absagen, in den Handy-Kalender übernehmen. Pro Termin legst du fest, wer ihn sieht: Freunde sehen alles und können mitmachen, Freunde sehen nur „belegt“, oder nur du und Eingeladene. Trainingseinheiten aus dem Plan erscheinen dort auch, wenn du deinen Plan mit dem Freund teilst.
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
| Garmin-Sync | Cron Trigger, stündlich zur Minute 7 (`worker/garmin.ts`), danach Rekorde und Challenges |
| Erinnerungen | Cron Trigger alle 15 Minuten (`worker/features.ts`) |
| Neue Features | `worker/features.ts`, `shared/features.ts`, `shared/library.ts` |
| Login | Cloudflare Access vor der ganzen App (`worker/auth.ts`) |
| Rechenlogik | Erholung, Coach, Serien, Abzeichen, Duelle (`shared/logic.ts`) |

Dateien (.fit, .gpx) werden im Browser gelesen. Der Worker muss also nichts parsen und bleibt im Free-Plan unter der Grenze von 10 ms CPU pro Aufruf.

## Garmin

Seit Oktober 2026 gibt es die **Garmin Connect Personal API**. Jeder erzeugt in Garmin Connect unter den Kontoeinstellungen einen eigenen Schlüssel. Die Laufzeit wählst du selbst, von 30 Tagen bis zu einem Jahr. Den Schlüssel trägst du in der App unter Profil ein. Er wird mit AES-GCM verschlüsselt in D1 gespeichert, und der Worker tauscht ihn gegen ein Zugriffstoken, das bis zu 24 Stunden gilt.

Bitte beachten:

- Die Endpunkte stammen aus Garmins Python-Client ([garmin/connect-personal-api-python](https://github.com/garmin/connect-personal-api-python)). Die Feldnamen der Antworten sind dort nicht beschrieben. `worker/garmin.ts` liest deshalb mehrere übliche Namen, ist aber **noch nicht mit einem echten Schlüssel getestet**. Kommt ein Wert leer an, steht in `garmin_last_error` oder in den Worker-Logs, was fehlt.
- Garmin beschreibt die Personal API als Zugang zu den eigenen Daten, nicht für Apps mit vielen Nutzern. Hier holt jeder seine eigenen Daten mit seinem eigenen Schlüssel und gibt sie selbst für Freunde frei. Ob das für Garmin in Ordnung ist, entscheidest du selbst.
- Workouts auf die Uhr schicken geht mit der Personal API nicht.

**Strava** ist absichtlich nicht als Quelle eingebaut: Nach Stravas API-Regeln darf eine fremde App die Daten einer Person nur ihr selbst zeigen, nicht ihren Freunden.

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
8. Auf dem Handy die Adresse öffnen und über „Zum Home-Bildschirm“ wie eine App ablegen (siehe unten).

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

## Kosten (Free-Plan, Stand Dezember 2026)

Workers: 100.000 Anfragen am Tag, 10 ms CPU pro Aufruf. D1: 5 GB Speicher, 5 Mio. gelesene und 100.000 geschriebene Zeilen am Tag. Für drei Leute ist das weit mehr als genug.
