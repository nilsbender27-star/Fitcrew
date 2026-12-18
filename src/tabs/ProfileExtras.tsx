import { useState } from "react";
import { api } from "../api";
import { importAppleHealth } from "../appleHealth";
import { Loading, useLoad } from "../util";
import { ACCENTS, getTheme, setTheme, type ThemeMode } from "../theme";

type Notify = (m: string) => void;

/** Ziele mit Fortschrittsbalken anlegen und löschen. Angezeigt werden sie auf der Startseite. */
export function Goals({ notify }: { notify: Notify }) {
  const { data, error, reload } = useLoad<{ goals: { id: number; label: string; unit: string; period: string; target: number; value: number }[] }>("/goals");
  const [f, setF] = useState({ metric: "km", period: "month", target: "50" });
  if (!data) return <Loading error={error} />;
  const add = async () => {
    try {
      await api("/goals", { body: { ...f, target: Number(f.target.replace(/\./g, "").replace(",", ".")) } });
      notify("Ziel gesetzt");
      reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const P: Record<string, string> = { week: "pro Woche", month: "pro Monat", year: "pro Jahr" };
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Ziele</div>
      {data.goals.map((g) => (
        <div key={g.id} className="between small">
          <span>{g.target.toLocaleString("de-DE")} {g.unit} {P[g.period]} <span className="muted">· jetzt {g.value.toLocaleString("de-DE")}</span></span>
          <button className="linkbtn muted" aria-label="Ziel löschen" onClick={() => api(`/goals/${g.id}`, { method: "DELETE" }).then(reload)}>×</button>
        </div>
      ))}
      <div className="grid3">
        <input className="input" inputMode="decimal" aria-label="Zielwert" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} />
        <select className="input" aria-label="Messgröße" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value })}>
          <option value="km">km</option><option value="sessions">Einheiten</option><option value="minutes">Minuten</option><option value="hm">Höhenmeter</option><option value="steps">Schritte</option>
        </select>
        <select className="input" aria-label="Zeitraum" value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}>
          <option value="week">pro Woche</option><option value="month">pro Monat</option><option value="year">pro Jahr</option>
        </select>
      </div>
      <button className="btn ghost small" onClick={add}>+ Ziel hinzufügen</button>
    </div>
  );
}

