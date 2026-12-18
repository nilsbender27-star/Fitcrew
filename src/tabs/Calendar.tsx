import { useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { Loading, TYPE_LABEL, todayIso, useLoad } from "../util";
import { CalendarBar, useCalendars, type Calendars } from "./CalendarShare";
import { addDays, weekStart } from "../../shared/logic";
import DayPlanner from "./DayPlanner";
import { Sheet } from "../ui";

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(Math.min(m, 1439) / 60)).padStart(2, "0")}:${String(Math.min(m, 1439) % 60).padStart(2, "0")}`;

type Status = "invited" | "yes" | "no";
export type Item = {
  type: "event" | "session"; id: number; ownerId: number; owner: string; date: string; start: string | null; end: string | null;
  title: string; kind: string; mine: boolean; busy: boolean;
  place?: string | null; note?: string | null; calendarId?: number | null; calendarName?: string | null; myStatus?: Status | null; canJoin?: boolean;
  participants?: { id: number; name: string; status: Status }[]; others?: number; done?: boolean;
  seriesId?: number | null; repeat?: Repeat | null; repeatUntil?: string | null;
};
type Repeat = "weekly" | "biweekly" | "monthly";
const REPEAT_LABEL: Record<Repeat, string> = { weekly: "jede Woche", biweekly: "alle 2 Wochen", monthly: "jeden Monat" };
type Person = { id: number; name: string; me: boolean };
type CalData = { from: string; to: string; people: Person[]; items: Item[] };
type Notify = (m: string) => void;

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const COLORS = ["var(--accent)", "var(--blue)", "var(--orange)", "var(--green)", "#c58bff", "#ff6fa8", "#5ee0d0"];
const EVENT_KINDS = ["run", "ride", "strength", "swim", "hike", "walk", "mobility", "appointment", "work", "social", "other"];
const TRAINING = new Set(["run", "ride", "strength", "swim", "hike", "walk", "mobility"]);

const dayLabel = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) =>
  new Date(d + "T12:00:00").toLocaleDateString("de-DE", opts);
const timeText = (i: { start: string | null; end: string | null }) => (i.start ? (i.end ? `${i.start}–${i.end}` : `${i.start} Uhr`) : "ganztägig");

async function attempt(fn: () => Promise<unknown>, notify: Notify, after?: () => void, msg?: string) {
  try {
    await fn();
    if (msg) notify(msg);
    after?.();
  } catch (e) {
    notify((e as Error).message);
  }
}

export default function Calendar(props: TabProps) {
  const [view, setView] = useState<"day" | "month">(() => (sessionStorage.getItem("fitcrew-cal-view") === "month" ? "month" : "day"));
  const pick = (v: "day" | "month") => (setView(v), sessionStorage.setItem("fitcrew-cal-view", v));
  const cals = useCalendars();
  return (
    <>
      <div className="seg">
        <button className={view === "day" ? "on" : ""} onClick={() => pick("day")}>Mein Tag</button>
        <button className={view === "month" ? "on" : ""} onClick={() => pick("month")}>Monat</button>
      </div>
      <CalendarBar cals={cals} notify={props.notify} />
      <Together calendars={cals.data} cal={cals.cal} notify={props.notify} />
      {view === "day" ? <DayPlanner notify={props.notify} cal={cals.cal} calendars={cals.data} /> : <CalendarMonth {...props} cal={cals.cal} calendars={cals.data} />}
    </>
  );
}

function CalendarMonth({ notify, cal, calendars }: TabProps & { cal: string; calendars: Calendars | null }) {
  const [day, setDay] = useState(todayIso());
  const [month, setMonth] = useState(day.slice(0, 8) + "01");
  const gridStart = weekStart(month);
  const { data, error, reload } = useLoad<CalData>(`/calendar?from=${gridStart}&to=${addDays(gridStart, 41)}&cal=${cal}`);
  const [hidden, setHidden] = useState<number[]>([]);
  const [form, setForm] = useState<{ edit?: Item } | null>(null);
  if (!data) return <Loading error={error} />;

  const color = (id: number) => COLORS[Math.max(0, data.people.findIndex((p) => p.id === id)) % COLORS.length];
  const visible = data.items.filter((i) => !hidden.includes(i.ownerId) && !(i.type === "event" && i.myStatus === "no" && !i.mine));
  const byDay = new Map<string, Item[]>();
  for (const i of visible) byDay.set(i.date, [...(byDay.get(i.date) ?? []), i]);
  const t = todayIso();
  const shift = (n: number) => {
    const d = new Date(month + "T12:00:00");
    d.setMonth(d.getMonth() + n);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
  };
  const agenda = (byDay.get(day) ?? []).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));

  return (
    <>
      <div className="card" style={{ gap: 8, padding: 12 }}>
        <div className="between" style={{ alignItems: "center" }}>
          <button className="btn ghost small" aria-label="Voriger Monat" onClick={() => shift(-1)}>‹</button>
          <div className="display" style={{ fontWeight: 700 }}>{new Date(month + "T12:00:00").toLocaleDateString("de-DE", { month: "long", year: "numeric" })}</div>
          <button className="btn ghost small" aria-label="Nächster Monat" onClick={() => shift(1)}>›</button>
        </div>
        <div className="cal-grid">
          {DAYS.map((d) => <div key={d} className="cal-head">{d}</div>)}
          {Array.from({ length: 42 }, (_, i) => {
            const d = addDays(gridStart, i);
            const owners = [...new Set((byDay.get(d) ?? []).map((x) => x.ownerId))];
            const cls = ["cal-day", d.slice(0, 7) !== month.slice(0, 7) && "out", d === t && "today", d === day && "sel"].filter(Boolean).join(" ");
            return (
              <button key={d} className={cls} onClick={() => setDay(d)} aria-label={dayLabel(d) + (owners.length ? `, ${byDay.get(d)!.length} Einträge` : "")}>
                <span>{Number(d.slice(8))}</span>
                <span className="dots">{owners.slice(0, 4).map((o) => <i key={o} style={{ background: color(o) }} />)}</span>
              </button>
            );
          })}
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {data.people.map((p) => (
            <button key={p.id} className={"pill" + (hidden.includes(p.id) ? "" : " on-soft")}
              onClick={() => setHidden(hidden.includes(p.id) ? hidden.filter((x) => x !== p.id) : [...hidden, p.id])}>
              <i className="dot" style={{ background: color(p.id) }} />{p.me ? "Ich" : p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="between" style={{ alignItems: "center" }}>
        <div className="section">{dayLabel(day)}</div>
        <button className="btn small" onClick={() => setForm({})}>+ Termin</button>
      </div>
      {form && (
        <EventForm date={day} edit={form.edit} cal={cal} calendars={calendars} notify={notify}
          onDone={(changed) => (setForm(null), changed && reload())} />
      )}
      {agenda.length === 0 && !form && <div className="empty">Nichts eingetragen. Tipp auf „+ Termin“, um etwas einzutragen.</div>}
      {agenda.map((i) => <ItemCard key={i.type + i.id} i={i} color={color(i.ownerId)} notify={notify} reload={reload} onEdit={() => setForm({ edit: i })} />)}
    </>
  );
}

function ItemCard({ i, color, notify, reload, onEdit }: { i: Item; color: string; notify: Notify; reload: () => void; onEdit: () => void }) {
  const [editSession, setEditSession] = useState(false);
  const going = i.participants?.filter((p) => p.status === "yes").map((p) => p.name) ?? [];
  const invited = i.participants?.filter((p) => p.status === "invited").map((p) => p.name) ?? [];
  const declined = i.participants?.filter((p) => p.status === "no").map((p) => p.name) ?? [];
  return (
    <div className="card item" style={{ borderLeft: `4px solid ${color}`, gap: 6, padding: "12px 14px" }}>
      <div className="between">
        <div className="grow">
          <div className="small muted">
            {[i.type === "session" ? null : timeText(i), i.busy ? null : TYPE_LABEL[i.kind] ?? "Termin", i.mine ? null : i.owner, i.type === "session" ? "aus dem Plan" : null, i.calendarName ? `📅 ${i.calendarName}` : null, i.repeat ? `🔁 ${REPEAT_LABEL[i.repeat]}${i.repeatUntil ? ` bis ${dayLabel(i.repeatUntil, { day: "numeric", month: "numeric" })}` : ""}` : null].filter(Boolean).join(" · ")}
          </div>
          <div style={{ fontWeight: 600, fontSize: 15, opacity: i.busy ? 0.7 : 1 }}>{i.title}{i.done ? " ✓" : ""}</div>
        </div>
        {i.mine && (
          <div className="row" style={{ gap: 6 }}>
            <button className="btn ghost small" onClick={i.type === "event" ? onEdit : () => setEditSession(!editSession)}>Ändern</button>
            <button className="btn danger small" aria-label={i.type === "event" ? "Termin löschen" : "Einheit löschen"}
              onClick={() => deleteItem(i, notify, reload)}>Löschen</button>
          </div>
        )}
      </div>
      {editSession && <SessionForm s={{ id: i.id, date: i.date, title: i.title, time: i.start, end: i.end, detail: i.note ?? null }} notify={notify} onDone={(changed) => (setEditSession(false), changed && reload())} />}
      {i.place && <div className="small">📍 {i.place}</div>}
      {i.note && <div className="small muted">{i.note}</div>}
      {i.type === "event" && !i.busy && (
        <div className="small muted">
          {[going.length && `Dabei: ${going.join(", ")}${i.others ? ` +${i.others}` : ""}`, invited.length && `Eingeladen: ${invited.join(", ")}`, declined.length && `Abgesagt: ${declined.join(", ")}`].filter(Boolean).join(" · ")}
        </div>
      )}
      {i.type === "event" && !i.busy && (
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {i.canJoin && i.myStatus !== "yes" && (
            <button className="btn small" onClick={() => attempt(() => api(`/meetups/${i.id}/join`, { body: {} }), notify, reload, "Du bist dabei")}>
              {i.myStatus === "invited" ? "Zusagen" : "Bin dabei"}
            </button>
          )}
          {i.canJoin && i.seriesId && (
            <button className="btn ghost small" onClick={() => attempt(() => api(`/meetups/${i.id}/join?scope=following`, { body: {} }), notify, reload, "Du bist bei allen folgenden dabei")}>
              Für alle folgenden zusagen
            </button>
          )}
          {!i.mine && (i.myStatus === "yes" || i.myStatus === "invited") && (
            <button className="btn ghost small" onClick={() => attempt(() => api(`/meetups/${i.id}/join`, { method: "DELETE" }), notify, reload, "Abgesagt")}>Absagen</button>
          )}
          <button className="btn ghost small" onClick={() => downloadIcs(i)}>In Handy-Kalender</button>
        </div>
      )}
    </div>
  );
}

/** „+ Termin“ außerhalb des Kalenders (z. B. auf Heute): öffnet das Termin-Formular direkt an Ort und Stelle. */
export function QuickAddEvent({ date, notify, onDone, label = "+ Termin" }: { date: string; notify: Notify; onDone?: () => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const cals = useLoad<Calendars>(open ? "/calendars" : null);
  const cal = localStorage.getItem("fitcrew-cal") ?? "all";
  return (
    <>
      <button type="button" className="linkbtn small accent" onClick={() => setOpen(!open)}>{open ? "Schließen" : label}</button>
      {open && (cals.data
        ? <EventForm date={date} cal={cal} calendars={cals.data} notify={notify} onDone={(changed) => (setOpen(false), changed && onDone?.())} />
        : <Loading error={cals.error} />)}
    </>
  );
}

/** Termin oder Trainingseinheit löschen, nach Rückfrage. */
export function deleteItem(i: { type: "event" | "session"; id: number; title: string; participants?: unknown[]; seriesId?: number | null }, notify: Notify, after: () => void) {
  if (i.type === "event" && i.seriesId) {
    // Wiederkehrender Termin: erst fragen, ob die ganze restliche Reihe weg soll
    if (confirm(`„${i.title}“ wiederholt sich.\n\nDiesen und alle folgenden Termine löschen?\n(Abbrechen: nur diesen einen)`))
      attempt(() => api(`/meetups/${i.id}?scope=following`, { method: "DELETE" }), notify, after, "Termin und alle folgenden gelöscht");
    else if (confirm(`Nur diesen einen Termin „${i.title}“ löschen?`))
      attempt(() => api(`/meetups/${i.id}`, { method: "DELETE" }), notify, after, "Termin gelöscht");
    return;
  }
  if (i.type === "event") {
    const others = (i.participants?.length ?? 1) > 1;
    if (confirm(others ? `„${i.title}“ löschen? Er verschwindet auch bei allen Eingeladenen.` : `„${i.title}“ löschen?`))
      attempt(() => api(`/meetups/${i.id}`, { method: "DELETE" }), notify, after, "Termin gelöscht");
  } else if (confirm(`Einheit „${i.title}“ aus dem Plan löschen?`)) {
    attempt(() => api(`/sessions/${i.id}`, { method: "DELETE" }), notify, after, "Einheit gelöscht");
  }
}

/** Trainingseinheit aus dem Plan ändern: Titel, Tag, Uhrzeit, Dauer, Details. */
export function SessionForm({ s, notify, onDone }: {
  s: { id: number; date: string; title: string; time: string | null; end: string | null; detail: string | null }; notify: Notify; onDone: (changed: boolean) => void;
}) {
  const [f, setF] = useState({
    title: s.title, date: s.date, time: s.time ?? "", detail: s.detail ?? "",
    duration: s.time && s.end ? String(Math.max(5, toMin(s.end) - toMin(s.time))) : "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    attempt(() => api(`/sessions/${s.id}`, {
      method: "PATCH",
      body: { title: f.title.trim() || s.title, date: f.date, time: f.time || null, detail: f.detail, ...(f.duration ? { durationMin: Number(f.duration) } : {}) },
    }), notify, () => onDone(true), "Einheit geändert");
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Einheit ändern</div>
      <label className="field">Titel<input className="input" value={f.title} onChange={set("title")} maxLength={120} /></label>
      <div className="grid2">
        <label className="field">Tag<input className="input" type="date" required value={f.date} onChange={set("date")} /></label>
        <label className="field">Uhrzeit<input className="input" type="time" value={f.time} onChange={set("time")} /></label>
      </div>
      <div className="grid2">
        <label className="field">Dauer (min)<input className="input" type="number" min={5} max={600} value={f.duration} onChange={set("duration")} placeholder="optional" /></label>
        <label className="field">Details<input className="input" value={f.detail} onChange={set("detail")} maxLength={300} placeholder="optional" /></label>
      </div>
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={() => onDone(false)}>Abbrechen</button>
        <button className="btn">Speichern</button>
      </div>
    </form>
  );
}

export function EventForm({ date, time, edit, cal, calendars, notify, onDone, preset }: {
  date: string; time?: { start: string; end: string }; edit?: Item; cal: string; calendars: Calendars | null; notify: Notify; onDone: (changed: boolean) => void;
  preset?: { kind: string; title: string; inviteIds: number[] };
}) {
  const shared = calendars?.calendars ?? [];
  // Einladen kann ich Freunde und alle aus meinen gemeinsamen Kalendern
  const friends = [...new Map([
    ...(calendars?.friends ?? []).map((p) => [p.id, p] as const),
    ...shared.flatMap((c) => c.members.filter((m) => !m.me && m.status === "member")).map((m) => [m.id, { id: m.id, name: m.name }] as const),
  ]).values()];
  const [f, setF] = useState({
    date: edit?.date ?? date,
    allDay: edit ? !edit.start : false,
    time: edit?.start ?? time?.start ?? "18:00",
    endTime: edit?.end ?? time?.end ?? "19:00",
    kind: edit?.kind ?? preset?.kind ?? "appointment",
    title: edit?.title ?? preset?.title ?? "",
    place: edit?.place ?? "",
    note: edit?.note ?? "",
    calendarId: edit ? (edit.calendarId ? String(edit.calendarId) : "me") : shared.some((c) => String(c.id) === cal) ? cal : "me",
    repeat: (edit?.repeat ?? "none") as Repeat | "none",
    repeatUntil: edit?.repeatUntil ?? "",
    scope: (edit?.seriesId ? "following" : "one") as "one" | "following",
  });
  const [invite, setInvite] = useState<number[]>(edit?.participants?.filter((p) => p.id !== edit.ownerId && p.status === "invited").map((p) => p.id) ?? preset?.inviteIds ?? []);
  const set = (k: "date" | "time" | "endTime" | "title" | "place" | "note") => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      date: f.date, time: f.allDay ? null : f.time || null, endTime: f.allDay ? null : f.endTime || null, kind: f.kind,
      title: f.title.trim() || (TRAINING.has(f.kind) ? `${TYPE_LABEL[f.kind]} zusammen` : TYPE_LABEL[f.kind] ?? "Termin"),
      place: f.place, note: f.note, calendarId: f.calendarId === "me" ? null : Number(f.calendarId), inviteIds: invite,
      ...(!edit && f.repeat !== "none" ? { repeat: f.repeat, repeatUntil: f.repeatUntil || null } : {}),
      ...(edit?.seriesId ? { scope: f.scope, ...(f.scope === "following" ? { repeatUntil: f.repeatUntil || null } : {}) } : {}),
    };
    await attempt(
      () => (edit ? api(`/meetups/${edit.id}`, { method: "PATCH", body: payload }) : api("/meetups", { body: payload })),
      notify, () => onDone(true),
      edit ? (edit.seriesId && f.scope === "following" ? "Termin und alle folgenden geändert" : "Termin geändert")
        : f.repeat !== "none" ? `Termine ${REPEAT_LABEL[f.repeat]} angelegt${invite.length ? ", Einladungen sind raus" : ""}`
        : invite.length ? "Termin angelegt, Einladungen sind raus" : "Termin angelegt",
    );
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>{edit ? "Termin ändern" : "Neuer Termin"}</div>
      <label className="field">Titel<input className="input" value={f.title} onChange={set("title")} placeholder="z. B. Zahnarzt oder Lauf am Fluss" maxLength={120} /></label>
      <div className="grid2">
        <label className="field">Tag<input className="input" type="date" required value={f.date} onChange={set("date")} /></label>
        <label className="field">Art
          <select className="input" value={f.kind} onChange={(e) => {
            const kind = e.target.value;
            setF({ ...f, kind });
          }}>
            {EVENT_KINDS.map((k) => <option key={k} value={k}>{TYPE_LABEL[k] ?? k}</option>)}
          </select>
        </label>
      </div>
      <label className="row small muted" style={{ gap: 8 }}>
        <input type="checkbox" checked={f.allDay} onChange={(e) => setF({ ...f, allDay: e.target.checked })} /> Ganztägig
      </label>
      {!f.allDay && (
        <div className="grid2">
          <label className="field">Von<input className="input" type="time" required value={f.time} onChange={set("time")} /></label>
          <label className="field">Bis<input className="input" type="time" value={f.endTime} onChange={set("endTime")} /></label>
        </div>
      )}
      {!edit && (
        <div className="grid2">
          <label className="field">Wiederholen
            <select className="input" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value as Repeat | "none" })}>
              <option value="none">Nie</option>
              <option value="weekly">Jede Woche</option>
              <option value="biweekly">Alle 2 Wochen</option>
              <option value="monthly">Jeden Monat</option>
            </select>
          </label>
          {f.repeat !== "none" && <label className="field">Bis (optional)<input className="input" type="date" min={f.date} value={f.repeatUntil} onChange={(e) => setF({ ...f, repeatUntil: e.target.value })} /></label>}
        </div>
      )}
      {edit?.seriesId && (
        <>
          <div className="seg" role="radiogroup" aria-label="Was ändern?">
            <button type="button" role="radio" aria-checked={f.scope === "one"} className={f.scope === "one" ? "on" : ""} onClick={() => setF({ ...f, scope: "one" })}>Nur diesen</button>
            <button type="button" role="radio" aria-checked={f.scope === "following"} className={f.scope === "following" ? "on" : ""} onClick={() => setF({ ...f, scope: "following" })}>Diesen und alle folgenden</button>
          </div>
          {f.scope === "following" && (
            <label className="field">Reihe endet am (leer = ohne Ende)<input className="input" type="date" min={f.date} value={f.repeatUntil} onChange={(e) => setF({ ...f, repeatUntil: e.target.value })} /></label>
          )}
        </>
      )}
      <label className="field">Ort<input className="input" value={f.place} onChange={set("place")} placeholder="optional" maxLength={120} /></label>
      <label className="field">Notiz<input className="input" value={f.note} onChange={set("note")} placeholder="optional" maxLength={300} /></label>
      <label className="field">In welchen Kalender?
        <select className="input" value={f.calendarId} onChange={(e) => setF({ ...f, calendarId: e.target.value })}>
          <option value="me">Mein Kalender (nur ich und Eingeladene)</option>
          {shared.map((c) => <option key={c.id} value={String(c.id)}>{c.name} (sehen alle {c.members.filter((m) => m.status === "member").length} Mitglieder)</option>)}
        </select>
      </label>
      {friends.length > 0 && (
        <>
          <div className="label">Zu diesem Termin einladen</div>
          <div className="small muted">Bekommt eine Einladung und kann zu- oder absagen.</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {friends.map((fr) => (
              <button type="button" key={fr.id} className={"pill" + (invite.includes(fr.id) ? " on" : "")}
                onClick={() => setInvite(invite.includes(fr.id) ? invite.filter((x) => x !== fr.id) : [...invite, fr.id])}>{fr.name}</button>
            ))}
          </div>
        </>
      )}
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={() => onDone(false)}>Abbrechen</button>
        <button className="btn">{edit ? "Speichern" : "Anlegen"}</button>
      </div>
    </form>
  );
}

/** Termin als .ics, damit man ihn in den Handy-Kalender übernehmen kann (Ortszeit ohne Zeitzone). */
function downloadIcs(i: Item) {
  const d = i.date.replace(/-/g, "");
  const next = addDays(i.date, 1).replace(/-/g, "");
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/[,;]/g, (x) => "\\" + x).replace(/\n/g, "\\n");
  const when = i.start
    ? [`DTSTART:${d}T${i.start.replace(":", "")}00`, `DTEND:${d}T${(i.end ?? fromMin(toMin(i.start) + 60)).replace(":", "")}00`]
    : [`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`];
  const people = i.participants?.filter((p) => p.status === "yes").map((p) => p.name) ?? [];
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FitCrew//DE", "BEGIN:VEVENT",
    `UID:fitcrew-${i.seriesId ? `series-${i.seriesId}-${i.date}` : `meetup-${i.id}`}@${location.host}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`, ...when,
    // Reihe: ab diesem Termin mit Wiederholung, so landen alle folgenden im Handy-Kalender
    ...(i.repeat ? [`RRULE:FREQ=${i.repeat === "monthly" ? "MONTHLY" : "WEEKLY"}${i.repeat === "biweekly" ? ";INTERVAL=2" : ""}${i.repeatUntil ? `;UNTIL=${i.repeatUntil.replace(/-/g, "")}T235959` : ""}`] : []),
    `SUMMARY:${esc(i.title)}`,
    ...(i.place ? [`LOCATION:${esc(i.place)}`] : []),
    `DESCRIPTION:${esc([i.note, people.length > 1 ? `Mit ${people.join(", ")}` : null, location.origin + "/#cal"].filter(Boolean).join("\n"))}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = `fitcrew-${i.date}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

type TogetherData = { from: string; to: string; duration: number; with: { id: number; name: string }[]; slots: { date: string; start: string; end: string; freeUntil: string; reason: string }[] };

/** Gemeinsame Einheit vorschlagen: freie Zeit finden, in der ich und Freunde können, und direkt einladen. */
function Together({ calendars, cal, notify }: { calendars: Calendars | null; cal: string; notify: Notify }) {
  const [open, setOpen] = useState(false);
  const people = [...new Map([
    ...(calendars?.friends ?? []).map((p) => [p.id, p] as const),
    ...(calendars?.calendars ?? []).flatMap((c) => c.members.filter((m) => !m.me && m.status === "member")).map((m) => [m.id, { id: m.id, name: m.name }] as const),
  ]).values()];
  const [who, setWho] = useState<number[]>([]);
  const [duration, setDuration] = useState(60);
  const [days, setDays] = useState(7);
  const [kind, setKind] = useState("run");
  const [slot, setSlot] = useState<{ date: string; start: string; end: string } | null>(null);
  const { data, error } = useLoad<TogetherData>(open && who.length ? `/together?with=${who.join(",")}&duration=${duration}&days=${days}` : null);
  if (!people.length) return null;
  const close = () => (setOpen(false), setSlot(null));
  return (
    <>
      <button className="btn ghost" onClick={() => (setOpen(true), who.length === 0 && people.length === 1 && setWho([people[0].id]))}>🤝 Gemeinsame Zeit finden</button>
      {open && (
        <Sheet title="Gemeinsame Einheit" onClose={close}>
          {slot ? (
            <EventForm date={slot.date} time={{ start: slot.start, end: slot.end }} cal={cal} calendars={calendars} notify={notify}
              preset={{ kind, title: `${TYPE_LABEL[kind] ?? "Training"} zusammen`, inviteIds: who }}
              onDone={(changed) => (changed ? close() : setSlot(null))} />
          ) : (
            <>
              <div className="label">Mit wem?</div>
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                {people.map((p) => (
                  <button key={p.id} className={"pill" + (who.includes(p.id) ? " on" : "")} aria-pressed={who.includes(p.id)}
                    onClick={() => setWho(who.includes(p.id) ? who.filter((x) => x !== p.id) : [...who, p.id])}>{p.name}</button>
                ))}
              </div>
              <div className="grid2">
                <label className="field">Was?
                  <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
                    {[...TRAINING].map((k) => <option key={k} value={k}>{TYPE_LABEL[k] ?? k}</option>)}
                  </select>
                </label>
                <label className="field">Dauer
                  <select className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                    {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} Minuten</option>)}
                  </select>
                </label>
              </div>
              <div className="seg">
                {[7, 14].map((d) => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d === 7 ? "Diese Woche" : "2 Wochen"}</button>)}
              </div>
              {who.length === 0 && <div className="small muted">Wähle, mit wem du trainieren willst.</div>}
              {who.length > 0 && !data && <Loading error={error} />}
              {who.length > 0 && data && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {data.slots.length === 0 && <div className="empty">In diesem Zeitraum gibt es kein gemeinsames Fenster mit {duration} Minuten. Probier es mit kürzerer Dauer oder 2 Wochen.</div>}
                  {data.slots.map((x) => (
                    <button key={x.date + x.start} className="card item" style={{ textAlign: "left", gap: 2, padding: "10px 12px", cursor: "pointer" }} onClick={() => setSlot(x)}>
                      <div style={{ fontWeight: 600 }}>{dayLabel(x.date, { weekday: "long", day: "numeric", month: "numeric" })}, {x.start}–{x.end}</div>
                      <div className="small muted">{x.reason.replace(/^\w+: /, "")} · frei bis {x.freeUntil}</div>
                    </button>
                  ))}
                  {data.slots.length > 0 && <div className="small muted">Tippen zum Einladen. Berücksichtigt Termine, geplante Einheiten und die Tageszeiten aus den Einstellungen von allen. Was die anderen vorhaben, siehst du dabei nicht.</div>}
                </div>
              )}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
