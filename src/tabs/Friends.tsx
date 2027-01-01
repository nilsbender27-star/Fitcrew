import { useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { block, report } from "./Safety";
import { Loading, TYPE_LABEL, initials, useLoad } from "../util";
import { fmtDuration, fmtHours } from "../../shared/logic";
import { setsLabel, setsOf } from "../../shared/sets";

type Shares = Record<"activities" | "plan" | "garmin" | "sleep" | "strength", boolean>;
type Data = {
  inviteCode: string;
  friends: { id: number; name: string; garmin: boolean; shares: Shares }[];
  incoming: { id: number; name: string }[];
  outgoing: { id: number; name: string }[];
};
const SHARE_LABEL: Record<keyof Shares, string> = { activities: "Aktivitäten", plan: "Plan", strength: "Kraft", garmin: "Garmin-Werte", sleep: "Schlaf" };

export default function Friends({ me, notify }: TabProps) {
  const { data, error, reload, setData } = useLoad<Data>("/friends");
  const [code, setCode] = useState("");
  const [open, setOpen] = useState<{ id: number; view: "shares" | "profile" } | null>(null);
  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      if (msg) notify(msg);
      reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  if (!data) return <Loading error={error} />;

  const share = async () => {
    const text = `Komm in meine FitCrew! Öffne ${location.origin} und gib unter Crew → Freunde meinen Code ein: ${data.inviteCode}`;
    try {
      if (navigator.share) await navigator.share({ title: "FitCrew", text });
      else {
        await navigator.clipboard.writeText(text);
        notify("Einladung kopiert");
      }
    } catch {
      /* abgebrochen */
    }
  };
  const toggleShare = (fid: number, cat: keyof Shares, allowed: boolean) => {
    setData({ ...data, friends: data.friends.map((f) => (f.id === fid ? { ...f, shares: { ...f.shares, [cat]: allowed } } : f)) });
    api(`/friends/${fid}/shares`, { method: "PUT", body: { category: cat, allowed } }).catch((e) => (notify(e.message), reload()));
  };

  return (
    <>
      <div className="card">
        <div className="small muted">Dein Einladungscode</div>
        <div className="row">
          <div className="grow display accent" style={{ fontSize: 28, fontWeight: 700, letterSpacing: 3 }}>{data.inviteCode}</div>
          <button className="btn ghost small" onClick={share}>Teilen</button>
        </div>
        {me.via === "access" && <div className="small muted" style={{ lineHeight: 1.45 }}>
          Deine Freunde brauchen außerdem Zugang zur App. Den gibst du in Cloudflare Access frei (siehe Anleitung im Repo).
        </div>}
      </div>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await api<{ status: string; name: string }>("/friends/request", { body: { code } });
            notify(r.status === "accepted" ? `Du und ${r.name} seid jetzt Freunde` : `Anfrage an ${r.name} gesendet`);
            setCode("");
          });
        }}
      >
        <label className="field">
          Code von einem Freund eingeben
          <input className="input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="z. B. LEA-4F9X" style={{ letterSpacing: 2 }} maxLength={20} required />
        </label>
        <button className="btn">Anfrage senden</button>
        {data.outgoing.map((o) => (
          <div key={o.id} className="row small muted">
            <span className="grow">Anfrage an {o.name} wartet auf Bestätigung</span>
            <button type="button" className="btn ghost small" onClick={() => run(() => api(`/friends/${o.id}`, { method: "DELETE" }))}>Zurückziehen</button>
          </div>
        ))}
      </form>
      {data.incoming.length > 0 && <div className="section">Anfragen</div>}
      {data.incoming.map((r) => (
        <div key={r.id} className="card hl" style={{ flexDirection: "row", alignItems: "center", padding: "12px 14px" }}>
          <div className="avatar">{initials(r.name)}</div>
          <div className="grow" style={{ fontWeight: 600 }}>{r.name}</div>
          <button className="btn small" onClick={() => run(() => api(`/friends/${r.id}/accept`, { body: {} }), `${r.name} ist jetzt in deiner Crew`)}>Annehmen</button>
          <button className="btn danger small" aria-label="Anfrage ablehnen" onClick={() => run(() => api(`/friends/${r.id}`, { method: "DELETE" }))}>×</button>
          <button className="btn ghost small" onClick={() => block(r.id, r.name, notify, reload)}>Blockieren</button>
        </div>
      ))}
      <div className="section">Deine Crew · {data.friends.length}</div>
      {data.friends.length === 0 && <div className="empty">Noch niemand dabei. Teile deinen Code mit deinen Freunden.</div>}
      {data.friends.map((f) => {
        const isOpen = open?.id === f.id;
        return (
          <div key={f.id} className="card" style={{ padding: "12px 14px" }}>
            <div className="row">
              <div className="avatar">{initials(f.name)}</div>
              <div className="grow">
                <div style={{ fontWeight: 600, fontSize: 15 }}>{f.name}</div>
                <div className="small muted">{f.garmin ? "Garmin verbunden" : "ohne Garmin"}</div>
              </div>
              <button className={"btn small " + (isOpen && open.view === "profile" ? "" : "ghost")} onClick={() => setOpen(isOpen && open.view === "profile" ? null : { id: f.id, view: "profile" })}>Profil</button>
              <button className={"btn small " + (isOpen && open.view === "shares" ? "" : "ghost")} onClick={() => setOpen(isOpen && open.view === "shares" ? null : { id: f.id, view: "shares" })}>Freigaben</button>
            </div>
            {isOpen && open.view === "shares" && (
              <>
                <div className="small muted">Was {f.name} von dir sieht</div>
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {(Object.keys(SHARE_LABEL) as (keyof Shares)[]).map((cat) => (
                    <button key={cat} className={"pill" + (f.shares[cat] ? " on" : "")} aria-pressed={f.shares[cat]} onClick={() => toggleShare(f.id, cat, !f.shares[cat])}>
                      {SHARE_LABEL[cat]}
                    </button>
                  ))}
                </div>
                <button className="btn danger small" onClick={() => confirm(`${f.name} aus deiner Crew entfernen?`) && run(() => api(`/friends/${f.id}`, { method: "DELETE" }))}>
                  Aus der Crew entfernen
                </button>
                <div className="grid2">
                  <button className="btn ghost small" onClick={() => report("user", f.id, notify)}>Melden</button>
                  <button className="btn danger small" onClick={() => block(f.id, f.name, notify, reload)}>Blockieren</button>
                </div>
              </>
            )}
            {isOpen && open.view === "profile" && <FriendProfile id={f.id} />}
          </div>
        );
      })}
    </>
  );
}

