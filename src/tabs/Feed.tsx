import { useRef, useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { parseFile } from "../upload";
import { block, report } from "./Safety";
import { Loading, TYPE_LABEL, initials, km, relTime, useLoad } from "../util";
import { fmtDuration, fmtPace } from "../../shared/logic";

type Activity = {
  id: number; user: { id: number; name: string }; mine: boolean; source: string; type: string; title: string; device: string | null; ownerOnly?: boolean; stravaUrl?: string | null;
  startTime: string; durationS: number | null; distanceM: number | null; elevationM: number | null; avgHr: number | null;
  route: [number, number][] | null;
  reactions: { kind: string; count: number; mine: boolean }[];
  comments: { id: number; userId: number; name: string; mine: boolean; text: string }[];
};
type FeedData = {
  recap: { from: string; to: string; totalKm: number; count: number; topKm: { name: string; km: number } | null; topHm: { name: string; hm: number } | null } | null;
  activities: Activity[];
  more?: boolean;
};

const REACTION_LABEL: Record<string, string> = { kudos: "Kudos", strong: "Stark", respect: "Respekt" };

export default function Feed({ notify, me, go }: TabProps) {
  const [limit, setLimit] = useState(20);
  const { data, error, reload } = useLoad<FeedData>(`/feed?limit=${limit}`);
  const [adding, setAdding] = useState(false);
  if (!data) return <Loading error={error} />;
  return (
    <>
      {data.recap && (
        <div className="card hl">
          <div className="small accent" style={{ fontWeight: 600 }}>Wochenrückblick</div>
          <div className="title">Die Crew hat {data.recap.totalKm} km geschafft</div>
          <div className="small muted" style={{ lineHeight: 1.45 }}>
            {data.recap.count} Aktivitäten letzte Woche.
            {data.recap.topKm && ` ${data.recap.topKm.name} hat mit ${data.recap.topKm.km} km die meisten Kilometer.`}
            {data.recap.topHm && ` ${data.recap.topHm.name} sammelt mit ${data.recap.topHm.hm} hm die meisten Höhenmeter.`}
          </div>
        </div>
      )}
      {adding ? (
        <AddActivity onDone={() => (setAdding(false), reload())} onCancel={() => setAdding(false)} notify={notify} />
      ) : (
        <button className="btn ghost" onClick={() => setAdding(true)}>+ Aktivität hochladen oder eintragen</button>
      )}
      {data.activities.length === 0 && (
        <div className="empty">
          Noch keine Aktivitäten.{" "}
          {!me.garmin.connected && me.garmin.available && (
            <>
              <button className="btn small" style={{ marginTop: 10 }} onClick={() => go("profile")}>Garmin verbinden</button>
              <br />
            </>
          )}
          Oder lade eine .fit- oder .gpx-Datei hoch.
        </div>
      )}
      {data.activities.map((a) => (
        <ActivityCard key={a.id} a={a} reload={reload} notify={notify} />
      ))}
      {data.more && limit < 200 && (
        <button className="btn ghost" onClick={() => setLimit((l) => Math.min(l + 20, 200))}>Ältere Aktivitäten laden</button>
      )}
    </>
  );
}

function RouteSvg({ route }: { route: [number, number][] }) {
  const lats = route.map((p) => p[0]), lons = route.map((p) => p[1]);
  const [minLa, maxLa, minLo, maxLo] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const midLat = ((minLa + maxLa) / 2) * (Math.PI / 180);
  const w = (maxLo - minLo) * Math.cos(midLat) || 1e-6, h = maxLa - minLa || 1e-6;
  const W = 320, H = 120, pad = 10;
  const scale = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h);
  const ox = (W - w * scale) / 2, oy = (H - h * scale) / 2;
  const d = route
    .map(([la, lo], i) => `${i ? "L" : "M"}${(ox + (lo - minLo) * Math.cos(midLat) * scale).toFixed(1)} ${(oy + (maxLa - la) * scale).toFixed(1)}`)
    .join(" ");
  return (
    <svg className="route" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Streckenverlauf">
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ActivityCard({ a, reload, notify }: { a: Activity; reload: () => void; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const isRide = a.type === "ride";
  const speed = a.durationS && a.distanceM ? ((a.distanceM / a.durationS) * 3.6).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " km/h" : "–";
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <article className="card">
      <div className="row">
        <div className="avatar">{initials(a.user.name)}</div>
        <div className="grow">
          <div style={{ fontWeight: 600, fontSize: 15 }}>{a.mine ? `${a.user.name} (du)` : a.user.name}</div>
          <div className="small muted">
            {relTime(a.startTime)}
            {a.device ? ` · ${a.device}` : ""}
            {a.source === "garmin" ? " · Garmin" : a.source === "upload" && !a.stravaUrl ? " · Upload" : ""}
            {a.ownerOnly ? " · nur für dich" : ""}
          </div>
        </div>
        <span className="tag">{TYPE_LABEL[a.type] ?? a.type}</span>
      </div>
      <div className="title" style={{ fontWeight: 500 }}>{a.title}</div>
      {a.route && a.route.length > 1 && <RouteSvg route={a.route} />}
      {a.stravaUrl && <a className="small" style={{ color: "#FC5200", fontWeight: 600 }} href={a.stravaUrl} target="_blank" rel="noreferrer">Auf Strava ansehen</a>}
      <div className="grid3">
        <div><div className="label">Distanz</div><div className="value">{km(a.distanceM)}</div></div>
        <div>
          <div className="label">{isRide ? "Tempo" : a.distanceM ? "Pace" : "Dauer"}</div>
          <div className="value">{isRide ? speed : a.distanceM && a.durationS ? fmtPace(a.durationS, a.distanceM) : a.durationS ? fmtDuration(a.durationS) : "–"}</div>
        </div>
        <div><div className="label">{a.avgHr ? "Ø Puls" : "Höhenmeter"}</div><div className="value">{a.avgHr ?? (a.elevationM != null ? Math.round(a.elevationM) : "–")}</div></div>
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {a.reactions.map((r) => (
          <button key={r.kind} className={"pill" + (r.mine ? " on" : "")} onClick={() => act(() => api(`/activities/${a.id}/reactions`, { body: { kind: r.kind } }))}>
            {REACTION_LABEL[r.kind]} {r.count || ""}
          </button>
        ))}
      </div>
      <button className="btn ghost" onClick={() => setOpen(!open)}>
        {open ? "Kommentare ausblenden" : a.comments.length ? `${a.comments.length} ${a.comments.length === 1 ? "Kommentar" : "Kommentare"}` : "Kommentieren"}
      </button>
      {open && (
        <>
          {a.comments.map((c) => (
            <div key={c.id} className="comment row">
              <div className="grow"><b>{c.name}</b> <span style={{ color: "#c9cdd4" }}>{c.text}</span></div>
              {c.mine && <button className="btn danger small" aria-label="Kommentar löschen" onClick={() => act(() => api(`/comments/${c.id}`, { method: "DELETE" }))}>×</button>}
              {!c.mine && <button className="linkbtn small muted" onClick={() => report("comment", c.id, notify)}>Melden</button>}
              {!c.mine && <button className="linkbtn small muted" onClick={() => block(c.userId, c.name, notify, reload)}>Blockieren</button>}
            </div>
          ))}
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              act(() => api(`/activities/${a.id}/comments`, { body: { text } })).then(() => setText(""));
            }}
          >
            <label className="field grow">
              Kommentar schreiben
              <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Sag was Nettes …" maxLength={500} />
            </label>
            <button className="btn" style={{ alignSelf: "flex-end" }}>Senden</button>
          </form>
          {!a.mine && <button className="linkbtn small muted" style={{ alignSelf: "flex-start" }} onClick={() => report("activity", a.id, notify)}>Aktivität melden</button>}
          {a.mine && (
            <button className="btn danger small" onClick={() => confirm("Aktivität wirklich löschen?") && act(() => api(`/activities/${a.id}`, { method: "DELETE" }))}>
              Aktivität löschen
            </button>
          )}
        </>
      )}
    </article>
  );
}