/** Einstellungen für Trainings-Erinnerungen per Push. */
export function Reminders({ notify }: { notify: Notify }) {
  const { data, error, setData } = useLoad<{ remind_before_min: number; remind_morning: number }>("/settings");
  if (!data) return <Loading error={error} />;
  const save = async (patch: Record<string, unknown>) => {
    try {
      setData(await api("/settings", { method: "PUT", body: { ...patch, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } }));
      notify("Gespeichert");
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Trainings-Erinnerungen</div>
      <label className="field">Vor Einheiten mit Uhrzeit
        <select className="input" value={data.remind_before_min} onChange={(e) => save({ remindBeforeMin: Number(e.target.value) })}>
          <option value={0}>keine Erinnerung</option>
          {[15, 30, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} Minuten` : `${m / 60} Stunde${m > 60 ? "n" : ""}`.replace("1.5 Stunden", "1,5 Stunden")} vorher</option>)}
        </select>
      </label>
      <div className="between" style={{ alignItems: "center" }}>
        <div className="small">Morgens Überblick über den Trainingstag</div>
        <button className={"switch" + (data.remind_morning ? " on" : "")} role="switch" aria-checked={!!data.remind_morning} aria-label="Morgens Überblick" onClick={() => save({ remindMorning: !data.remind_morning })} />
      </div>
      <div className="small muted">Dazu sonntags um 19 Uhr dein Wochenbericht mit Vorschau. Kommt nur, wenn oben Mitteilungen an sind.</div>
    </div>
  );
}

/** Dunkel, hell oder wie das Gerät, dazu die Akzentfarbe. */
export function Appearance() {
  const [t, setT] = useState(getTheme());
  const pick = (mode: ThemeMode, accent: string) => (setTheme(mode, accent), setT({ mode, accent }));
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Darstellung</div>
      <div className="seg">
        {([["dark", "Dunkel"], ["light", "Hell"], ["auto", "Wie Gerät"]] as const).map(([m, l]) => (
          <button key={m} className={t.mode === m ? "on" : ""} onClick={() => pick(m, t.accent)}>{l}</button>
        ))}
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }} role="radiogroup" aria-label="Akzentfarbe">
        {ACCENTS.map((a) => (
          <button key={a.id} role="radio" aria-checked={t.accent === a.id} aria-label={a.name} className={"swatch" + (t.accent === a.id ? " on" : "")}
            style={{ background: document.documentElement.dataset.theme === "light" ? a.light : a.dark }} onClick={() => pick(t.mode, a.id)} />
        ))}
      </div>
      <div className="small muted">Gilt für dieses Gerät.</div>
    </div>
  );
}

/** Eigene Daten als CSV herunterladen. */
export function Export() {
  const files = [["aktivitaeten", "Aktivitäten"], ["kraft", "Kraft-Log"], ["plan", "Plan-Einheiten"], ["gesundheit", "Garmin-Tageswerte"], ["koerper", "Körperwerte"], ["checkin", "Check-ins"], ["rekorde", "Rekorde"]];
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Daten exportieren</div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {files.map(([k, l]) => <a key={k} className="pill" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href={`/api/export/${k}.csv`} download>{l}</a>)}
      </div>
      <div className="small muted">CSV mit Semikolon, öffnet direkt in Excel oder Numbers.</div>
      <BackupLine />
    </div>
  );
}

type BackupInfo =
  | { enabled: false }
  | { enabled: true; count: number; keepDays: number; last: { date: string; rows: number; bytes: number } | null; failed: { date: string; error: string } | null };

/** Stand der nächtlichen Datensicherung der ganzen App. */
function BackupLine() {
  const { data } = useLoad<BackupInfo>("/backup");
  if (!data) return null;
  if (!data.enabled) return <div className="small muted">Datensicherung: noch nicht eingerichtet.</div>;
  const mb = (b: number) => (b / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const when = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  return (
    <div className="small muted">
      {data.last
        ? `🛟 Letzte Sicherung ${when(data.last.date)}: ${data.last.rows.toLocaleString("de-DE")} Zeilen, ${mb(data.last.bytes)} MB. Jede Nacht neu, ${data.keepDays} Tage aufgehoben.`
        : "🛟 Die erste Sicherung läuft heute Nacht."}
      {data.failed && <div className="err">Sicherung vom {when(data.failed.date)} hakt noch: {data.failed.error}</div>}
    </div>
  );
}

/** Apple-Health-Export einlesen. */
export function AppleHealth({ notify }: { notify: Notify }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [years, setYears] = useState(2);
  const run = async (file: File) => {
    setBusy("Starte …");
    try {
      const r = await importAppleHealth(file, years, setBusy);
      notify(`Importiert: ${r.workouts} Trainings, ${r.days} Tage, ${r.body} Körperwerte`);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Apple Health: Export einlesen</div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Für ältere Daten und Trainings der Apple Watch, einmalig oder ab und zu: In der Health-App oben auf dein Profilbild, dann „Alle Gesundheitsdaten exportieren“ und die Datei sichern.
        Danach hier export.zip wählen. Übernommen werden Trainings, Schritte, Ruhepuls, Schlafdauer, Gewicht und Körperfett. Garmin-Werte haben Vorrang, Doppeltes wird übersprungen.
      </div>
      <label className="field">Zeitraum
        <select className="input" value={years} onChange={(e) => setYears(Number(e.target.value))}>
          <option value={1}>letztes Jahr</option><option value={2}>letzte 2 Jahre</option><option value={5}>letzte 5 Jahre</option>
        </select>
      </label>
      <label className={"btn" + (busy ? " ghost" : "")} style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
        {busy ?? "Export wählen (export.zip oder export.xml)"}
        <input type="file" accept=".zip,.xml,application/zip,text/xml" hidden disabled={!!busy} onChange={(e) => e.target.files?.[0] && run(e.target.files[0]).finally(() => (e.target.value = ""))} />
      </label>
    </div>
  );
}
