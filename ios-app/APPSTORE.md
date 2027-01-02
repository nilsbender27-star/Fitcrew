# FitCrew im öffentlichen App Store

Baut auf [ANLEITUNG.md](ANLEITUNG.md) auf: Erst läuft die App über TestFlight, dann kommen diese Schritte. Der Code ist fertig, aber aus. Er wird erst wirksam, wenn die Secrets gesetzt sind und Cloudflare Access nicht mehr vor der App liegt.

## Vorher entscheiden

- **Garmin:** Die Personal API, die FitCrew nutzt, ist laut [Garmin](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) für die eigenen Daten gedacht und nicht für Apps mit vielen Nutzern. In der öffentlichen Version lässt sich Garmin deshalb nicht neu verbinden. Wer schon verbunden ist, behält es, ob das für Garmin in Ordnung ist, musst du mit Garmin klären. Neue Leute nehmen Apple Health: Garmin Connect kann Werte dorthin schreiben, Trainings von Garmin überspringt FitCrew dort aber bisher. Für eine offizielle Anbindung muss sich eine Firma oder Organisation beim Garmin Connect Developer Program bewerben.
- **Strava:** Die API-App muss bei Strava für weitere Nutzer freigeschaltet werden, sonst kann nur dein Konto verbinden.
- **Name und Anschrift:** Auf der Datenschutzseite steht, wer verantwortlich ist, mit echtem Kontakt. Die Texte sind ein sorgfältiger Entwurf, aber keine Rechtsberatung. Lass sie vor dem Start prüfen, es geht um Gesundheitsdaten.

## Einrichten

Alle Secrets kommen im Cloudflare-Dashboard beim Worker `fitcrew` unter *Settings → Variables and Secrets* als **Secret** hinein.

1. **Mit Apple anmelden**, auf [developer.apple.com](https://developer.apple.com/account/resources/identifiers/list):
   - Bei der App-ID `de.nilsbender.fitcrew` *Sign in with Apple* einschalten.
   - Eine *Services ID* anlegen, z. B. `de.nilsbender.fitcrew.web`, *Sign in with Apple* einschalten und konfigurieren. Domain: `fitcrew.nilsbender27.workers.dev`, Return URL: `https://fitcrew.nilsbender27.workers.dev/api/auth/apple/callback`
   - Unter *Keys* einen Schlüssel mit *Sign in with Apple* für diese App-ID anlegen.
   - Secrets: `APPLE_SERVICES_ID`, `APPLE_SIGNIN_KEY` (Inhalt der `.p8`), `APPLE_SIGNIN_KEY_ID` und `APPLE_TEAM_ID`
2. **Kontakt:** `LEGAL_CONTACT` mit Name, Anschrift und E-Mail. Er erscheint auf `/datenschutz` und `/support`.
3. **Testzugang:** `REVIEW_PASSWORD`, mindestens 16 Zeichen. Der Zugang hat eigene Beispieldaten und einen Demo-Freund und sieht nichts von euch.
4. **Meldungen:** `ADMIN_EMAIL`, damit du gemeldete Inhalte siehst. Apple erwartet, dass du zügig reagierst.

## Umschalten

Reihenfolge beachten, sonst kommt ihr kurz nicht rein:

1. In Cloudflare Access für den Pfad `api/auth/apple/callback` eine eigene Access-App mit der Regel *Bypass* anlegen (wie bei `api/hook`).
2. Alle verknüpfen ihr Konto unter Profil → **Mit Apple verknüpfen**. So behält jeder seine Daten, auch wenn die Apple-ID eine andere E-Mail hat.
3. Erst danach die Access-App für FitCrew entfernen. Ab jetzt kann sich jeder mit einer Apple-ID anmelden.

Zurück geht es jederzeit, indem du die Access-App wieder anlegst.

## Angaben in App Store Connect

- **Datenschutz-URL:** `https://fitcrew.nilsbender27.workers.dev/datenschutz`, **Support-URL:** `https://fitcrew.nilsbender27.workers.dev/support`
- **Kategorie:** Gesundheit und Fitness
- **App-Datenschutz** (alles „mit der Identität verknüpft“, Zweck „App-Funktionalität“, kein Tracking): Gesundheit (auch Ernährung), Fitness, Name, E-Mail, Nutzer-ID, Geräte-ID, Fotos, sonstige Nutzerinhalte. Streckenverläufe aus Trainings zusätzlich als genauer Standort.
- **Text für die Prüfer** (App Review Information → Notes):

  > FitCrew is a training app for small groups of friends. To sign in, tap "App Review" below the Sign in with Apple button and enter the password from the sign-in information. The account contains sample data and a demo friend.
  > Apple Health: avatar at top right → Apple Health → connect. Read only.
  > Report and block: Crew → Feed → Kommentieren, or Crew → Freunde → Freigaben. Account deletion: avatar → Konto löschen.

- **Beschreibung, Vorschlag:**

  > Training, Erholung und deine Crew an einem Ort. FitCrew liest Trainings, Schlaf und Ruhepuls aus Apple Health und sagt dir morgens, ob heute ein harter oder ein lockerer Tag dran ist. Plane deine Woche, logge jeden Satz im Krafttraining und sieh deinen Fortschritt. Deine Freunde feuern dich an, und du bestimmst, was sie sehen. Ohne Werbung und ohne Tracking.

- **Screenshots** macht ihr am besten auf einem echten iPhone aus der TestFlight-Version, ohne echte Gesundheitswerte von euch.

Apple verlangt [ab April 2027](https://developer.apple.com/news/upcoming-requirements/) ein neueres Xcode für Uploads. Der Workflow nimmt das neueste, das auf dem Rechner von GitHub liegt.