function AddActivity({ onDone, onCancel, notify }: { onDone: () => void; onCancel: () => void; notify: (m: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [f, setF] = useState({ type: "run", title: "", start: now, km: "", min: "", hm: "", hr: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const p = await parseFile(file);
      await api("/activities", { body: { ...p, source: "upload" } });
      notify("Aktivität hochgeladen");
      onDone();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const n = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : null);
      await api("/activities", {
        body: {
          type: f.type, title: f.title.trim() || TYPE_LABEL[f.type], startTime: new Date(f.start).toISOString(),
          distanceM: n(f.km) != null ? n(f.km)! * 1000 : null, durationS: n(f.min) != null ? n(f.min)! * 60 : null,
          elevationM: n(f.hm), avgHr: n(f.hr),
        },
      });
      onDone();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600 }}>Aktivität hinzufügen</div>
      <input ref={fileRef} type="file" accept=".fit,.gpx" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>.fit- oder .gpx-Datei wählen</button>
      <div className="small muted">Oder von Hand eintragen:</div>
      <div className="grid2">
        <label className="field">Art
          <select className="input" value={f.type} onChange={set("type")}>
            {["run", "ride", "swim", "strength", "walk", "hike", "other"].map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="field">Start<input className="input" type="datetime-local" value={f.start} onChange={set("start")} required /></label>
      </div>
      <label className="field">Titel<input className="input" value={f.title} onChange={set("title")} placeholder="z. B. Abendrunde" maxLength={120} /></label>
      <div className="grid2">
        <label className="field">Distanz (km)<input className="input" inputMode="decimal" value={f.km} onChange={set("km")} /></label>
        <label className="field">Dauer (min)<input className="input" inputMode="decimal" value={f.min} onChange={set("min")} /></label>
        <label className="field">Höhenmeter<input className="input" inputMode="numeric" value={f.hm} onChange={set("hm")} /></label>
        <label className="field">Ø Puls<input className="input" inputMode="numeric" value={f.hr} onChange={set("hr")} /></label>
      </div>
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={onCancel}>Abbrechen</button>
        <button className="btn" disabled={busy}>Speichern</button>
      </div>
    </form>
  );
}
