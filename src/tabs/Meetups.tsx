import { useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { Loading, TYPE_LABEL, todayIso, useLoad } from "../util";

type Meetup = {
  id: number; date: string; time: string | null; kind: string; title: string; place: string | null; note: string | null;
  mine: boolean; creator: string; joined: boolean; participants: { id: number; name: string }[]; others: number;
};

const KINDS = ["run", "ride", "strength", "swim", "hike", "walk", "mobility", "other"];

/** Termin als .ics, damit man ihn in den Handy-Kalender übernehmen kann. */
function icsFor(m: Meetup): string {
  const d = m.date.replace(/-/g, "");
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/[,;]/g, (x) => "\\" + x).replace(/\n/g, "\\n");
  let when: string[];
  if (m.time) {
    const [h, min] = m.time.split(":").map(Number);
    const end = new Date(2000, 0, 1, h, min + 90);
    const hhmm = (x: Date) => String(x.getHours()).padStart(2, "0") + String(x.getMinutes()).padStart(2, "0") + "00";
    const endDay = end.getDate() === 1 ? d : (() => {
      const n = new Date(m.date + "T12:00:00");
      n.setDate(n.getDate() + 1);
      return `${n.getFullYear()}${String(n.getMonth() + 1).padStart(2, "0")}${String(n.getDate()).padStart(2, "0")}`;
    })();
    when = [`DTSTART:${d}T${m.time.replace(":", "")}00`, `DTEND:${endDay}T${hhmm(end)}`];
  } else {
    const n = new Date(m.date + "T12:00:00");
    n.setDate(n.getDate() + 1);
    when = [`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${n.getFullYear()}${String(n.getMonth() + 1).padStart(2, "0")}${String(n.getDate()).padStart(2, "0")}`];
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FitCrew//DE", "BEGIN:VEVENT",
    `UID:fitcrew-meetup-${m.id}@${location.host}`, `DTSTAMP:${stamp}`, ...when,
    `SUMMARY:${esc(m.title)}`,
    ...(m.place ? [`LOCATION:${esc(m.place)}`] : []),
    `DESCRIPTION:${esc([m.note, `Mit ${m.participants.map((p) => p.name).join(", ")}`, location.origin + "/#plan"].filter(Boolean).join("\n"))}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

function addToCalendar(m: Meetup) {
  const blob = new Blob([icsFor(m)], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `fitcrew-${m.date}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export default function Meetups({ notify }: TabProps) {
  const { data, error, reload } = useLoad<{ meetups: Meetup[] }>("/meetups");
  const [adding, setAdding] = useState(false);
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
  return (
    <>
      {adding ? <NewMeetup onDone={() => (setAdding(false), reload())} notify={notify} /> : (
        <button className="btn" onClick={() => setAdding(true)}>+ Gemeinsames Training vorschlagen</button>
      )}
      {data.meetups.length === 0 && !adding && (
        <div className="empty">Noch keine Termine. Schlag einen vor, dann sehen ihn deine Freunde hier und können mitmachen.</div>
      )}
      {data.meetups.map((m) => {
        const day = new Date(m.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
        const names = m.participants.map((p) => p.name).join(", ") + (m.others ? ` +${m.others}` : "");
        return (
          <div key={m.id} className={"card" + (m.joined ? " hl" : "")} style={{ gap: 8 }}>
            <div className="between">
              <div>
                <div className="small muted">{day}{m.time ? ` · ${m.time} Uhr` : ""} · {TYPE_LABEL[m.kind] ?? "Sport"}</div>
                <div className="title">{m.title}</div>
              </div>
              {m.mine && (
                <button className="btn danger small" aria-label="Termin löschen" onClick={() => confirm("Termin für alle löschen?") && run(() => api(`/meetups/${m.id}`, { method: "DELETE" }), "Termin gelöscht")}>×</button>
              )}
            </div>
            {m.place && <div className="small">📍 {m.place}</div>}
            {m.note && <div className="small muted">{m.note}</div>}
            <div className="small muted">Von {m.mine ? "dir" : m.creator} · Dabei: {names}</div>
            <div className="grid2">
              {m.mine ? <div /> : m.joined ? (
                <button className="btn ghost" onClick={() => run(() => api(`/meetups/${m.id}/join`, { method: "DELETE" }), "Abgesagt")}>Absagen</button>
              ) : (
                <button className="btn" onClick={() => run(() => api(`/meetups/${m.id}/join`, { body: {} }), "Du bist dabei")}>Bin dabei</button>
              )}
              <button className="btn ghost" onClick={() => addToCalendar(m)}>In meinen Kalender</button>
            </div>
          </div>
        );
      })}
    </>
  );
}

function NewMeetup({ onDone, notify }: { onDone: () => void; notify: (m: string) => void }) {
  const [f, setF] = useState({ date: todayIso(), time: "18:00", kind: "run", title: "", place: "", note: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/meetups", { body: { ...f, title: f.title.trim() || `${TYPE_LABEL[f.kind] ?? "Training"} zusammen`, time: f.time || null } });
      notify("Termin angelegt, deine Freunde sehen ihn jetzt");
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Gemeinsames Training</div>
      <div className="grid2">
        <label className="field">Tag<input className="input" type="date" min={todayIso()} required value={f.date} onChange={set("date")} /></label>
        <label className="field">Uhrzeit<input className="input" type="time" value={f.time} onChange={set("time")} /></label>
      </div>
      <label className="field">Art
        <select className="input" value={f.kind} onChange={set("kind")}>
          {KINDS.map((k) => <option key={k} value={k}>{TYPE_LABEL[k] ?? "Sport"}</option>)}
        </select>
      </label>
      <label className="field">Titel<input className="input" value={f.title} onChange={set("title")} placeholder="z. B. Lockerer Lauf am Fluss" maxLength={120} /></label>
      <label className="field">Treffpunkt<input className="input" value={f.place} onChange={set("place")} placeholder="z. B. Parkplatz Stadtpark" maxLength={120} /></label>
      <label className="field">Notiz<input className="input" value={f.note} onChange={set("note")} placeholder="z. B. 10 km, ca. 5:45 /km" maxLength={300} /></label>
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={onDone}>Abbrechen</button>
        <button className="btn">Vorschlagen</button>
      </div>
    </form>
  );
}
