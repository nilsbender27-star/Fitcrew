import { useState } from "react";
import { api } from "../api";
import { useLoad } from "../util";

// Eigene und gemeinsame Kalender: Auswahl, was angezeigt wird, Einladungen annehmen,
// neue Kalender anlegen und Leute gezielt einladen.

type Notify = (m: string) => void;
type Member = { id: number; name: string; status: "invited" | "member"; me: boolean };
export type SharedCal = { id: number; name: string; owner: boolean; ownerId: number; ownerName: string; members: Member[] };
export type Calendars = {
  calendars: SharedCal[];
  invitations: { id: number; name: string; from: string; members: string[] }[];
  friends: { id: number; name: string }[];
};

const KEY = "fitcrew-cal";

/** Kalender laden und merken, welcher angezeigt wird: "all", "me" oder eine Kalender-ID. */
export function useCalendars() {
  const { data, reload } = useLoad<Calendars>("/calendars");
  const [picked, setPicked] = useState(() => localStorage.getItem(KEY) ?? "all");
  // Gibt es den gemerkten Kalender nicht mehr, wird alles angezeigt
  const cal = picked === "all" || picked === "me" || !data || data.calendars.some((c) => String(c.id) === picked) ? picked : "all";
  const pick = (v: string) => (setPicked(v), localStorage.setItem(KEY, v));
  return { data, reload, cal, pick };
}

export function CalendarBar({ cals, notify }: { cals: ReturnType<typeof useCalendars>; notify: Notify }) {
  const { data, reload, cal, pick } = cals;
  const [panel, setPanel] = useState<"new" | "manage" | null>(null);
  if (!data) return null;
  const run = async (fn: () => Promise<unknown>, msg: string, after?: () => void) => {
    try {
      await fn();
      notify(msg);
      after?.();
      reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const current = data.calendars.find((c) => String(c.id) === cal);

  return (
    <>
      {data.invitations.map((inv) => (
        <div key={inv.id} className="card hl" style={{ gap: 8 }}>
          <div style={{ fontWeight: 600 }}>{inv.from} lädt dich in den Kalender „{inv.name}“ ein</div>
          <div className="small muted">
            {inv.members.length ? `Dabei: ${inv.members.join(", ")}. ` : ""}Nimmst du an, seht ihr gegenseitig alle Termine in diesem Kalender.
          </div>
          <div className="grid2">
            <button className="btn ghost" onClick={() => run(() => api(`/calendars/${inv.id}/members/me`, { method: "DELETE" }), "Einladung abgelehnt")}>Nein danke</button>
            <button className="btn" onClick={() => run(() => api(`/calendars/${inv.id}/accept`, { body: {} }), `Du bist jetzt in „${inv.name}“`, () => pick(String(inv.id)))}>Let’s go</button>
          </div>
        </div>
      ))}

      <div className="row" style={{ flexWrap: "wrap", gap: 6 }} role="group" aria-label="Welcher Kalender">
        <button className={"pill" + (cal === "all" ? " on" : "")} onClick={() => (pick("all"), setPanel(null))}>Alle</button>
        <button className={"pill" + (cal === "me" ? " on" : "")} onClick={() => (pick("me"), setPanel(null))}>Mein Kalender</button>
        {data.calendars.map((c) => (
          <button key={c.id} className={"pill" + (cal === String(c.id) ? " on" : "")} onClick={() => (pick(String(c.id)), setPanel(null))}>📅 {c.name}</button>
        ))}
        <button className={"pill" + (panel === "new" ? " on-soft" : "")} onClick={() => setPanel(panel === "new" ? null : "new")}>+ Gemeinsamer Kalender</button>
        {current && <button className={"pill" + (panel === "manage" ? " on-soft" : "")} onClick={() => setPanel(panel === "manage" ? null : "manage")}>Leute</button>}
      </div>

      {panel === "new" && (
        <NewCalendar friends={data.friends} notify={notify} onDone={(id) => (setPanel(null), reload(), id && pick(String(id)))} />
      )}
      {panel === "manage" && current && <ManageCalendar cal={current} friends={data.friends} run={run} onGone={() => (setPanel(null), pick("all"))} />}
    </>
  );
}

function PeoplePicker({ friends, picked, setPicked, code, setCode }: {
  friends: { id: number; name: string }[]; picked: number[]; setPicked: (v: number[]) => void; code: string; setCode: (v: string) => void;
}) {
  return (
    <>
      {friends.length > 0 && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {friends.map((fr) => (
            <button type="button" key={fr.id} className={"pill" + (picked.includes(fr.id) ? " on" : "")}
              onClick={() => setPicked(picked.includes(fr.id) ? picked.filter((x) => x !== fr.id) : [...picked, fr.id])}>{fr.name}</button>
          ))}
        </div>
      )}
      <label className="field">{friends.length ? "Oder per Einladungscode" : "Einladungscode der Person"}
        <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="steht bei ihr unter Crew → Freunde" maxLength={20} autoCapitalize="characters" />
      </label>
    </>
  );
}

function NewCalendar({ friends, notify, onDone }: { friends: { id: number; name: string }[]; notify: Notify; onDone: (id?: number) => void }) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [code, setCode] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ id: number }>("/calendars", { body: { name: name.trim(), inviteIds: picked, code: code.trim() || undefined } });
      notify(picked.length || code.trim() ? "Kalender angelegt, Einladungen sind raus" : "Kalender angelegt");
      onDone(r.id);
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Neuer gemeinsamer Kalender</div>
      <label className="field">Name<input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Nils & Alma" maxLength={60} /></label>
      <div className="label">Wen einladen?</div>
      <PeoplePicker friends={friends} picked={picked} setPicked={setPicked} code={code} setCode={setCode} />
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Wer eingeladen ist, bekommt eine Mitteilung und sieht die Einladung oben im Kalender. Erst wenn er annimmt, seht ihr gegenseitig die Termine in diesem Kalender. Dein eigener Kalender bleibt privat.
      </div>
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={() => onDone()}>Abbrechen</button>
        <button className="btn">Anlegen</button>
      </div>
    </form>
  );
}

