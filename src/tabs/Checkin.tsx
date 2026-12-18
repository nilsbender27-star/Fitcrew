import { useEffect, useState } from "react";
import { api } from "../api";
import { Loading, useLoad } from "../util";
import { QuickAddEvent } from "./Calendar";
import { fmtHours } from "../../shared/logic";
import type { AgendaItem, Checkin, CheckinKey, Load } from "../../shared/checkin";

type Question = { key: CheckinKey; label: string; low: string; high: string; emoji: string[] };
type CheckinData = {
  date: string;
  now: string;
  checkin: Checkin | null;
  last: Checkin | null;
  questions: Question[];
  soreAreas: string[];
  readiness: { score: number | null; label: string; advice: string; device: number | null; feel: number | null };
  hint: { tone: "hard" | "easy" | "rest" | "none"; title: string; text: string };
  device: {
    sleep_s: number | null; sleep_score: number | null; hrv_avg: number | null; hrv_low: number | null; hrv_high: number | null;
    resting_hr: number | null; rhr_avg: number | null; body_battery: number | null; stress: number | null;
  } | null;
  load: Load;
  today: AgendaItem[];
  tomorrow: AgendaItem[];
  missedYesterday: { id: number; title: string }[];
  weight: { date: string; weight_kg: number } | null;
  weightBefore: { date: string; weight_kg: number } | null;
};

const TONE_COLOR = { hard: "var(--green)", easy: "var(--accent)", rest: "var(--orange)", none: "var(--line)" };
const kg = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });

/** Täglicher Check-in auf der Startseite: erst kurz abfragen, danach die Ausgangslage für den Tag. */
export default function CheckinCard({ notify, onSaved, go }: { notify: (m: string) => void; onSaved?: () => void; go: (t: "plan" | "cal" | "health") => void }) {
  const { data, error, reload } = useLoad<CheckinData>("/checkin");
  const [editing, setEditing] = useState(false);
  if (!data) return error ? <Loading error={error} /> : null;
  if (!data.checkin || editing) {
    return (
      <CheckinForm
        data={data}
        onCancel={data.checkin ? () => setEditing(false) : undefined}
        onSaved={() => {
          setEditing(false);
          reload();
          onSaved?.();
          notify("Eingecheckt");
        }}
        notify={notify}
      />
    );
  }
  return <Brief data={data} onEdit={() => setEditing(true)} go={go} notify={notify} onChanged={() => (reload(), onSaved?.())} />;
}

