import { useEffect, useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { AppleHealth, Appearance, Export, Goals, Reminders } from "./ProfileExtras";
import { HealthShortcutCard, NativeHealthCard, StravaCard } from "./Sources";
import { currentSubscription, disablePush, enablePush, isIos, isStandalone, pushSupported } from "../pwa";
import { disableNativePush, enableNativePush, isNativeApp, nativePushOn } from "../native";
import { Account, Blocked, DeleteAccount, Reports } from "./Safety";

function Notifications({ notify }: { notify: (msg: string) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (isNativeApp()) return setOn(nativePushOn());
    currentSubscription().then((s) => setOn(!!s && Notification.permission === "granted"), () => setOn(false));
  }, []);
  const native = isNativeApp();
  const needsInstall = !native && isIos() && !isStandalone();
  const toggle = async () => {
    setBusy(true);
    try {
      if (on) {
        await (native ? disableNativePush() : disablePush());
        setOn(false);
        notify("Mitteilungen aus");
      } else {
        await (native ? enableNativePush() : enablePush());
        setOn(true);
        notify("Mitteilungen an");
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setBusy(true);
    try {
      await api("/push/test", { body: {} });
      notify("Test geschickt");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <div className="between" style={{ alignItems: "center" }}>
        <div style={{ fontWeight: 600 }}>Mitteilungen</div>
        {!needsInstall && (native || pushSupported()) && (
          <button className={"switch" + (on ? " on" : "")} role="switch" aria-checked={!!on} aria-label="Mitteilungen" disabled={busy || on === null} onClick={toggle} />
        )}
      </div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        {needsInstall
          ? "Auf dem iPhone gehen Mitteilungen nur, wenn FitCrew auf dem Home-Bildschirm liegt: in Safari Teilen → Zum Home-Bildschirm, dann von dort öffnen."
          : !native && !pushSupported()
            ? "Dieser Browser kann keine Mitteilungen."
            : "Bei Kudos, Kommentaren, Freundschaftsanfragen, Einladungen, neuen Rekorden und Trainings-Erinnerungen. Gilt nur für dieses Gerät."}
      </div>
      {on && <button className="btn ghost small" disabled={busy} onClick={test}>Test-Mitteilung schicken</button>}
    </div>
  );
}

export default function Profile({ me, notify, reloadMe }: TabProps) {
  const [name, setName] = useState(me.name);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const backfill = async () => {
    setBusy(true);
    let acts = 0;
    let days = 0;
    try {
      let cursor: number | string | null = 0;
      do {
        setProgress(`Aktivitäten: ${acts} geholt …`);
        const r: { imported: number; next: number | null } = await api("/me/garmin/backfill", { body: { kind: "activities", cursor } });
        acts += r.imported;
        cursor = r.next;
      } while (cursor !== null);
      cursor = null;
      do {
        setProgress(`${acts} Aktivitäten geholt. Schlaf und Tageswerte: ${days} Tage …`);
        const r: { imported: number; next: string | null } = await api("/me/garmin/backfill", { body: { kind: "days", cursor } });
        days += r.imported;
        cursor = r.next;
      } while (cursor !== null);
      notify(`Fertig: ${acts} Aktivitäten und ${days} Tage Schlaf und Werte`);
      reloadMe();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setProgress(null);
      setBusy(false);
    }
  };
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
  // Von der Startseite aus direkt zu den Zielen springen
  useEffect(() => {
    const jump = sessionStorage.getItem("fitcrew-profile-jump");
    if (!jump) return;
    sessionStorage.removeItem("fitcrew-profile-jump");
    requestAnimationFrame(() => document.getElementById(jump)?.scrollIntoView({ block: "start" }));
  }, []);
  const g = me.garmin;
  return (
    <>
      <form className="card" onSubmit={(e) => (e.preventDefault(), run(() => api("/me", { method: "PATCH", body: { name } }), "Name gespeichert"))}>
        <label className="field">Dein Name (sehen deine Freunde)<input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
        <div className="small muted">Angemeldet als {me.email}</div>
        <button className="btn ghost" disabled={busy || name.trim() === me.name}>Speichern</button>
      </form>

      <div className="section">App</div>
      <Notifications notify={notify} />
      <Reminders notify={notify} />
      <div id="goals" style={{ scrollMarginTop: 80 }}><Goals notify={notify} /></div>
      <Appearance />

      <div className="section">Datenquellen</div>
      {g.available && <div className="card">
        <div className="between">
          <div style={{ fontWeight: 600 }}>Garmin Connect</div>
          <div className="small" style={{ fontWeight: 600, color: g.connected ? (g.lastError ? "var(--orange)" : "var(--green)") : "var(--muted)" }}>
            {g.connected ? (g.lastError ? "Fehler" : "verbunden") : "nicht verbunden"}
          </div>
        </div>
        {g.connected ? (
          <>
            <div className="small muted">
              Hauptquelle für Aktivitäten, Schlaf, HRV und Body Battery. Wird stündlich abgeholt.
              {g.lastSync && ` Letzter Sync: ${new Date(g.lastSync + "Z").toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}.`}
            </div>
            {g.lastError && <div className="err">{g.lastError}</div>}
            <div className="grid2">
              <button className="btn ghost" disabled={busy} onClick={() => run(() => api("/me/garmin/sync", { body: {} }), "Garmin synchronisiert")}>Jetzt syncen</button>
              <button className="btn danger" disabled={busy} onClick={() => confirm("Garmin trennen? Deine bisherigen Daten bleiben.") && run(() => api("/me/garmin", { method: "DELETE" }), "Garmin getrennt")}>Trennen</button>
            </div>
            <button className="btn ghost" disabled={busy} onClick={backfill}>Ältere Daten holen</button>
            <div className="small muted">
              {progress ?? "Holt deine Aktivitäten der letzten 2 Jahre und Schlaf, HRV und Body Battery der letzten 90 Tage. Dauert ein bis zwei Minuten, lass die App so lange offen."}
            </div>
          </>
        ) : null}
        <form
          style={{ display: "flex", flexDirection: "column", gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await api<{ sync: { error?: string } }>("/me/garmin", { method: "PUT", body: { apiKey: key.trim() } });
              setKey("");
              if (r.sync?.error) throw new Error("Verbunden, aber der erste Sync ging schief: " + r.sync.error);
            }, "Garmin verbunden");
          }}
        >
          <div className="small muted" style={{ lineHeight: 1.45 }}>
            {g.connected ? "Neuen Schlüssel eintragen, wenn der alte abläuft:" : "So geht's:"} In Garmin Connect unter Einstellungen den persönlichen API-Schlüssel (Personal API Key) erzeugen,
            Laufzeit wählen und den Schlüssel hier einfügen. Er wird verschlüsselt gespeichert.
          </div>
          <label className="field">Persönlicher Garmin-API-Schlüssel
            <input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required />
          </label>
          <button className="btn" disabled={busy || !key.trim()}>{busy ? "Prüfe …" : g.connected ? "Schlüssel ersetzen" : "Garmin verbinden"}</button>
        </form>
      </div>}
      <div className="card">
        <div className="between"><div style={{ fontWeight: 600 }}>Datei-Upload</div><div className="small muted">immer möglich</div></div>
        <div className="small muted" style={{ lineHeight: 1.45 }}>
          .fit oder .gpx von jeder Uhr oder App hochladen, im Feed über „Aktivität hochladen“. Das ist der Weg für Freunde ohne Garmin.
        </div>
      </div>
      <StravaCard me={me} notify={notify} reloadMe={reloadMe} />
      {isNativeApp() ? <NativeHealthCard notify={notify} reloadMe={reloadMe} /> : <HealthShortcutCard me={me} notify={notify} reloadMe={reloadMe} />}
      <AppleHealth notify={notify} />
      <Export notify={notify} />

      <div className="section">Konto</div>
      {me.admin && <Reports notify={notify} />}
      <Blocked notify={notify} />
      <Account me={me} notify={notify} />
      <DeleteAccount via={me.via} notify={notify} />
    </>
  );
}
