import type { Env } from "./env";

// Öffentliche Seiten, die Apple verlangt: /datenschutz und /support. Ohne Login erreichbar, sobald Cloudflare Access
// für die App aus ist. Name und Kontakt kommen aus dem Secret LEGAL_CONTACT, weil das Repo öffentlich ist.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const page = (title: string, body: string) => `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>${title} · FitCrew</title>
<style>body{margin:0;background:#0F1115;color:#e8edf2;font:16px/1.55 -apple-system,system-ui,sans-serif}main{max-width:680px;margin:0 auto;padding:calc(20px + env(safe-area-inset-top)) 20px 60px}h1{font-size:26px}h2{font-size:19px;margin-top:30px}a{color:#c6f432}li{margin-bottom:6px}</style></head>
<body><main><a href="/">Zurück zu FitCrew</a><h1>${title}</h1>${body}</main></body></html>`;

const contact = (env: Env) => (env.LEGAL_CONTACT ? esc(env.LEGAL_CONTACT.replace(/\\n/g, "\n")).replace(/\n/g, "<br>") : "Der Kontakt wird hier vor der Veröffentlichung eingetragen.");

const privacy = (env: Env) => page("Datenschutz", `
<p>Stand: 2. Januar 2027. FitCrew ist eine Trainings-App für dich und deine Freunde. Es gibt keine Werbung, kein Tracking und keinen Verkauf von Daten.</p>
<h2>Verantwortlich</h2><p>${contact(env)}</p>
<h2>Welche Daten wir speichern</h2><ul>
<li><b>Konto:</b> E-Mail-Adresse, Name, Einladungscode. Bei „Mit Apple anmelden“ dazu Apples Kennung für dich. Du kannst deine E-Mail dabei verbergen.</li>
<li><b>Training:</b> Aktivitäten mit Zeit, Dauer, Distanz, Puls und, wenn vorhanden, der Strecke. Pläne, Kraft-Log, Ziele, Notizen und Fotos zu Einheiten.</li>
<li><b>Gesundheit:</b> Schritte, Ruhepuls, Schlaf, HRV, Stress, Body Battery, Atmung, Gewicht, Körperfett, Körpermaße, Check-ins und Verletzungen, soweit du sie einträgst oder eine Quelle verbindest.</li>
<li><b>Ernährung:</b> was du isst, dazu Geschlecht, Geburtsdatum, Größe, Alltag und Ziel für den Bedarfsrechner, nur wenn du ihn nutzt. Das sehen deine Freunde nicht.</li>
<li><b>Gemeinsames:</b> Freundschaften, Freigaben, Kommentare, Reaktionen, Termine, Kalender, Challenges, Blockierungen und Meldungen.</li>
<li><b>Technik:</b> eine Kennung deines Geräts für Mitteilungen, wenn du sie einschaltest, und ein Cookie für die Anmeldung. Ein Zwischenspeicher auf deinem Gerät hält die App offline lesbar.</li></ul>
<h2>Woher die Daten kommen</h2><p>Von dir und aus Quellen, die du selbst verbindest: Apple Health, Garmin, Strava oder hochgeladene Dateien. Aus Apple Health lesen wir nur, was du auf dem iPhone freigibst, und schreiben nichts zurück. Daten aus Apple Health nutzen wir ausschließlich für die Funktionen der App, nie für Werbung.</p>
<h2>Wofür und auf welcher Grundlage</h2><p>Wir verarbeiten deine Daten, um dir die App bereitzustellen (Art. 6 Abs. 1 b DSGVO). Gesundheitsdaten verarbeiten wir nur mit deiner ausdrücklichen Einwilligung (Art. 9 Abs. 2 a DSGVO). Du kannst sie jederzeit widerrufen, indem du die Quelle trennst, Einträge löschst oder dein Konto löschst.</p>
<h2>Wer deine Daten sieht</h2><p>Deine bestätigten Freunde sehen nur, was du ihnen freigibst. Garmin-Werte und Schlaf sind am Anfang privat, Aktivitäten, Plan und Kraft kannst du pro Person ausschalten. Daten von Strava siehst nur du. Gemeldete Inhalte sieht der Betreiber, um sie zu prüfen.</p>
<h2>Dienste, die wir nutzen</h2><ul>
<li><b>Cloudflare</b> betreibt Server und Datenbank und verarbeitet dabei technische Daten wie deine IP-Adresse. Für die Datenbank ist die EU als Speicherort eingestellt.</li>
<li><b>Apple</b> für die Anmeldung und für Mitteilungen auf dem iPhone. Im Browser laufen Mitteilungen über den Push-Dienst deines Browsers.</li>
<li><b>Garmin und Strava</b>, nur wenn du sie verbindest. Die Zugangsschlüssel speichern wir verschlüsselt.</li>
<li><b>Open-Meteo</b> für das Laufwetter, nur wenn du einen Ort angibst. Dein Gerät schickt dafür den auf etwa 1 km gerundeten Standort, wir speichern ihn nicht auf dem Server.</li>
<li><b>Open Food Facts</b>, nur wenn du nach Markenprodukten suchst. Unser Server schickt dorthin den Suchbegriff oder die Strichcode-Nummer, nicht deinen Namen oder deine IP-Adresse.</li>
<li><b>Spracheingabe</b> im Kraft-Log verarbeitet dein Gerät oder der Anbieter deines Browsers, bei uns kommt nur der erkannte Text an.</li></ul>
<p>Einige dieser Anbieter sitzen in den USA oder nutzen Server dort.</p>
<h2>Wie lange</h2><p>Bis du einzelne Einträge oder dein Konto löschst. Das geht in der App unter Profil → Konto löschen. Dann werden alle deine Daten aus der Datenbank entfernt. In automatischen Sicherungen können sie noch bis zu 30 Tage liegen.</p>
<h2>Deine Rechte</h2><p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Widerspruch und Übertragbarkeit. Viele deiner Daten kannst du unter Profil → Daten exportieren selbst als CSV laden. Für alles andere schreib an den Kontakt oben. Du kannst dich auch bei einer Datenschutz-Aufsichtsbehörde beschweren.</p>
<h2>Alter</h2><p>FitCrew ist für Menschen ab 16 Jahren.</p>`);

const support = (env: Env) => page("Hilfe und Kontakt", `
<h2>Kontakt</h2><p>${contact(env)}</p>
<h2>Häufige Fragen</h2><ul>
<li><b>Apple Health zeigt nichts an:</b> In der Health-App auf dein Profilbild, dann Apps → FitCrew und die Werte freigeben.</li>
<li><b>Keine Mitteilungen:</b> In den iPhone-Einstellungen unter Mitteilungen → FitCrew erlauben, dann in der App unter Profil einschalten.</li>
<li><b>Jemand benimmt sich daneben:</b> Kommentare, Aktivitäten und Personen kannst du direkt in der App melden und Personen blockieren. Wir prüfen Meldungen innerhalb von 24 Stunden.</li>
<li><b>Konto löschen:</b> Profil → Konto löschen.</li></ul>
<p><a href="/datenschutz">Datenschutz</a></p>`);

export function legalPage(req: Request, env: Env): Response | null {
  const path = new URL(req.url).pathname.replace(/\/$/, "");
  const html = path === "/datenschutz" ? privacy(env) : path === "/support" ? support(env) : null;
  if (!html) return null;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
