import { useEffect, useState } from "react";
import type { Me } from "../App";
import { api } from "../api";
import { disableNativeHealth, enableNativeHealth, nativeHealthLast, nativeHealthOn, syncNativeHealth } from "../native";

type Notify = (m: string) => void;

const when = (s: string | null) => (s ? new Date(s + "Z").toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : null);

const STRAVA_RESULT: Record<string, string> = {
  ok: "Strava verbunden",
  abgebrochen: "Strava-Verbindung abgebrochen",
  ungueltig: "Strava-Verbindung abgelaufen, bitte noch einmal versuchen",
  "ohne-aktivitaeten": "Bitte bei Strava den Zugriff auf Aktivitäten erlauben",
  fehler: "Strava-Verbindung ging schief, bitte noch einmal versuchen",
};

/** Strava per OAuth. Strava-Daten sieht nach Stravas Regeln nur die Person selbst. */
export function StravaCard({ me, notify, reloadMe }: { me: Me; notify: Notify; reloadMe: () => void }) {
  const s = me.strava;
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  useEffect(() => {
    // Rücksprung von Strava: /?strava=ok#profile
    const params = new URLSearchParams(location.search);
    const r = params.get("strava");
    if (r) {
      notify(STRAVA_RESULT[r] ?? "Strava: " + r);
      history.replaceState(null, "", location.pathname + location.hash);
      localStorage.removeItem("fitcrew-strava-pending");
      reloadMe();
    }
    // In der Home-Bildschirm-App öffnet Strava ein eigenes Fenster. Kommt man zurück, Stand neu laden.
    const onShow = () => {
      if (document.visibilityState === "visible" && localStorage.getItem("fitcrew-strava-pending")) {
        localStorage.removeItem("fitcrew-strava-pending");
        reloadMe();
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      notify(msg);
      reloadMe();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const backfill = () => run(async () => {
    let page: number | null = 1;
    let n = 0;
    while (page !== null) {
      setProgress(`${n} Aktivitäten geholt …`);
      const r: { imported: number; next: number | null } = await api("/me/strava/backfill", { body: { page } });
      n += r.imported;
      page = r.next;
    }
    setProgress(null);
  }, "Ältere Strava-Aktivitäten geholt").finally(() => setProgress(null));

  const connect = () => {
    localStorage.setItem("fitcrew-strava-pending", "1");
    location.href = "/api/strava/connect";
  };

  return (
    <div className="card">
      <div className="between">
        <div style={{ fontWeight: 600 }}>Strava</div>
        <div className="small" style={{ fontWeight: 600, color: s.connected ? (s.lastError ? "var(--orange)" : "var(--green)") : "var(--muted)" }}>
          {s.connected ? (s.lastError ? "Fehler" : "verbunden") : s.available ? "nicht verbunden" : "nicht eingerichtet"}
        </div>
      </div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Holt deine Aktivitäten von Strava, stündlich. <b>Die siehst nur du:</b> Strava erlaubt fremden Apps nicht, deine Daten Freunden zu zeigen.
        Im Feed, in Ranglisten und Challenges deiner Freunde tauchen sie deshalb nicht auf. Kommt dieselbe Einheit auch von Garmin oder per Upload, gilt diese.
        {s.connected && s.lastSync && ` Letzter Sync: ${when(s.lastSync)}.`}
      </div>
      {s.lastError && <div className="err">{s.lastError}</div>}
      {s.connected ? (
        <>
          <div className="grid2">
            <button className="btn ghost" disabled={busy} onClick={() => run(() => api("/me/strava/sync", { body: {} }), "Strava synchronisiert")}>Jetzt syncen</button>
            <button className="btn danger" disabled={busy} onClick={() => confirm("Strava trennen? Deine Strava-Aktivitäten werden aus FitCrew gelöscht.") && run(() => api("/me/strava", { method: "DELETE" }), "Strava getrennt")}>Trennen</button>
          </div>
          <button className="btn ghost" disabled={busy} onClick={backfill}>{progress ?? "Ältere Aktivitäten holen (2 Jahre)"}</button>
        </>
      ) : s.available ? (
        <button className="btn" style={{ background: "#FC5200", color: "#fff" }} disabled={busy} onClick={connect}>Mit Strava verbinden</button>
      ) : (
        <div className="small muted">Auf dem Server fehlen noch die Strava-Zugangsdaten (STRAVA_CLIENT_ID und STRAVA_CLIENT_SECRET).</div>
      )}
      <div className="small muted" style={{ textAlign: "right", fontSize: 11 }}>Powered by Strava</div>
    </div>
  );
}

const STEPS: [string, string][] = [
  ["Kurzbefehl anlegen", "Kurzbefehle-App öffnen, unten „Kurzbefehle“, oben „+“. Name: FitCrew Health."],
  ["Schritte", "Aktion „Health-Beispiele suchen“ (Find Health Samples): Typ Schritte, Startdatum ist heute. Danach „Statistik berechnen“ (Calculate Statistics): Summe."],
  ["Ruhepuls", "„Health-Beispiele suchen“: Typ Ruheherzfrequenz, Sortieren nach Startdatum, neueste zuerst, Limit 1."],
  ["Gewicht (optional)", "Genauso mit Typ Gewicht und, wenn du eine Waage hast, Körperfettanteil."],
  ["Schlaf (optional)", "„Health-Beispiele suchen“: Typ Schlafanalyse, Startdatum in den letzten 1 Tagen. Dann „Details von Health-Beispielen abrufen“: Dauer, und „Statistik berechnen“: Summe. Das Ergebnis als sleepMin schicken. FitCrew versteht Minuten, Stunden und Texte wie „7 Std. 30 Min.“."],
  ["Senden", "Aktion „Inhalte von URL abrufen“ (Get Contents of URL): deinen Link einfügen, Methode POST, Haupttext anfordern: JSON. Felder vom Typ Zahl: steps, restingHr, weightKg, bodyFatPct, sleepMin, jeweils die Variable aus dem Schritt davor. Fehlende Felder einfach weglassen."],
  ["Testen", "Einmal von Hand starten. Mit „Ergebnis anzeigen“ am Ende siehst du, was FitCrew gespeichert hat."],
  ["Täglich automatisch", "Unten „Automation“ → „+“ → „Tageszeit“, z. B. 21:30 täglich, „Sofort ausführen“ wählen und den Kurzbefehl auswählen."],
];

/** Apple Health über einen iOS-Kurzbefehl, der Tageswerte an einen geheimen Link schickt. */
export function HealthShortcutCard({ me, notify, reloadMe }: { me: Me; notify: Notify; reloadMe: () => void }) {
  const h = me.healthHook;
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (h.active && !confirm("Neuen Link erzeugen? Der alte Link geht dann nicht mehr, du musst ihn im Kurzbefehl ersetzen.")) return;
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/me/health-hook", { body: {} });
      setUrl(r.url);
      reloadMe();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const off = async () => {
    if (!confirm("Apple-Health-Kurzbefehl abschalten? Der Link geht dann nicht mehr.")) return;
    setBusy(true);
    try {
      await api("/me/health-hook", { method: "DELETE" });
      setUrl(null);
      notify("Kurzbefehl-Link abgeschaltet");
      reloadMe();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url!);
      notify("Link kopiert");
    } catch {
      notify("Kopieren ging nicht, bitte von Hand markieren");
    }
  };
  return (
    <div className="card">
      <div className="between">
        <div style={{ fontWeight: 600 }}>Apple Health automatisch</div>
        <div className="small" style={{ fontWeight: 600, color: h.active ? "var(--green)" : "var(--muted)" }}>{h.active ? "an" : "aus"}</div>
      </div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Eine Web-App darf Apple Health nicht selbst lesen, die Kurzbefehle-App auf dem iPhone schon. Ein Kurzbefehl schickt einmal am Tag Schritte, Ruhepuls,
        Gewicht und auf Wunsch Schlaf an FitCrew. Trainings der Apple Watch kommen so nicht mit, dafür Strava oder den Export unten nehmen. Ist Garmin verbunden,
        füllt Apple Health nur Lücken.
        {h.active && (h.last ? ` Zuletzt Daten bekommen: ${when(h.last)}.` : " Noch keine Daten bekommen.")}
      </div>
      {url && (
        <>
          <div className="small" style={{ fontWeight: 600 }}>Dein geheimer Link (wird nur jetzt angezeigt):</div>
          <input className="input" readOnly value={url} onFocus={(e) => e.target.select()} style={{ fontSize: 12 }} />
          <button className="btn" onClick={copy}>Link kopieren</button>
        </>
      )}
      <div className="grid2">
        <button className={h.active ? "btn ghost" : "btn"} disabled={busy} onClick={create}>{h.active ? "Neuen Link erzeugen" : "Link für Kurzbefehl erzeugen"}</button>
        {h.active && <button className="btn danger" disabled={busy} onClick={off}>Abschalten</button>}
      </div>
      <details>
        <summary className="small" style={{ fontWeight: 600, cursor: "pointer" }}>So richtest du den Kurzbefehl ein</summary>
        <ol className="small muted" style={{ lineHeight: 1.45, paddingLeft: 18 }}>
          {STEPS.map(([t, d]) => <li key={t} style={{ marginBottom: 6 }}><b>{t}:</b> {d}</li>)}
        </ol>
        <div className="small muted" style={{ lineHeight: 1.45 }}>
          Gut zu wissen: Ist das iPhone gesperrt, gibt iOS keine Health-Daten heraus. Läuft die Automation dann, kommt nichts an. Nimm eine Uhrzeit,
          zu der du das Handy meist benutzt, oder als Auslöser „App wird geschlossen“ für eine App, die du jeden Abend nutzt. Mehrmals am Tag ist kein Problem.
        </div>
      </details>
    </div>
  );
}

/** Apple Health direkt aus der iPhone-App, ohne Kurzbefehl. */
export function NativeHealthCard({ notify, reloadMe }: { notify: Notify; reloadMe: () => void }) {
  const [on, setOn] = useState(nativeHealthOn());
  const [busy, setBusy] = useState(false);
  const run = async (fn: typeof syncNativeHealth) => {
    setBusy(true);
    try {
      const r = await fn();
      setOn(nativeHealthOn());
      const n = (r?.workouts.length ?? 0) + (r?.days.length ?? 0) + (r?.body.length ?? 0);
      notify(n ? `Apple Health: ${r!.workouts.length} Trainings und ${r!.days.length} Tage abgeglichen` : "Keine Daten gefunden. Prüf die Freigabe in der Health-App unter Profil → Apps → FitCrew.");
      reloadMe();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const last = nativeHealthLast();
  return (
    <div className="card">
      <div className="between">
        <div style={{ fontWeight: 600 }}>Apple Health</div>
        <div className="small" style={{ fontWeight: 600, color: on ? "var(--green)" : "var(--muted)" }}>{on ? "verbunden" : "nicht verbunden"}</div>
      </div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Liest Trainings, Schritte, Ruhepuls, Schlaf, Gewicht und Körperfett, sobald du FitCrew öffnest. Ist Garmin verbunden, füllt Apple Health nur Lücken.
        Freunde sehen Trainings und Werte nur, soweit du sie ihnen freigibst. FitCrew schreibt nichts in Apple Health.
        {on && last && ` Letzter Abgleich: ${new Date(last).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}.`}
      </div>
      {on ? (
        <div className="grid2">
          <button className="btn ghost" disabled={busy} onClick={() => run(syncNativeHealth)}>Jetzt abgleichen</button>
          <button className="btn danger" disabled={busy} onClick={() => (disableNativeHealth(), setOn(false), notify("Apple Health getrennt, bisherige Daten bleiben"))}>Trennen</button>
        </div>
      ) : (
        <button className="btn" disabled={busy} onClick={() => run(enableNativeHealth)}>{busy ? "Lese Daten …" : "Mit Apple Health verbinden"}</button>
      )}
    </div>
  );
}