type Profile = {
  name: string;
  visible: Shares;
  stats?: { yearKm: number; yearCount: number; streak: number };
  best?: { label: string; seconds: number }[];
  badges?: { id: string; name: string; earned: boolean }[];
  health?: { recovery: { score: number | null; label: string } | null; latest: Record<string, number | string | null> | null };
  sessions?: { id: number; date: string; kind: string; title: string; done: number }[];
  exercises?: { date: string; name: string; sets: number; reps: number; weight_kg: number; set_detail?: string | null }[];
};

function FriendProfile({ id }: { id: number }) {
  const { data, error } = useLoad<Profile>(`/users/${id}`);
  if (!data) return <Loading error={error} />;
  const l = data.health?.latest;
  const hidden = (Object.keys(SHARE_LABEL) as (keyof Shares)[]).filter((k) => !data.visible[k]).map((k) => SHARE_LABEL[k]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4 }}>
      {data.stats && (
        <div className="grid3">
          <div><div className="label">Dieses Jahr</div><div className="value">{data.stats.yearKm.toLocaleString("de-DE")} km</div></div>
          <div><div className="label">Aktivitäten</div><div className="value">{data.stats.yearCount}</div></div>
          <div><div className="label">Serie</div><div className="value">{data.stats.streak} Tage</div></div>
        </div>
      )}
      {data.health && l && (
        <div className="grid3">
          {data.health.recovery?.score != null && <div><div className="label">Erholung</div><div className="value">{data.health.recovery.score}</div></div>}
          {l.sleep_s != null && <div><div className="label">Schlaf</div><div className="value">{fmtHours(Number(l.sleep_s))}</div></div>}
          {l.body_battery_high != null && <div><div className="label">Body Battery</div><div className="value">{l.body_battery_high}</div></div>}
        </div>
      )}
      {data.best && data.best.length > 0 && (
        <div className="small">{data.best.map((b) => `${b.label} ${fmtDuration(b.seconds)}`).join(" · ")}</div>
      )}
      {data.sessions && data.sessions.length > 0 && (
        <div className="small" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div className="label">Plan diese Woche</div>
          {data.sessions.map((s) => (
            <div key={s.id} className="between">
              <span>{new Date(s.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short" })} {s.title} <span className="muted">({TYPE_LABEL[s.kind] ?? s.kind})</span></span>
              <span style={{ color: s.done ? "var(--green)" : "var(--muted)" }}>{s.done ? "erledigt" : "offen"}</span>
            </div>
          ))}
        </div>
      )}
      {data.exercises && data.exercises.length > 0 && (
        <div className="small">
          <div className="label">Kraft zuletzt</div>
          {data.exercises.slice(0, 5).map((e, i) => <div key={i}>{e.name}: {setsLabel(setsOf(e))}</div>)}
        </div>
      )}
      {data.badges && <div className="small muted">{data.badges.filter((b) => b.earned).length} von {data.badges.length} Abzeichen</div>}
      {hidden.length > 0 && <div className="small muted">Nicht freigegeben: {hidden.join(", ")}</div>}
    </div>
  );
}
