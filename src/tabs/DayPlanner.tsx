import { useEffect, useState } from "react";
import { api } from "../api";
import { Loading, TYPE_LABEL, useLoad } from "../util";
import { addDays } from "../../shared/logic";
import { fmtDate } from "../ui";
import { EventForm, SessionForm, deleteItem, type Item } from "./Calendar";
import type { Calendars } from "./CalendarShare";
import { askLocation, forgetLocation, runWeather, savedLocation, searchPlace, type RunWeather } from "../weather";

type Session = { id: number; date: string; kind: string; title: string; detail: string | null; done: number; time: string | null; duration_min: number };
type Event = { id: number; date: string; time: string | null; end_time: string | null; kind: string; title: string; place: string | null; mine: boolean; series_id?: number | null };
type Sugg = { sessionId: number; start: string | null; end: string | null; reason: string };
export type DayData = {
  date: string; today: string; now: string | null;
  settings: { day_start: string; day_end: string; prefer: string; tz: string };
  window: { start: string; end: string }; rhythm: { wake: string | null; bed: string | null };
  sessions: Session[]; events: Event[]; suggestions: Sugg[];
  shared?: { type: "event" | "session"; id: number; owner: string; time: string | null; end_time: string | null; kind: string; title: string; place: string | null; calendar: string | null }[];
  hint: { tone: string; title: string; text: string; score: number | null } | null;
  week: { date: string; freeMin: number; sessions: number }[];
  moveTip: { date: string; freeMin: number; sessionIds: number[] } | null;
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const hours = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""} h` : `${m} min`);
const TRAINING = new Set(["run", "ride", "strength", "swim", "hike", "walk", "mobility"]);
const PREFER = [["any", "egal"], ["morning", "morgens"], ["noon", "mittags"], ["evening", "abends"]] as const;

export function HintCard({ hint }: { hint: DayData["hint"] }) {
  if (!hint) return null;
  return (
    <div className={`card hint-${hint.tone}`}>
      <div className="between">
        <div style={{ fontWeight: 600 }}>{hint.title}</div>
        {hint.score != null && <div className="small muted">Erholung {hint.score}</div>}
      </div>
      <div className="small" style={{ lineHeight: 1.45 }}>{hint.text}</div>
    </div>
  );
}

export default function DayPlanner({ notify, cal = "all", calendars = null }: { notify: (m: string) => void; cal?: string; calendars?: Calendars | null }) {
  const [date, setDate] = useState<string | null>(null);
  const { data, error, reload } = useLoad<DayData>(`/day?cal=${cal}${date ? `&date=${date}` : ""}`);
  const [settings, setSettings] = useState(false);
  // Neuer Termin direkt im Tagesplaner, auch durch Tippen auf eine freie Lücke
  const [form, setForm] = useState<{ start: string; end: string } | null>(null);
  const [edit, setEdit] = useState<{ event: Item } | { session: Session } | null>(null);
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
  const d = data.date;
  // Zum Ändern eines Termins brauchen wir alle Angaben (Notiz, Kalender, Eingeladene)
  const editEvent = async (id: number) => {
    try {
      const r = await api<{ items: Item[] }>(`/calendar?from=${d}&to=${d}&cal=all`);
      const item = r.items.find((x) => x.type === "event" && x.id === id);
      if (item) (setForm(null), setEdit({ event: item }));
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const actions = (onEdit: () => void, onDelete: () => void) => (
    <div className="row" style={{ gap: 12 }}>
      <button className="linkbtn small" onClick={onEdit}>Ändern</button>
      <button className="linkbtn small muted" onClick={onDelete}>Löschen</button>
    </div>
  );
  const evActions = (e: Event) => e.mine ? actions(() => editEvent(e.id), () => deleteItem({ type: "event", id: e.id, title: e.title, participants: [], seriesId: e.series_id }, notify, reload)) : null;
  const sesActions = (s: Session) => actions(() => (setForm(null), setEdit({ session: s })), () => deleteItem({ type: "session", id: s.id, title: s.title }, notify, reload));
  const sugg = data.suggestions.filter((s) => s.start);
  const planned = sugg.map((s) => ({ s, session: data.sessions.find((x) => x.id === s.sessionId)! })).filter((x) => x.session);

  // Zeitachse: Termine, Einheiten mit Uhrzeit, Vorschläge und freie Lücken
  type Row = { start: number; end: number; kind: "event" | "train" | "sugg" | "free" | "other"; node: React.ReactNode };
  const rows: Row[] = [];
  for (const e of data.events.filter((e) => e.time)) {
    rows.push({
      start: toMin(e.time!), end: e.end_time ? toMin(e.end_time) : toMin(e.time!) + 60, kind: TRAINING.has(e.kind) ? "train" : "event",
      node: <><div style={{ fontWeight: 600 }}>{e.title}</div><div className="small muted">{[e.end_time ? `${e.time}–${e.end_time}` : `${e.time} Uhr`, TYPE_LABEL[e.kind], e.place, e.mine ? null : "Einladung"].filter(Boolean).join(" · ")}</div>{evActions(e)}</>,
    });
  }
  for (const s of data.sessions.filter((s) => s.time)) {
    rows.push({
      start: toMin(s.time!), end: toMin(s.time!) + s.duration_min, kind: "train",
      node: (
        <>
          <div className="between"><span style={{ fontWeight: 600 }}>{s.title}</span>{s.done ? <span className="small ok">erledigt</span> : null}</div>
          <div className="small muted">{[`${s.time}–${fromMin(Math.min(toMin(s.time!) + s.duration_min, 1439))}`, TYPE_LABEL[s.kind], s.detail].filter(Boolean).join(" · ")}</div>
          {sesActions(s)}
          {!s.done && <button className="linkbtn small muted" style={{ textAlign: "left" }} onClick={() => run(() => api(`/sessions/${s.id}`, { method: "PATCH", body: { time: null } }), "Uhrzeit entfernt")}>Uhrzeit entfernen</button>}
        </>
      ),
    });
  }
  for (const { s, session } of planned) {
    rows.push({
      start: toMin(s.start!), end: toMin(s.end!), kind: "sugg",
      node: (
        <>
          <div className="small accent" style={{ fontWeight: 600 }}>Vorschlag</div>
          <div style={{ fontWeight: 600 }}>{session.title}</div>
          <div className="small muted">{s.start}–{s.end} · {s.reason}</div>
          <button className="btn small" onClick={() => run(() => api("/day/apply", { body: { items: [{ sessionId: s.sessionId, time: s.start }] } }), `${session.title} um ${s.start}`)}>Übernehmen</button>
        </>
      ),
    });
  }
  rows.sort((a, b) => a.start - b.start);
  // Freie Lücken im Trainingsfenster sichtbar machen
  const w0 = d === data.today && data.now ? Math.max(toMin(data.window.start), toMin(data.now)) : toMin(data.window.start);
  const w1 = toMin(data.window.end);
  const freeRow = (a: number, b: number): Row => ({
    start: a, end: b, kind: "free",
    node: (
      <button className="linkbtn small muted" style={{ textAlign: "left" }} aria-label={`Termin von ${fromMin(a)} bis ${fromMin(b)} eintragen`}
        onClick={() => (setEdit(null), setForm({ start: fromMin(Math.ceil(a / 15) * 15), end: fromMin(Math.min(Math.ceil(a / 15) * 15 + 60, b, 1439)) }))}>
        frei {fromMin(a)}–{fromMin(b)} · {hours(b - a)} <span className="accent">+ eintragen</span>
      </button>
    ),
  });
  const allDay = data.events.filter((e) => !e.time);
  const withFree: Row[] = [];
  let cur = w0;
  for (const r of rows) {
    if (r.start - cur >= 45 && cur < w1) withFree.push(freeRow(cur, Math.min(r.start, w1)));
    withFree.push(r);
    cur = Math.max(cur, r.end);
  }
  if (w1 - cur >= 45) withFree.push(freeRow(cur, w1));

  // Was die anderen im gemeinsamen Kalender planen: steht dabei, blockiert aber nicht meine freie Zeit
  const others = data.shared ?? [];
  for (const o of others.filter((o) => o.time)) {
    withFree.push({
      start: toMin(o.time!), end: o.end_time ? toMin(o.end_time) : toMin(o.time!) + 60, kind: "other",
      node: <><div style={{ fontWeight: 600 }}>{o.owner}: {o.title}</div><div className="small muted">{[o.end_time ? `${o.time}–${o.end_time}` : `${o.time} Uhr`, TYPE_LABEL[o.kind], o.place, o.calendar ? `📅 ${o.calendar}` : o.type === "session" ? "aus dem Plan" : null].filter(Boolean).join(" · ")}</div></>,
    });
  }
  withFree.sort((a, b) => a.start - b.start || (a.kind === "free" ? 1 : 0) - (b.kind === "free" ? 1 : 0));
  const untimed = data.sessions.filter((s) => !s.time);
  const noSlot = data.suggestions.filter((s) => !s.start);

  return (
    <>
      <div className="between" style={{ alignItems: "center" }}>
        <button className="btn ghost small" aria-label="Voriger Tag" onClick={() => setDate(addDays(d, -1))}>‹</button>
        <div style={{ textAlign: "center" }}>
          <div className="display" style={{ fontWeight: 700 }}>{d === data.today ? "Heute" : fmtDate(d, { weekday: "long" })}</div>
          <div className="small muted">{fmtDate(d, { day: "numeric", month: "long" })}</div>
        </div>
        <button className="btn ghost small" aria-label="Nächster Tag" onClick={() => setDate(addDays(d, 1))}>›</button>
      </div>
      <div className="weekstrip" aria-label="Freie Zeit in den nächsten 7 Tagen">
        {data.week.map((w) => (
          <button key={w.date} className={w.date === d ? "on" : ""} onClick={() => setDate(w.date)} aria-label={`${fmtDate(w.date, { weekday: "long" })}: ${hours(w.freeMin)} frei, ${w.sessions} Einheiten`}>
            <span className="muted">{fmtDate(w.date, { weekday: "short" }).slice(0, 2)}</span>
            <span className="free">{Math.round(w.freeMin / 60)} h</span>
            <span className="muted">{w.sessions ? "●".repeat(Math.min(3, w.sessions)) : "–"}</span>
          </button>
        ))}
      </div>
      <div className="small muted" style={{ textAlign: "center" }}>Stunden frei für Training pro Tag · ● = geplante Einheiten</div>

      <HintCard hint={data.hint} />
      {d >= data.today && <WeatherCard data={data} />}

      {planned.length > 1 && (
        <button className="btn" onClick={() => run(() => api("/day/apply", { body: { items: planned.map(({ s }) => ({ sessionId: s.sessionId, time: s.start })) } }), "Alle Vorschläge übernommen")}>
          Alle {planned.length} Vorschläge übernehmen
        </button>
      )}

      <div className="between" style={{ alignItems: "center" }}>
        <div className="section">Ablauf</div>
        <button className="btn small" onClick={() => (setEdit(null), setForm(form ? null : { start: "18:00", end: "19:00" }))}>+ Termin</button>
      </div>
      {edit && "event" in edit && (
        <EventForm key={"e" + edit.event.id} date={d} edit={edit.event} cal={cal} calendars={calendars} notify={notify} onDone={(changed) => (setEdit(null), changed && reload())} />
      )}
      {edit && "session" in edit && (
        <SessionForm key={"s" + edit.session.id} notify={notify} onDone={(changed) => (setEdit(null), changed && reload())}
          s={{ id: edit.session.id, date: edit.session.date, title: edit.session.title, time: edit.session.time, detail: edit.session.detail,
            end: edit.session.time ? fromMin(Math.min(toMin(edit.session.time) + edit.session.duration_min, 1439)) : null }} />
      )}
      {form && (
        <EventForm key={form.start} date={d} time={form} cal={cal} calendars={calendars} notify={notify} onDone={(changed) => (setForm(null), changed && reload())} />
      )}

      {allDay.map((e) => (
        <div key={e.id} className="tl-body event" style={{ flex: "none" }}>
          <div style={{ fontWeight: 600 }}>{e.title}</div>
          <div className="small muted">{["ganztägig", TYPE_LABEL[e.kind], e.place, e.mine ? null : "Einladung"].filter(Boolean).join(" · ")}</div>
          {evActions(e)}
        </div>
      ))}

      {others.filter((o) => !o.time).map((o) => (
        <div key={o.type + o.id} className="tl-body other" style={{ flex: "none" }}>
          <div style={{ fontWeight: 600 }}>{o.owner}: {o.title}</div>
          <div className="small muted">{["ganztägig", TYPE_LABEL[o.kind], o.place, o.calendar ? `📅 ${o.calendar}` : o.type === "session" ? "aus dem Plan" : null].filter(Boolean).join(" · ")}</div>
        </div>
      ))}

      <div className="timeline">
        {withFree.length === 0 && untimed.length === 0 && allDay.length === 0 && others.length === 0 && <div className="empty">Für diesen Tag ist nichts geplant.</div>}
        {withFree.map((r, i) => (
          <div key={i} className="tl-item">
            <div className="tl-time">{fromMin(r.start)}</div>
            <div className={`tl-body ${r.kind}`}>{r.node}</div>
          </div>
        ))}
      </div>

      {noSlot.map((s) => {
        const session = data.sessions.find((x) => x.id === s.sessionId);
        if (!session) return null;
        return (
          <div key={s.sessionId} className="card">
            <div style={{ fontWeight: 600 }}>{session.title}</div>
            <div className="small muted">{s.reason}</div>
            {data.moveTip?.sessionIds.includes(s.sessionId) && (
              <button className="btn ghost small" onClick={() => run(() => api(`/sessions/${s.sessionId}`, { method: "PATCH", body: { date: data.moveTip!.date } }), "Verschoben")}>
                Auf {fmtDate(data.moveTip.date, { weekday: "long" })} schieben ({hours(data.moveTip.freeMin)} frei)
              </button>
            )}
          </div>
        );
      })}

      {untimed.filter((s) => s.done || !data.suggestions.some((x) => x.sessionId === s.id)).map((s) => (
        <div key={s.id} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: "10px 14px" }}>
          <div className="grow">
            <div style={{ fontWeight: 600 }}>{s.title}</div>
            <div className="small muted">{s.done ? "erledigt" : "ohne Uhrzeit"}</div>
            {sesActions(s)}
          </div>
        </div>
      ))}

      {untimed.some((s) => !s.done) && (
        <SetTime sessions={untimed.filter((s) => !s.done)} onSet={(id, t) => run(() => api(`/sessions/${id}`, { method: "PATCH", body: { time: t } }), `Um ${t} eingeplant`)} />
      )}

      <button className="btn ghost small" onClick={() => setSettings(!settings)}>{settings ? "Einstellungen schließen" : "Einstellungen für den Tagesplaner"}</button>
      {settings && <PlannerSettings data={data} onSaved={() => (setSettings(false), reload())} notify={notify} />}
    </>
  );
}

function SetTime({ sessions, onSet }: { sessions: Session[]; onSet: (id: number, t: string) => void }) {
  const [id, setId] = useState(sessions[0].id);
  const [t, setT] = useState("18:00");
  return (
    <div className="card">
      <div style={{ fontWeight: 600, fontSize: 14 }}>Selbst eine Uhrzeit festlegen</div>
      <div className="grid2">
        <label className="field">Einheit
          <select className="input" value={id} onChange={(e) => setId(Number(e.target.value))}>
            {sessions.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <label className="field">Uhrzeit<input className="input" type="time" value={t} onChange={(e) => setT(e.target.value)} /></label>
      </div>
      <button className="btn ghost" onClick={() => t && onSet(sessions.some((s) => s.id === id) ? id : sessions[0].id, t)}>Festlegen</button>
    </div>
  );
}

function PlannerSettings({ data, onSaved, notify }: { data: DayData; onSaved: () => void; notify: (m: string) => void }) {
  const [f, setF] = useState({ dayStart: data.settings.day_start, dayEnd: data.settings.day_end, prefer: data.settings.prefer });
  const save = async () => {
    try {
      await api("/settings", { method: "PUT", body: { ...f, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } });
      notify("Gespeichert");
      onSaved();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <div className="card hl">
      <div className="grid2">
        <label className="field">Frühestens ab<input className="input" type="time" value={f.dayStart} onChange={(e) => setF({ ...f, dayStart: e.target.value })} /></label>
        <label className="field">Spätestens fertig<input className="input" type="time" value={f.dayEnd} onChange={(e) => setF({ ...f, dayEnd: e.target.value })} /></label>
      </div>
      <div className="label">Am liebsten trainiere ich</div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {PREFER.map(([k, l]) => <button key={k} className={"pill" + (f.prefer === k ? " on" : "")} onClick={() => setF({ ...f, prefer: k })}>{l}</button>)}
      </div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        {data.rhythm.wake || data.rhythm.bed
          ? `Aus deinem Schlaf: meist wach um ${data.rhythm.wake ?? "?"}, im Bett um ${data.rhythm.bed ?? "?"}. Der Planer lässt danach 30 min Luft und plant harte Einheiten nicht in den letzten 3 Stunden vor dem Schlafen.`
          : "Sobald Garmin Schlafzeiten liefert, richtet sich der Planer auch nach deinem Schlafrhythmus."}
      </div>
      <button className="btn" onClick={save}>Speichern</button>
    </div>
  );
}

function WeatherCard({ data }: { data: DayData }) {
  const [w, setW] = useState<RunWeather | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loc, setLoc] = useState(savedLocation());
  const [q, setQ] = useState("");
  const hasRun = data.sessions.some((s) => s.kind === "run" && !s.done) || data.events.some((e) => e.kind === "run");
  useEffect(() => {
    if (!loc) return;
    const busy = [...data.events.filter((e) => e.time).map((e) => [toMin(e.time!), e.end_time ? toMin(e.end_time) : toMin(e.time!) + 60]),
      ...data.sessions.filter((s) => s.time && s.kind !== "run").map((s) => [toMin(s.time!), toMin(s.time!) + s.duration_min])];
    const nowH = data.date === data.today && data.now ? Number(data.now.slice(0, 2)) + 1 : 0;
    runWeather(data.date, Math.max(nowH, Math.floor(toMin(data.window.start) / 60)), Math.ceil(toMin(data.window.end) / 60), (h) => !busy.some(([a, b]) => h * 60 < b && h * 60 + 60 > a))
      .then(setW, (e) => setErr(e.message));
  }, [loc, data]);
  if (!loc) {
    if (!hasRun) return null;
    return (
      <div className="card">
        <div style={{ fontWeight: 600 }}>Wetter für deinen Lauf</div>
        <div className="small muted">Ich suche dir die beste Stunde zum Laufen. Dafür brauche ich deinen Ort, er bleibt auf diesem Gerät.</div>
        <div className="row">
          <input className="input grow" value={q} placeholder="Ort, z. B. Leipzig" onChange={(e) => setQ(e.target.value)} />
          <button className="btn small" disabled={!q.trim()} onClick={() => searchPlace(q).then(setLoc, (e) => setErr(e.message))}>OK</button>
        </div>
        <button className="btn ghost small" onClick={() => askLocation().then(setLoc, (e) => setErr(e.message))}>Meinen Standort verwenden</button>
        {err && <div className="err">{err}</div>}
      </div>
    );
  }
  if (err) return <div className="card small muted">{err}</div>;
  if (!w) return null;
  const strip = w.hours.filter((h) => h.hour >= 6 && h.hour <= 22 && h.hour % 2 === 0);
  return (
    <div className="card">
      <div className="between">
        <div style={{ fontWeight: 600 }}>Laufwetter{w.place ? ` in ${w.place}` : ""}</div>
        <button className="linkbtn small muted" onClick={() => (forgetLocation(), setLoc(null), setW(null))}>Ort ändern</button>
      </div>
      {w.best ? (
        <div style={{ fontSize: 14, lineHeight: 1.45 }}>
          Am besten passt <b>{w.best.time} Uhr</b>: {w.best.why}.
        </div>
      ) : (
        <div className="small muted">In deinen freien Zeiten gibt es heute kein gutes Laufwetter.</div>
      )}
      <div className="row small" style={{ justifyContent: "space-between" }}>
        {strip.map((h) => (
          <div key={h.time} style={{ textAlign: "center", fontWeight: w.best?.hour === h.hour ? 700 : 400, color: w.best?.hour === h.hour ? "var(--accent)" : undefined }}>
            <div className="muted">{h.hour}</div>
            <div>{h.temp}°</div>
            <div className="muted">{h.rain}%</div>
          </div>
        ))}
      </div>
      <div className="small muted">Uhrzeit · Temperatur · Regenrisiko. Daten: Open-Meteo</div>
    </div>
  );
}
