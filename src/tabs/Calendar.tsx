import { useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { Loading, TYPE_LABEL, todayIso, useLoad } from "../util";
import { addDays, weekStart } from "../../shared/logic";
import DayPlanner from "./DayPlanner";

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(Math.min(m, 1439) / 60)).padStart(2, "0")}:${String(Math.min(m, 1439) % 60).padStart(2, "0")}`;

type Status = "invited" | "yes" | "no";
type Item = {
  type: "event" | "session"; id: number; ownerId: number; owner: string; date: string; start: string | null; end: string | null;
  title: string; kind: string; mine: boolean; busy: boolean;
  place?: string | null; note?: string | null; visibility?: Visibility; myStatus?: Status | null; canJoin?: boolean;
  participants?: { id: number; name: string; status: Status }[]; others?: number; done?: boolean;
};
type Person = { id: number; name: string; me: boolean };
type CalData = { from: string; to: string; people: Person[]; items: Item[] };
type Visibility = "friends" | "busy" | "private";
type Notify = (m: string) => void;

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const COLORS = ["var(--accent)", "var(--blue)", "var(--orange)", "var(--green)", "#c58bff", "#ff6fa8", "#5ee0d0"];
const EVENT_KINDS = ["run", "ride", "strength", "swim", "hike", "walk", "mobility", "appointment", "work", "social", "other"];
const TRAINING = new Set(["run", "ride", "strength", "swim", "hike", "walk", "mobility"]);
const VIS_LABEL: Record<Visibility, string> = { friends: "Freunde sehen alles, können mitmachen", busy: "Freunde sehen nur „belegt“", private: "Nur ich und Eingeladene" };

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
  return (
    <>
      <div className="seg">
        <button className={view === "day" ? "on" : ""} onClick={() => pick("day")}>Mein Tag</button>
        <button className={view === "month" ? "on" : ""} onClick={() => pick("month")}>Monat</button>
      </div>
      {view === "day" ? <DayPlanner notify={props.notify} /> : <CalendarMonth {...props} />}
    </>
  );
}

function CalendarMonth({ notify }: TabProps) {
  const [day, setDay] = useState(todayIso());
  const [month, setMonth] = useState(day.slice(0, 8) + "01");
  const gridStart = weekStart(month);
  const { data, error, reload } = useLoad<CalData>(`/calendar?from=${gridStart}&to=${addDays(gridStart, 41)}`);
  const [hidden, setHidden] = useState<number[]>([]);
  const [form, setForm] = useState<{ edit?: Item } | null>(null);
  const [inviting, setInviting] = useState(false);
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
          <button className={"pill" + (inviting ? " on" : "")} onClick={() => setInviting(!inviting)}>+ Leute einladen</button>
        </div>
      </div>
      {inviting && <InviteCard alone={data.people.length < 2} notify={notify} />}

      <div className="between" style={{ alignItems: "center" }}>
        <div className="section">{dayLabel(day)}</div>
        <button className="btn small" onClick={() => setForm({})}>+ Termin</button>
      </div>
      {form && (
        <EventForm date={day} edit={form.edit} friends={data.people.filter((p) => !p.me)} notify={notify}
          onDone={(changed) => (setForm(null), changed && reload())} />
      )}
      {agenda.length === 0 && !form && <div className="empty">Nichts eingetragen. Tipp auf „+ Termin“, um etwas einzutragen und Freunde einzuladen.</div>}
      {agenda.map((i) => <ItemCard key={i.type + i.id} i={i} color={color(i.ownerId)} notify={notify} reload={reload} onEdit={() => setForm({ edit: i })} />)}
    </>
  );
}

/** Neue Leute in den gemeinsamen Kalender holen: wer den Code eingibt, wird Freund und sieht den Kalender. */
function InviteCard({ alone, notify }: { alone: boolean; notify: Notify }) {
  const { data, error } = useLoad<{ inviteCode: string }>("/friends");
  if (!data) return <Loading error={error} />;
  const share = async () => {
    const text = `Komm in unseren gemeinsamen FitCrew-Kalender! Öffne ${location.origin} und gib unter Crew → Freunde meinen Code ein: ${data.inviteCode}`;
    try {
      if (navigator.share) await navigator.share({ title: "FitCrew-Kalender", text });
      else {
        await navigator.clipboard.writeText(text);
        notify("Einladung kopiert");
      }
    } catch {
      /* abgebrochen */
    }
  };
  return (
    <div className="card hl">
      <div style={{ fontWeight: 600, fontSize: 14 }}>Leute zum gemeinsamen Kalender einladen</div>
      <div className="row">
        <div className="grow display accent" style={{ fontSize: 26, fontWeight: 700, letterSpacing: 3 }}>{data.inviteCode}</div>
        <button className="btn small" onClick={share}>Einladung teilen</button>
      </div>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Wer deinen Code eingibt, ist mit dir befreundet. Dann seht ihr gegenseitig eure Termine, jeder kann selbst etwas eintragen und die anderen dazu einladen.
        {alone ? " Noch ist niemand dabei." : ""} Zugang zur App gibst du ihnen außerdem in Cloudflare Access frei.
      </div>
    </div>
  );
}

function ItemCard({ i, color, notify, reload, onEdit }: { i: Item; color: string; notify: Notify; reload: () => void; onEdit: () => void }) {
  const going = i.participants?.filter((p) => p.status === "yes").map((p) => p.name) ?? [];
  const invited = i.participants?.filter((p) => p.status === "invited").map((p) => p.name) ?? [];
  const declined = i.participants?.filter((p) => p.status === "no").map((p) => p.name) ?? [];
  return (
    <div className="card item" style={{ borderLeft: `4px solid ${color}`, gap: 6, padding: "12px 14px" }}>
      <div className="between">
        <div className="grow">
          <div className="small muted">
            {[i.type === "session" ? null : timeText(i), i.busy ? null : TYPE_LABEL[i.kind] ?? "Termin", i.mine ? null : i.owner, i.type === "session" ? "aus dem Plan" : null].filter(Boolean).join(" · ")}
          </div>
          <div style={{ fontWeight: 600, fontSize: 15, opacity: i.busy ? 0.7 : 1 }}>{i.title}{i.done ? " ✓" : ""}</div>
        </div>
        {i.type === "event" && i.mine && (
          <div className="row" style={{ gap: 6 }}>
            <button className="btn ghost small" onClick={onEdit}>Ändern</button>
            <button className="btn danger small" aria-label="Termin löschen"
              onClick={() => confirm("Termin für alle löschen?") && attempt(() => api(`/meetups/${i.id}`, { method: "DELETE" }), notify, reload, "Termin gelöscht")}>×</button>
          </div>
        )}
      </div>
      {i.place && <div className="small">📍 {i.place}</div>}
      {i.note && <div className="small muted">{i.note}</div>}
      {i.type === "event" && !i.busy && (
        <div className="small muted">
          {[going.length && `Dabei: ${going.join(", ")}${i.others ? ` +${i.others}` : ""}`, invited.length && `Eingeladen: ${invited.join(", ")}`, declined.length && `Abgesagt: ${declined.join(", ")}`].filter(Boolean).join(" · ")}
          {i.mine && i.visibility ? ` · ${VIS_LABEL[i.visibility]}` : ""}
        </div>
      )}
      {i.type === "event" && !i.busy && (
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {i.canJoin && i.myStatus !== "yes" && (
            <button className="btn small" onClick={() => attempt(() => api(`/meetups/${i.id}/join`, { body: {} }), notify, reload, "Du bist dabei")}>
              {i.myStatus === "invited" ? "Zusagen" : "Bin dabei"}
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

export function EventForm({ date, time, edit, friends, notify, onDone }: {
  date: string; time?: { start: string; end: string }; edit?: Item; friends: { id: number; name: string }[]; notify: Notify; onDone: (changed: boolean) => void;
}) {
  const [f, setF] = useState({
    date: edit?.date ?? date,
    allDay: edit ? !edit.start : false,
    time: edit?.start ?? time?.start ?? "18:00",
    endTime: edit?.end ?? time?.end ?? "19:00",
    kind: edit?.kind ?? "appointment",
    title: edit?.title ?? "",
    place: edit?.place ?? "",
    note: edit?.note ?? "",
    visibility: (edit?.visibility ?? "busy") as Visibility,
  });
  const [visTouched, setVisTouched] = useState(!!edit);
  const [invite, setInvite] = useState<number[]>(edit?.participants?.filter((p) => p.id !== edit.ownerId && p.status === "invited").map((p) => p.id) ?? []);
  const set = (k: "date" | "time" | "endTime" | "title" | "place" | "note") => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      date: f.date, time: f.allDay ? null : f.time || null, endTime: f.allDay ? null : f.endTime || null, kind: f.kind,
      title: f.title.trim() || (TRAINING.has(f.kind) ? `${TYPE_LABEL[f.kind]} zusammen` : TYPE_LABEL[f.kind] ?? "Termin"),
      place: f.place, note: f.note, visibility: f.visibility, inviteIds: invite,
    };
    await attempt(
      () => (edit ? api(`/meetups/${edit.id}`, { method: "PATCH", body: payload }) : api("/meetups", { body: payload })),
      notify, () => onDone(true), edit ? "Termin geändert" : invite.length ? "Termin angelegt, Einladungen sind raus" : "Termin angelegt",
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
            setF({ ...f, kind, visibility: visTouched ? f.visibility : TRAINING.has(kind) ? "friends" : "busy" });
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
      <label className="field">Ort<input className="input" value={f.place} onChange={set("place")} placeholder="optional" maxLength={120} /></label>
      <label className="field">Notiz<input className="input" value={f.note} onChange={set("note")} placeholder="optional" maxLength={300} /></label>
      <label className="field">Wer sieht das?
        <select className="input" value={f.visibility} onChange={(e) => (setVisTouched(true), setF({ ...f, visibility: e.target.value as Visibility }))}>
          {(Object.keys(VIS_LABEL) as Visibility[]).map((v) => <option key={v} value={v}>{VIS_LABEL[v]}</option>)}
        </select>
      </label>
      {friends.length > 0 && (
        <>
          <div className="label">Freunde einladen</div>
          <div className="small muted">Der Termin landet auch in ihrem Kalender, sie können zu- oder absagen.</div>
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
    `UID:fitcrew-meetup-${i.id}@${location.host}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`, ...when,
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
