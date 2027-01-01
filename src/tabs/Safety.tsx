import { useState } from "react";
import { api } from "../api";
import { disableNativePush, isNativeApp } from "../native";
import { disablePush } from "../pwa";
import { useLoad } from "../util";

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

export function DeleteAccount({ notify }: { notify: Notify }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await (isNativeApp() ? disableNativePush() : disablePush()).catch(() => {});
      await api("/me", { method: "DELETE", body: { confirm: text.trim() } });
    } catch (e) {
      notify((e as Error).message);
      setBusy(false);
      return;
    }
    localStorage.clear();
    sessionStorage.clear();
    if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
    // Abmelden, sonst legt der nächste Aufruf gleich wieder ein leeres Konto an
    location.replace("/cdn-cgi/access/logout");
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