function ManageCalendar({ cal, friends, run, onGone }: {
  cal: SharedCal; friends: { id: number; name: string }[];
  run: (fn: () => Promise<unknown>, msg: string, after?: () => void) => Promise<void>; onGone: () => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const [code, setCode] = useState("");
  const free = friends.filter((f) => !cal.members.some((m) => m.id === f.id));
  return (
    <div className="card hl" style={{ gap: 8 }}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>📅 {cal.name}</div>
      {cal.members.map((m) => (
        <div key={m.id} className="between" style={{ alignItems: "center" }}>
          <div>
            {m.me ? "Ich" : m.name}
            <span className="small muted">{m.id === cal.ownerId ? " · hat ihn angelegt" : ""}{m.status === "invited" ? " · eingeladen, noch nicht angenommen" : ""}</span>
          </div>
          {cal.owner && !m.me && (
            <button className="btn ghost small" onClick={() => confirm(`${m.name} aus „${cal.name}“ entfernen?`) && run(() => api(`/calendars/${cal.id}/members/${m.id}`, { method: "DELETE" }), m.status === "invited" ? "Einladung zurückgezogen" : "Entfernt")}>
              {m.status === "invited" ? "Zurückziehen" : "Entfernen"}
            </button>
          )}
        </div>
      ))}
      {cal.owner ? (
        <>
          <div className="label">Noch jemanden einladen</div>
          <PeoplePicker friends={free} picked={picked} setPicked={setPicked} code={code} setCode={setCode} />
          <button className="btn" disabled={!picked.length && !code.trim()}
            onClick={() => run(() => api(`/calendars/${cal.id}/invite`, { body: { inviteIds: picked, code: code.trim() || undefined } }), "Einladung ist raus", () => (setPicked([]), setCode("")))}>
            Einladen
          </button>
          <button className="btn danger small" onClick={() => confirm(`„${cal.name}“ für alle löschen? Eure Termine bleiben jeweils im eigenen Kalender.`) && run(() => api(`/calendars/${cal.id}`, { method: "DELETE" }), "Kalender gelöscht", onGone)}>
            Kalender löschen
          </button>
        </>
      ) : (
        <>
          <div className="small muted">Neue Leute lädt {cal.ownerName} ein.</div>
          <button className="btn ghost small" onClick={() => confirm(`„${cal.name}“ verlassen? Deine Termine darin kommen in deinen eigenen Kalender.`) && run(() => api(`/calendars/${cal.id}/members/me`, { method: "DELETE" }), "Kalender verlassen", onGone)}>
            Kalender verlassen
          </button>
        </>
      )}
    </div>
  );
}
