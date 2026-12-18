import { useEffect, useState } from "react";
import { api } from "../api";
import { Loading, useLoad } from "../util";
import { LineChart, Sheet } from "../ui";
import { QuickAddEvent } from "./Calendar";
import { fmtHours } from "../../shared/logic";
import type { AgendaItem, Checkin, CheckinKey, HistoryDay, Load, Pattern } from "../../shared/checkin";

type Question = { key: CheckinKey; label: string; low: string; high: string; emoji: string[] };
type CheckinData = {
  date: string;
  now: string;
  checkin: Checkin | null;
  last: Checkin | null;
  questions: Question[];
  soreAreas: string[];
  alcoholOptions: { value: number; label: string }[];
  caffeineOptions: { value: number; label: string }[];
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
  const [history, setHistory] = useState(false);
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
  return (
    <>
      <Brief data={data} onEdit={() => setEditing(true)} onHistory={() => setHistory(true)} go={go} notify={notify} onChanged={() => (reload(), onSaved?.())} />
      {history && <History onClose={() => setHistory(false)} />}
    </>
  );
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
  // Alkohol und Koffein: freiwillig, deshalb ohne Vorauswahl. Beim Ändern bleibt der gespeicherte Wert.
  const [alcohol, setAlcohol] = useState<number | null>(start?.alcohol ?? null);
  const [caffeine, setCaffeine] = useState<number | null>(start?.caffeine ?? null);
  const [late, setLate] = useState<boolean>(!!start?.caffeine_late);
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
      await api("/checkin", { method: "PUT", body: { ...v, sick, sore_areas: areas, note: note.trim() || null, alcohol, caffeine, caffeine_late: caffeine ? late : null, weight_kg: weight.trim() ? Number(weight.replace(",", ".")) : null } });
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
      <div className="scale-row">
        <div className="between small"><span style={{ fontWeight: 600 }}>🍷 Alkohol gestern</span><span className="muted">freiwillig</span></div>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }} role="radiogroup" aria-label="Alkohol gestern">
          {data.alcoholOptions.map((o) => (
            <button key={o.value} role="radio" aria-checked={alcohol === o.value} className={"pill" + (alcohol === o.value ? " on" : "")}
              onClick={() => setAlcohol(alcohol === o.value ? null : o.value)}>{o.label}</button>
          ))}
        </div>
      </div>
      <div className="scale-row">
        <div className="between small"><span style={{ fontWeight: 600 }}>☕ Koffein gestern (Tassen)</span><span className="muted">freiwillig</span></div>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }} role="radiogroup" aria-label="Koffein gestern">
          {data.caffeineOptions.map((o) => (
            <button key={o.value} role="radio" aria-checked={caffeine === o.value} className={"pill" + (caffeine === o.value ? " on" : "")}
              onClick={() => setCaffeine(caffeine === o.value ? null : o.value)}>{o.label}</button>
          ))}
          {!!caffeine && <button className={"pill" + (late ? " on" : "")} aria-pressed={late} onClick={() => setLate(!late)}>nach 14 Uhr</button>}
        </div>
      </div>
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