function CheckinForm({ data, onSaved, onCancel, notify }: { data: CheckinData; onSaved: () => void; onCancel?: () => void; notify: (m: string) => void }) {
  const start = data.checkin;
  const [v, setV] = useState<Record<CheckinKey, number | null>>({
    energy: start?.energy ?? null, sleep_feel: start?.sleep_feel ?? null, soreness: start?.soreness ?? null, mood: start?.mood ?? null, stress: start?.stress ?? null,
  });
  const [sick, setSick] = useState(!!start?.sick);
  const [areas, setAreas] = useState<string[]>(start?.sore_areas ?? []);
  const [more, setMore] = useState(false);
  const [weight, setWeight] = useState("");
  const [note, setNote] = useState(start?.note ?? "");
  const [busy, setBusy] = useState(false);
  const missing = data.questions.filter((q) => v[q.key] == null).length;
  const hour = Number(data.now.slice(0, 2));

  // Muskelkater-Bereiche nur, wenn auch Muskelkater da ist
  useEffect(() => {
    if ((v.soreness ?? 0) < 3) setAreas([]);
  }, [v.soreness]);

  const save = async () => {
    setBusy(true);
    try {
      await api("/checkin", { method: "PUT", body: { ...v, sick, sore_areas: areas, note: note.trim() || null, weight_kg: weight.trim() ? Number(weight.replace(",", ".")) : null } });
      onSaved();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card checkin" style={{ gap: 12 }}>
      <div className="between">
        <div>
          <div style={{ fontWeight: 600 }}>{start ? "Check-in ändern" : hour < 12 ? "Morgen-Check-in" : "Check-in für heute"}</div>
          <div className="small muted">Wie geht's dir heute? Fünf Mal tippen, fertig.</div>
        </div>
        {onCancel && <button className="linkbtn small muted" onClick={onCancel}>Abbrechen</button>}
      </div>
      {data.questions.map((q) => (
        <div key={q.key} className="scale-row">
          <div className="between small"><span style={{ fontWeight: 600 }}>{q.label}</span><span className="muted">{v[q.key] == null ? `${q.low} … ${q.high}` : v[q.key] === 1 ? q.low : v[q.key] === 5 ? q.high : ""}</span></div>
          <div className="scale" role="radiogroup" aria-label={q.label}>
            {q.emoji.map((e, i) => (
              <button key={i} role="radio" aria-checked={v[q.key] === i + 1} aria-label={`${q.label} ${i + 1} von 5`} className={v[q.key] === i + 1 ? "on" : ""} onClick={() => setV({ ...v, [q.key]: i + 1 })}>
                {e}
              </button>
            ))}
          </div>
        </div>
      ))}
      {(v.soreness ?? 0) >= 3 && (
        <div className="scale-row">
          <div className="small" style={{ fontWeight: 600 }}>Wo?</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {data.soreAreas.map((a) => (
              <button key={a} className={"pill" + (areas.includes(a) ? " on" : "")} onClick={() => setAreas(areas.includes(a) ? areas.filter((x) => x !== a) : [...areas, a])}>{a}</button>
            ))}
          </div>
        </div>
      )}
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <button className={"pill" + (sick ? " on" : "")} onClick={() => setSick(!sick)} aria-pressed={sick}>🤒 Ich fühle mich krank</button>
        <button className={"pill" + (more ? " on" : "")} onClick={() => setMore(!more)} aria-expanded={more}>+ Gewicht oder Notiz</button>
      </div>
      {more && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="input" inputMode="decimal" placeholder={data.weight ? `Gewicht in kg (zuletzt ${kg(data.weight.weight_kg)})` : "Gewicht in kg"} value={weight} onChange={(e) => setWeight(e.target.value)} />
          <textarea className="input" placeholder="Notiz, z. B. schlecht geträumt, Knie zwickt" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
      <button className="btn" disabled={busy || missing > 0} onClick={save}>
        {missing > 0 ? `Noch ${missing} ${missing === 1 ? "Frage" : "Fragen"}` : busy ? "Speichert …" : "Einchecken"}
      </button>
    </div>
  );
}

function Brief({ data, onEdit, go, notify, onChanged }: { data: CheckinData; onEdit: () => void; go: (t: "plan" | "cal" | "health") => void; notify: (m: string) => void; onChanged: () => void }) {
  const r = data.readiness;
  const dv = data.device;
  const color = TONE_COLOR[data.hint.tone];
  const stat = (label: string, value: string, sub?: string) => (
    <div className="brief-stat">
      <div className="small muted">{label}</div>
      <div style={{ fontWeight: 700 }}>{value}</div>
      {sub && <div className="small muted">{sub}</div>}
    </div>
  );
  const open = data.today.filter((i) => !i.done);
  const wDiff = data.weight && data.weightBefore ? Math.round((data.weight.weight_kg - data.weightBefore.weight_kg) * 10) / 10 : null;

  return (
    <div className={`card hint-${data.hint.tone}`} style={{ gap: 12 }}>
      <div className="between">
        <div className="small muted">Deine Ausgangslage</div>
        <button className="linkbtn small muted" onClick={onEdit}>Check-in ändern</button>
      </div>
      <div className="row" style={{ gap: 14, alignItems: "center" }}>
        <div className="ring" style={{ borderColor: color, width: 60, height: 60, fontSize: 20 }}>{r.score ?? "–"}</div>
        <div className="grow">
          <div style={{ fontWeight: 600 }}>{data.hint.title}</div>
          <div className="small" style={{ lineHeight: 1.45 }}>{data.hint.text}</div>
        </div>
      </div>

      <div className="brief-grid" onClick={() => go("health")} role="button" tabIndex={0}>
        {stat("Gefühl", r.feel != null ? String(r.feel) : "–", r.device != null ? `Uhr ${r.device}` : "ohne Uhr-Werte")}
        {dv?.sleep_s ? stat("Schlaf", fmtHours(dv.sleep_s), dv.sleep_score ? `Score ${dv.sleep_score}` : undefined) : null}
        {dv?.hrv_avg ? stat("HRV", `${dv.hrv_avg} ms`, dv.hrv_low && dv.hrv_high ? (dv.hrv_avg < dv.hrv_low ? "unter normal" : dv.hrv_avg > dv.hrv_high ? "über normal" : "normal") : undefined) : null}
        {dv?.resting_hr ? stat("Ruhepuls", `${dv.resting_hr}`, dv.rhr_avg ? (dv.resting_hr - dv.rhr_avg >= 3 ? `+${dv.resting_hr - dv.rhr_avg} zum Schnitt` : "wie sonst") : undefined) : null}
        {dv?.body_battery != null ? stat("Body Battery", String(dv.body_battery)) : null}
        {data.weight && data.weight.date === data.date ? stat("Gewicht", `${kg(data.weight.weight_kg)} kg`, wDiff != null && wDiff !== 0 ? `${wDiff > 0 ? "+" : "−"}${kg(Math.abs(wDiff))} kg` : undefined) : null}
      </div>
      {!dv && <div className="small muted">Von der Uhr sind für heute noch keine Werte da, deshalb zählt gerade nur dein Gefühl.</div>}

      <div className="small" style={{ lineHeight: 1.45 }}>
        <b>Belastung:</b> {data.load.text}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div className="between small" style={{ gap: 12 }}>
          <b className="grow">Was heute ansteht</b>
          <button className="linkbtn small muted" onClick={() => (sessionStorage.setItem("fitcrew-cal-view", "day"), go("cal"))}>Tagesplaner</button>
        </div>
        <div><QuickAddEvent date={data.date} notify={notify} onDone={onChanged} label="+ Termin eintragen" /></div>
        {data.today.length === 0 && <div className="small muted">Heute ist nichts geplant.</div>}
        {data.today.map((i) => (
          <div key={`${i.type}${i.id}`} className="row small" style={{ textDecoration: i.done ? "line-through" : undefined, opacity: i.done ? 0.6 : 1 }}>
            <span className="muted" style={{ width: 44, flex: "none" }}>{i.time ?? "–"}</span>
            <span className="grow">{i.title}{i.type === "event" ? " · Termin" : ""}</span>
          </div>
        ))}
        {open.length === 0 && data.today.length > 0 && <div className="small ok">Alles erledigt 💪</div>}
        {data.missedYesterday.length > 0 && (
          <div className="small muted">Gestern offen geblieben: {data.missedYesterday.map((m) => m.title).join(", ")}. <button className="linkbtn small" onClick={() => go("plan")}>Im Plan verschieben</button></div>
        )}
        {data.tomorrow.length > 0 && <div className="small muted">Morgen: {data.tomorrow.map((i) => `${i.time ? i.time + " " : ""}${i.title}`).join(" · ")}</div>}
      </div>
      {data.checkin?.note && <div className="small muted">Notiz: {data.checkin.note}</div>}
    </div>
  );
}
