import { useState } from "react";
import type { Me } from "../App";
import { api } from "../api";
import { disableNativePush, isNativeApp } from "../native";
import { disablePush } from "../pwa";
import { useLoad } from "../util";
import { AppleButton } from "./Login";

type Notify = (m: string) => void;

/** Inhalt oder Person melden, mit optionalem Grund. */
export async function report(kind: "comment" | "activity" | "user", id: number, notify: Notify) {
  const reason = prompt("Was stimmt damit nicht? (optional)");
  if (reason === null) return;
  try {
    await api("/reports", { body: { kind, id, reason: reason.trim() || null } });
    notify("Danke, die Meldung ist angekommen");
  } catch (e) {
    notify((e as Error).message);
  }
}

export async function block(id: number, name: string, notify: Notify, after: () => void) {
  if (!confirm(`${name} blockieren? Ihr seid dann nicht mehr befreundet, und ihr könnt euch keine Anfragen und Einladungen mehr schicken.`)) return;
  try {
    await api(`/blocks/${id}`, { body: {} });
    notify(`${name} ist blockiert`);
    after();
  } catch (e) {
    notify((e as Error).message);
  }
}

type Report = { id: number; kind: string; content: string; reason: string | null; target: string; reporter: string };
const KIND: Record<string, string> = { comment: "Kommentar", activity: "Aktivität", user: "Person" };

/** Nur für den Betreiber (ADMIN_EMAIL): offene Meldungen prüfen. */
export function Reports({ notify }: { notify: Notify }) {
  const { data, reload } = useLoad<{ reports: Report[] }>("/reports");
  const resolve = async (r: Report, remove: boolean) => {
    if (remove && !confirm(`${KIND[r.kind]} endgültig löschen?`)) return;
    try {
      await api(`/reports/${r.id}/resolve`, { body: { remove } });
      reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  if (!data) return null;
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Gemeldete Inhalte</div>
      {data.reports.length === 0 && <div className="small muted">Keine offenen Meldungen.</div>}
      {data.reports.map((r) => (
        <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="small"><b>{KIND[r.kind]} von {r.target}:</b> „{r.content}“</div>
          <div className="small muted">Gemeldet von {r.reporter}{r.reason ? `: ${r.reason}` : ""}</div>
          <div className="row" style={{ gap: 6 }}>
            {r.kind !== "user" && <button className="btn danger small" onClick={() => resolve(r, true)}>Löschen</button>}
            <button className="btn ghost small" onClick={() => resolve(r, false)}>Erledigt</button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Blocked({ notify }: { notify: Notify }) {
  const { data, reload } = useLoad<{ blocked: { id: number; name: string }[] }>("/blocks");
  if (!data?.blocked.length) return null;
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Blockierte Personen</div>
      {data.blocked.map((p) => (
        <div key={p.id} className="between">
          <span>{p.name}</span>
          <button className="btn ghost small" onClick={() => api(`/blocks/${p.id}`, { method: "DELETE" }).then(reload, (e) => notify(e.message))}>Freigeben</button>
        </div>
      ))}
    </div>
  );
}

/** Alles auf diesem Gerät löschen und abmelden. */
async function leave(via: Me["via"]) {
  localStorage.clear();
  sessionStorage.clear();
  if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
  // Bei Cloudflare Access dort abmelden, sonst legt der nächste Aufruf gleich wieder ein leeres Konto an
  location.replace(via === "access" ? "/cdn-cgi/access/logout" : "/");
}

const pushOff = () => (isNativeApp() ? disableNativePush() : disablePush()).catch(() => {});

/** Apple verknüpfen, abmelden und die Pflichtseiten. */
export function Account({ me, notify }: { me: Me; notify: Notify }) {
  const logout = async () => {
    try {
      await pushOff();
      await api("/auth/logout", { body: {} });
      await leave(me.via);
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <div className="card">
      {me.apple.available && (me.apple.linked
        ? <div className="between"><div style={{ fontWeight: 600 }}>Mit Apple anmelden</div><div className="small" style={{ fontWeight: 600, color: "var(--green)" }}>verknüpft</div></div>
        : <>
            <div className="small muted" style={{ lineHeight: 1.45 }}>Verknüpf dein Konto mit Apple, dann kommst du auch ohne E-Mail-Code rein und behältst alle Daten.</div>
            <AppleButton label="Mit Apple verknüpfen" href="/api/auth/apple/start?link=1" />
          </>)}
      <button className="btn ghost" onClick={logout}>Abmelden</button>
      <div className="small muted"><a href="/datenschutz" className="muted">Datenschutz</a> · <a href="/support" className="muted">Hilfe und Kontakt</a></div>
    </div>
  );
}

export function DeleteAccount({ via, notify }: { via: Me["via"]; notify: Notify }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await pushOff();
      await api("/me", { method: "DELETE", body: { confirm: text.trim() } });
    } catch (e) {
      notify((e as Error).message);
      setBusy(false);
      return;
    }
    await leave(via);
  };
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>Konto löschen</div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Löscht dein Konto mit allen Trainings, Plänen, Gesundheitswerten, Fotos und Kommentaren. Auch Kalender und Challenges, die du angelegt hast, verschwinden für alle. Das lässt sich nicht rückgängig machen.
      </div>
      {open ? (
        <>
          <label className="field">Zum Bestätigen LÖSCHEN eintippen
            <input className="input" value={text} onChange={(e) => setText(e.target.value)} autoCapitalize="characters" autoComplete="off" />
          </label>
          <div className="grid2">
            <button className="btn ghost" disabled={busy} onClick={() => (setOpen(false), setText(""))}>Abbrechen</button>
            <button className="btn danger" disabled={busy || text.trim() !== "LÖSCHEN"} onClick={remove}>Endgültig löschen</button>
          </div>
        </>
      ) : (
        <button className="btn danger" onClick={() => setOpen(true)}>Konto löschen …</button>
      )}
    </div>
  );
}