function Brief({ data, onEdit, onHistory, go, notify, onChanged }: {
  data: CheckinData; onEdit: () => void; onHistory: () => void; go: (t: "plan" | "cal" | "health") => void; notify: (m: string) => void; onChanged: () => void;
}) {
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
        <div className="row" style={{ gap: 12 }}>
          <button className="linkbtn small muted" onClick={onHistory}>Verlauf</button>
          <button className="linkbtn small muted" onClick={onEdit}>Check-in ändern</button>
        </div>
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

type HistoryData = {
  from: string; to: string; days: HistoryDay[]; patterns: Pattern[]; needMore: number;
  weeks: { week: string; n: number; energy: number; mood: number; sleep_feel: number; stress: number }[];
};

const SERIES = [
  { key: "energy", label: "Energie" }, { key: "mood", label: "Stimmung" }, { key: "sleep_feel", label: "Schlafgefühl" }, { key: "stress", label: "Stress" },
] as const;
const STRIP_COLOR = ["", "#e5484d", "#f5a524", "#8b95a7", "#7fc8a9", "#30a46c"];

/** Check-in-Verlauf: Muster, Wochen-Schnitt und die einzelnen Tage. */
function History({ onClose }: { onClose: () => void }) {
  const [days, setDays] = useState(90);
  const [series, setSeries] = useState<(typeof SERIES)[number]["key"]>("energy");
  const { data, error } = useLoad<HistoryData>(`/checkin/history?days=${days}`);
  const label = SERIES.find((s) => s.key === series)!.label;
  return (
    <Sheet title="Check-in-Verlauf" onClose={onClose}>
      <div className="seg">
        {[30, 90, 365].map((d) => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d === 365 ? "1 Jahr" : `${d} Tage`}</button>)}
      </div>
      {!data ? <Loading error={error} /> : (
        <>
          <div className="card" style={{ gap: 8 }}>
            <div style={{ fontWeight: 600 }}>Muster</div>
            {data.patterns.length === 0 && (
              <div className="small muted">
                {data.needMore > 0
                  ? `Noch ${data.needMore} Check-ins, dann sucht FitCrew nach Mustern, z. B. wie Schlaf, Alkohol oder Stress deine Energie beeinflussen.`
                  : "Gerade sticht nichts klar heraus. Je mehr Tage, desto eher zeigt sich etwas."}
              </div>
            )}
            {data.patterns.map((p) => (
              <div key={p.id} className="row small" style={{ gap: 8, alignItems: "flex-start", lineHeight: 1.45 }}>
                <span aria-hidden>{p.tone === "bad" ? "⚠️" : "✅"}</span><span>{p.text}</span>
              </div>
            ))}
            {data.patterns.length > 0 && <div className="small muted">Zusammenhänge, keine Beweise. Mit mehr Tagen werden sie verlässlicher.</div>}
          </div>

          {data.weeks.length > 1 && (
            <div className="card" style={{ gap: 8 }}>
              <div className="between" style={{ alignItems: "center" }}>
                <div style={{ fontWeight: 600 }}>Wochenschnitt</div>
              </div>
              <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                {SERIES.map((s) => <button key={s.key} className={"pill" + (series === s.key ? " on" : "")} onClick={() => setSeries(s.key)}>{s.label}</button>)}
              </div>
              <LineChart label={`${label} pro Woche`} unit="von 5" points={data.weeks.map((w) => ({ x: w.week, y: w[series] }))} />
            </div>
          )}

          <div className="card" style={{ gap: 6 }}>
            <div style={{ fontWeight: 600 }}>Tage</div>
            {data.days.length === 0 && <div className="small muted">In diesem Zeitraum gibt es noch keine Check-ins.</div>}
            {data.days.slice().reverse().map((d) => (
              <div key={d.date} className="row small" style={{ gap: 8, alignItems: "center" }}>
                <span className="muted" style={{ width: 74, flex: "none" }}>{new Date(d.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" })}</span>
                <span className="row" style={{ gap: 3 }} aria-label={`Energie ${d.energy}, Stimmung ${d.mood}, Schlaf ${d.sleep_feel}`}>
                  {[d.energy, d.mood, d.sleep_feel].map((v, i) => <i key={i} style={{ width: 12, height: 12, borderRadius: 3, background: STRIP_COLOR[v], display: "inline-block" }} />)}
                </span>
                <span className="grow muted">
                  {[
                    d.sick ? "🤒" : null,
                    d.sleep_s ? fmtHours(d.sleep_s) : null,
                    d.hrv ? `HRV ${d.hrv}` : null,
                    d.alcohol ? `🍷${d.alcohol === 3 ? "3+" : d.alcohol}` : null,
                    d.caffeine ? `☕${d.caffeine === 4 ? "4+" : d.caffeine}${d.caffeine_late ? " spät" : ""}` : null,
                    d.stress >= 4 ? "gestresst" : null,
                  ].filter(Boolean).join(" · ")}
                </span>
              </div>
            ))}
            {data.days.length > 0 && <div className="small muted">Kästchen: Energie, Stimmung, Schlafgefühl (rot = 1, grün = 5).</div>}
          </div>
        </>
      )}
    </Sheet>
  );
}
