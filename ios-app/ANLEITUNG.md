# FitCrew als iPhone-App, kostenlos

FitCrew gibt es als echte iPhone-App mit eigenem Icon, ohne App Store und ohne bezahltes Apple-Konto. Jeder spielt sie mit seiner eigenen, normalen Apple-ID auf. Der Haken: Apple lässt solche Apps nur **7 Tage** laufen, danach muss man sie verlängern. Das geht mit einem Tipp, die Daten bleiben dabei erhalten, weil alles auf dem Server liegt.

Die App lädt die Live-Version von FitCrew. Neue Funktionen kommen also von selbst, neu aufspielen muss man nur für die 7-Tage-Verlängerung.

## Was du brauchst

- iPhone mit iOS 16 oder neuer
- deine Apple-ID (kostenlos reicht; wer mag, nimmt eine Zweit-Apple-ID)
- **einmal** einen Windows-PC oder Mac, für AltStore auch danach (siehe unten)
- die Datei `FitCrew.ipa`: direkt auf dem iPhone in Safari unter [Releases → iphone-app](https://github.com/nilsbender27-star/fitcrew/releases/tag/iphone-app) herunterladen (für Sideloadly auf dem Computer). Nils kann sie auch per AirDrop schicken.

## Weg 1: AltStore (empfohlen)

1. Auf dem Computer **AltServer** von [altstore.io](https://altstore.io) installieren (AltStore Classic). Unter Windows vorher iTunes und iCloud **direkt von apple.com** installieren, nicht aus dem Microsoft Store.
2. iPhone per Kabel anschließen, dem Computer vertrauen.
3. AltServer starten (Mac: Menüleiste, Windows: Infobereich unten rechts) → „Install AltStore“ → dein iPhone → mit deiner Apple-ID anmelden.
4. Auf dem iPhone: **Einstellungen → Datenschutz & Sicherheit → Entwicklermodus** einschalten, neu starten, bestätigen.
5. `FitCrew.ipa` auf dem iPhone öffnen (z. B. in der Dateien-App) → Teilen → **AltStore**. Oder in AltStore unter „My Apps“ auf **+** tippen und die Datei wählen.
6. FitCrew öffnen und mit deiner E-Mail anmelden. Du bekommst einen Code per Mail. Der Login hält danach ein Jahr.

**Alle 7 Tage verlängern:** AltStore verlängert von selbst, wenn das iPhone im selben WLAN ist wie der Computer und AltServer dort läuft. Von Hand: AltStore → „My Apps“ → **Refresh All**. Läuft eine App ab, startet sie nicht mehr; einfach verlängern, dann geht sie wieder.

## Weg 2: SideStore (verlängern ganz ohne Computer)

SideStore ist ein kostenloser Ableger von AltStore. Den Computer braucht man nur einmal zum Einrichten, danach verlängert das iPhone die Apps selbst, auch unterwegs. Die Einrichtung ist etwas fummeliger. Die aktuelle Schritt-für-Schritt-Anleitung steht auf [sidestore.io](https://sidestore.io). Danach `FitCrew.ipa` wie bei AltStore über **+** hinzufügen. Das ist der beste Weg für Alma und Elias, wenn sie keinen Computer dauerhaft laufen lassen wollen.

## Weg 3: Sideloadly (ohne Extra-App auf dem iPhone)

1. [Sideloadly](https://sideloadly.io) auf Windows oder Mac installieren (unter Windows ebenfalls iTunes und iCloud von apple.com).
2. iPhone per Kabel anschließen, `FitCrew.ipa` in Sideloadly ziehen, Apple-ID eintragen, **Start**.
3. Auf dem iPhone: **Einstellungen → Allgemein → VPN & Geräteverwaltung** → deine Apple-ID → **Vertrauen**. Entwicklermodus wie oben einschalten.

Verlängern heißt hier: alle 7 Tage wieder anstecken und erneut auf Start.

## Gut zu wissen

- **Grenzen der kostenlosen Apple-ID:** höchstens 3 selbst aufgespielte Apps gleichzeitig (AltStore oder SideStore zählt mit) und 7 Tage Laufzeit.
- **Mitteilungen:** Push geht in der iPhone-App nicht, dafür bräuchte es das bezahlte Apple-Konto. Wer Mitteilungen will, legt zusätzlich die Web-Version in Safari auf den Home-Bildschirm (Teilen → Zum Home-Bildschirm) und schaltet sie dort unter Profil ein.
- **Termine in den Kalender:** Im Kalender-Tab öffnet „In den Kalender“ das Teilen-Menü, dort „Kalender“ wählen.
- **Neue Version der App selbst** (nur nötig, wenn sich an der iPhone-Hülle etwas ändert): neue `FitCrew.ipa` holen und genauso hinzufügen, sie ersetzt die alte.

## Für Nils: wie die .ipa entsteht

Ein Mac ist nicht nötig. GitHub baut die App auf einem eigenen Mac-Rechner (Workflow `.github/workflows/ios-ipa.yml`), sobald sich etwas in `ios-app/` ändert, oder von Hand unter **Actions → iPhone-App (.ipa) → Run workflow**. Die fertige Datei landet im Release `iphone-app`. Das kostet nichts: GitHub Free enthält Freiminuten für Actions, ein Lauf braucht nur wenige davon, und ohne hinterlegtes Zahlungsmittel kann GitHub nichts abbuchen.
