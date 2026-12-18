import { useState } from "react";
import { api } from "../api";
import { Loading, todayIso, useLoad } from "../util";
import { e1rm, type StrengthStats } from "../../shared/features";
import { INJURY_AREAS, LIBRARY, MUSCLE_GROUPS, findExercise, type LibExercise } from "../../shared/library";
import { LineChart, Sheet, ValueTable, fmtDate, num } from "../ui";
import { RoutineList } from "./Routines";

type Notify = (m: string) => void;
type Sub = "stats" | "lifts" | "body" | "library" | "injuries";

/** Tab Training → Statistik: Überblick über alle Übungen, Diagramme pro Übung, Körperwerte, Übungsbibliothek und Verletzungs-Tagebuch. */
export default function Progress({ notify, initialExercise }: { notify: Notify; initialExercise?: string | null }) {
  const [sub, setSub] = useState<Sub>(initialExercise ? "lifts" : "stats");
  const [exercise, setExercise] = useState<string | null>(initialExercise || null);
  const open = (name: string) => (setExercise(name), setSub("lifts"), window.scrollTo(0, 0));
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {([["stats", "Überblick"], ["lifts", "Pro Übung"], ["body", "Körperwerte"], ["library", "Bibliothek"], ["injuries", "Verletzungen"]] as const).map(([k, l]) => (
          <button key={k} className={"pill" + (sub === k ? " on" : "")} onClick={() => setSub(k)}>{l}</button>
        ))}
      </div>
      {sub === "stats" && <Overview open={open} />}
      {sub === "lifts" && <Lifts key={exercise ?? ""} initial={exercise} />}
      {sub === "body" && <Body notify={notify} />}
      {sub === "library" && <Library />}
      {sub === "injuries" && <Injuries notify={notify} />}
    </>
  );
}

// ---------- Überblick über alle Übungen ----------

const kg = (v: number, d = 1) => v.toLocaleString("de-DE", { maximumFractionDigits: d });
const tonnes = (v: number) => (v >= 10000 ? `${kg(v / 1000, 1)} t` : `${kg(v, 0)} kg`);

function Overview({ open }: { open: (name: string) => void }) {
  const { data, error } = useLoad<StrengthStats>("/exercises/stats");
  const [sort, setSort] = useState<"last" | "change" | "best">("last");
  if (!data) return <Loading error={error} />;
  if (!data.exercises.length) return <div className="empty">Sobald du im Kraft-Log Sätze abhakst, siehst du hier deine Statistik: Bestwerte, Fortschritt pro Übung und dein Trainingsvolumen pro Woche.</div>;
  const { last30: a, prev30: b } = data;
  const delta = (x: number, y: number) => (y > 0 ? Math.round(((x - y) / y) * 100) : null);
  const tiles: [string, string, number | null][] = [
    ["Trainingstage", String(a.days), delta(a.days, b.days)],
    ["Sätze", String(a.sets), delta(a.sets, b.sets)],
    ["Bewegt", tonnes(a.volume), delta(a.volume, b.volume)],
  ];
  const list = [...data.exercises].sort((x, y) =>
    sort === "change" ? (y.changePct ?? -1e9) - (x.changePct ?? -1e9) : sort === "best" ? y.bestE1rm - x.bestE1rm : y.last.localeCompare(x.last));
  return (
    <>
      <div className="card">
        <div style={{ fontWeight: 600 }}>Letzte 30 Tage</div>
        <div className="grid3">
          {tiles.map(([l, v, d]) => (
            <div key={l}>
              <div className="label">{l}</div>
              <div className="value">{v}</div>
              {d != null && <div className={"small " + (d > 0 ? "ok" : "muted")}>{d > 0 ? "+" : ""}{d} % zum Vormonat</div>}
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <div style={{ fontWeight: 600 }}>Volumen pro Woche</div>
        <WeekBars weeks={data.weeks} />
      </div>
      <div className="between" style={{ alignItems: "center" }}>
        <div className="section">Deine Übungen ({data.exercises.length})</div>
        <select className="input" style={{ width: "auto", minHeight: 34 }} aria-label="Sortieren" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="last">Zuletzt trainiert</option>
          <option value="change">Größter Fortschritt</option>
          <option value="best">Stärkste</option>
        </select>
      </div>
      {list.map((e) => (
        <button key={e.name} className="card ex-stat" onClick={() => open(e.name)} aria-label={`${e.name}: Verlauf ansehen`}>
          <div className="between">
            <div style={{ fontWeight: 600 }}>{e.name}{e.rising ? " 🔥" : ""}</div>
            {e.changePct != null && <div className={"small " + (e.changePct > 0 ? "ok" : "muted")}>{e.changePct > 0 ? "+" : ""}{kg(e.changePct)} %</div>}
          </div>
          <div className="grid3 small">
            {e.bestKg ? (
              <>
                <div><div className="label">Bestes Gewicht</div>{kg(e.bestKg)} kg</div>
                <div><div className="label">1RM geschätzt</div>{kg(e.bestE1rm)} kg</div>
              </>
            ) : (
              <>
                <div><div className="label">Meiste Wdh.</div>{e.bestReps}</div>
                <div><div className="label">Eigengewicht</div>ohne Zusatzgewicht</div>
              </>
            )}
            <div><div className="label">Trainings</div>{e.days}× · {e.sets} Sätze</div>
          </div>
          <div className="small muted">
            Zuletzt {fmtDate(e.last, { day: "numeric", month: "short" })}: {e.lastReps} × {e.lastKg ? `${kg(e.lastKg)} kg` : "ohne Gewicht"}
            {e.changePct != null ? ` · 1RM seit ${fmtDate(e.first, { day: "numeric", month: "short" })}` : ""}
          </div>
        </button>
      ))}
      <div className="small muted">🔥 = neuer Bestwert in den letzten 4 Wochen. Der Fortschritt vergleicht das geschätzte 1RM vom ersten und letzten Training.</div>
    </>
  );
}

/** Säulen fürs Wochen-Volumen, die aktuelle Woche hervorgehoben. */
function WeekBars({ weeks }: { weeks: StrengthStats["weeks"] }) {
  const [pick, setPick] = useState<number | null>(null);
  const max = Math.max(1, ...weeks.map((w) => w.volume));
  const W = 340, H = 120, gap = 6, bw = (W - gap * (weeks.length - 1)) / weeks.length;
  const sel = weeks[pick ?? weeks.length - 1]!;
  return (
    <>
      <div className="small"><b>{tonnes(sel.volume)}</b> <span className="muted">in der Woche ab {fmtDate(sel.week, { day: "numeric", month: "short" })} · {sel.days} Tage · {sel.sets} Sätze</span></div>
      <svg viewBox={`0 0 ${W} ${H + 16}`} width="100%" role="img" aria-label={`Volumen der letzten ${weeks.length} Wochen`} style={{ display: "block" }}>
        {weeks.map((w, i) => {
          const h = w.volume ? Math.max(3, (w.volume / max) * H) : 2;
          const on = i === (pick ?? weeks.length - 1);
          return (
            <g key={w.week} onClick={() => setPick(i)} style={{ cursor: "pointer" }}>
              <rect x={i * (bw + gap)} y={0} width={bw} height={H} fill="transparent" />
              <rect x={i * (bw + gap)} y={H - h} width={bw} height={h} rx="3" fill={on ? "var(--accent)" : "var(--line)"} />
            </g>
          );
        })}
        <text x={0} y={H + 13} fontSize="10" fill="var(--muted)">{fmtDate(weeks[0]!.week, { day: "numeric", month: "short" })}</text>
        <text x={W} y={H + 13} fontSize="10" fill="var(--muted)" textAnchor="end">diese Woche</text>
      </svg>
    </>
  );
}

// ---------- Fortschritt pro Übung ----------

type Point = { date: string; kg: number; e1rm: number; volume: number; reps: number };

function Lifts({ initial }: { initial: string | null }) {
  const [name, setName] = useState<string | null>(initial);
  const { data, error } = useLoad<{ names: { name: string; days: number }[]; name: string | null; points: Point[] }>(`/exercises/progress${name ? `?name=${encodeURIComponent(name)}` : ""}`);
  const [metric, setMetric] = useState<"kg" | "e1rm" | "volume">("kg");
  if (!data) return <Loading error={error} />;
  if (!data.name) return <div className="empty">Sobald du im Kraft-Log Sätze abhakst, siehst du hier pro Übung, wie sich dein Gewicht entwickelt.</div>;
  const pts = data.points.map((p) => ({ x: p.date, y: p[metric] }));
  const first = data.points[0], last = data.points[data.points.length - 1];
  const diff = last && first ? last[metric] - first[metric] : 0;
  const unit = "kg";
  const label = { kg: "Schwerstes Gewicht", e1rm: "1RM geschätzt", volume: "Volumen pro Training" }[metric];
  const lib = findExercise(data.name);
  return (
    <>
      <label className="field">Übung
        <select className="input" value={data.name} onChange={(e) => setName(e.target.value)}>
          {data.names.map((n) => <option key={n.name} value={n.name}>{n.name} ({n.days}×)</option>)}
        </select>
      </label>
      <div className="card">
        <div className="seg">
          <button className={metric === "kg" ? "on" : ""} onClick={() => setMetric("kg")}>Gewicht</button>
          <button className={metric === "e1rm" ? "on" : ""} onClick={() => setMetric("e1rm")}>1RM</button>
          <button className={metric === "volume" ? "on" : ""} onClick={() => setMetric("volume")}>Volumen</button>
        </div>
        <div className="between">
          <div style={{ fontWeight: 600 }}>{label}</div>
          {data.points.length > 1 && <div className={"small " + (diff > 0 ? "ok" : "muted")}>{diff > 0 ? "+" : ""}{diff.toLocaleString("de-DE", { maximumFractionDigits: 1 })} kg seit {fmtDate(first.date, { day: "numeric", month: "short" })}</div>}
        </div>
        <LineChart points={pts} unit={unit} label={`${data.name}, ${label}`} digits={metric === "volume" ? 0 : 1} />
        <ValueTable rows={pts} unit={unit} digits={metric === "volume" ? 0 : 1} />
        {metric === "e1rm" && <div className="small muted">Geschätzt nach der Epley-Formel aus Gewicht und Wiederholungen des besten Satzes.</div>}
      </div>
      <OneRepMax start={last ? { kg: last.kg, reps: last.reps } : null} />
      {lib && <LibCard e={lib} />}
    </>
  );
}

/** 1RM-Rechner: schätzt das Maximalgewicht aus einem Satz und zeigt Trainingsgewichte. */
export function OneRepMax({ start }: { start: { kg: number; reps: number } | null }) {
  const [kg, setKg] = useState(start ? String(start.kg).replace(".", ",") : "");
  const [reps, setReps] = useState(start ? String(start.reps) : "5");
  const w = num(kg), r = Math.round(num(reps));
  const max = w > 0 && r > 0 && r <= 20 ? e1rm(w, r) : null;
  return (
    <div className="card">
      <div style={{ fontWeight: 600 }}>1RM-Rechner</div>
      <div className="grid2">
        <label className="field">Gewicht (kg)<input className="input" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} /></label>
        <label className="field">Wiederholungen<input className="input" inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} /></label>
      </div>
      {max ? (
        <>
          <div className="between"><span>Geschätztes Maximum</span><span className="big accent">{max.toLocaleString("de-DE")} kg</span></div>
          <div className="tpl-list small">
            {[[95, 2], [90, 3], [85, 5], [80, 8], [75, 10], [70, 12]].map(([p, n]) => (
              <div key={p} className="between"><span className="muted">{p} % · etwa {n} Wdh.</span><span>{(Math.round((max * p) / 100 / 2.5) * 2.5).toLocaleString("de-DE")} kg</span></div>
            ))}
          </div>
        </>
      ) : (
        <div className="small muted">Gewicht und 1 bis 20 Wiederholungen eines harten Satzes eintragen.</div>
      )}
    </div>
  );
}

// ---------- Körperwerte ----------

type BodyRow = { id: number; date: string; weight_kg: number | null; body_fat_pct: number | null; waist_cm: number | null; chest_cm: number | null; hip_cm: number | null; arm_cm: number | null; thigh_cm: number | null; note: string | null };
const BODY = [
  ["weight_kg", "weightKg", "Gewicht", "kg"], ["body_fat_pct", "bodyFatPct", "Körperfett", "%"], ["waist_cm", "waistCm", "Bauch", "cm"], ["chest_cm", "chestCm", "Brust", "cm"],
  ["hip_cm", "hipCm", "Hüfte", "cm"], ["arm_cm", "armCm", "Oberarm", "cm"], ["thigh_cm", "thighCm", "Oberschenkel", "cm"],
] as const;

function Body({ notify }: { notify: Notify }) {
  const { data, error, reload } = useLoad<{ entries: BodyRow[] }>("/body");
  const [pick, setPick] = useState<(typeof BODY)[number][0]>("weight_kg");
  const [f, setF] = useState<Record<string, string>>({ date: todayIso() });
  if (!data) return <Loading error={error} />;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const b: Record<string, unknown> = { date: f.date, note: f.note || null };
    for (const [, key] of BODY) if (f[key]) b[key] = num(f[key]);
    try {
      await api("/body", { body: b });
      notify("Gespeichert");
      setF({ date: todayIso() });
      reload();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  const field = BODY.find((x) => x[0] === pick)!;
  const pts = data.entries.filter((r) => r[pick] != null).map((r) => ({ x: r.date, y: r[pick] as number })).reverse();
  const latest = (k: (typeof BODY)[number][0]) => data.entries.find((r) => r[k] != null);
  return (
    <>
      <div className="small muted">Nur für dich sichtbar.</div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {BODY.map(([k, , l]) => <button key={k} className={"pill" + (pick === k ? " on" : "")} onClick={() => setPick(k)}>{l}{latest(k) ? ` ${(latest(k)![k] as number).toLocaleString("de-DE")}` : ""}</button>)}
      </div>
      <div className="card">
        <div className="between">
          <div style={{ fontWeight: 600 }}>{field[2]}</div>
          {pts.length > 1 && <div className="small muted">{(pts[pts.length - 1].y - pts[0].y > 0 ? "+" : "") + (pts[pts.length - 1].y - pts[0].y).toLocaleString("de-DE", { maximumFractionDigits: 1 })} {field[3]} seit {fmtDate(pts[0].x, { day: "numeric", month: "short" })}</div>}
        </div>
        <LineChart points={pts} unit={field[3]} label={field[2]} />
        {pts.length > 0 && <ValueTable rows={pts} unit={field[3]} />}
      </div>
      <form className="card hl" onSubmit={save}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>Werte eintragen</div>
        <label className="field">Datum<input className="input" type="date" value={f.date} max={todayIso()} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <div className="grid2">
          {BODY.map(([, key, l, u]) => (
            <label key={key} className="field">{l} ({u})<input className="input" inputMode="decimal" value={f[key] ?? ""} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></label>
          ))}
        </div>
        <div className="small muted">Leere Felder bleiben, wie sie sind. Pro Tag gibt es einen Eintrag.</div>
        <button className="btn">Speichern</button>
      </form>
      {data.entries.length > 0 && (
        <details className="card">
          <summary style={{ fontWeight: 600, cursor: "pointer" }}>Alle Einträge</summary>
          {data.entries.map((r) => (
            <div key={r.id} className="between small">
              <span className="grow">{fmtDate(r.date, { day: "numeric", month: "short", year: "2-digit" })} · {BODY.filter(([k]) => r[k] != null).map(([k, , l, u]) => `${l} ${(r[k] as number).toLocaleString("de-DE")} ${u}`).join(", ")}</span>
              <button className="linkbtn muted" aria-label="Eintrag löschen" onClick={() => confirm("Eintrag löschen?") && api(`/body/${r.id}`, { method: "DELETE" }).then(reload)}>×</button>
            </div>
          ))}
        </details>
      )}
    </>
  );
}

// ---------- Übungsbibliothek ----------

export function LibCard({ e }: { e: LibExercise }) {
  return (
    <div className="card" style={{ gap: 6 }}>
      <div className="between"><div style={{ fontWeight: 600 }}>{e.name}</div><div className="small muted">{e.group} · {e.equipment}</div></div>
      <div className="small" style={{ lineHeight: 1.5 }}>{e.how}</div>
      <div className="small muted" style={{ lineHeight: 1.5 }}>Tipp: {e.tips}</div>
    </div>
  );
}

export function LibSheet({ name, onClose }: { name: string; onClose: () => void }) {
  const e = findExercise(name);
  return (
    <Sheet title={name} onClose={onClose}>
      {e ? <LibCard e={e} /> : <div className="small muted">Zu dieser Übung gibt es noch keine Anleitung in der Bibliothek.</div>}
    </Sheet>
  );
}

function Library() {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const list = LIBRARY.filter((e) => (!group || e.group === group) && (!q || (e.name + e.group + e.equipment).toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <RoutineList />
      <input className="input" placeholder="Übung suchen" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <button className={"pill" + (!group ? " on" : "")} onClick={() => setGroup(null)}>Alle</button>
        {MUSCLE_GROUPS.map((g) => <button key={g} className={"pill" + (group === g ? " on" : "")} onClick={() => setGroup(g)}>{g}</button>)}
      </div>
      {list.map((e) => <LibCard key={e.name} e={e} />)}
      {list.length === 0 && <div className="empty">Nichts gefunden.</div>}
    </>
  );
}

// ---------- Verletzungs-Tagebuch ----------

type Injury = { id: number; area: string; note: string | null; start_date: string; end_date: string | null; exercises: string[]; active: boolean };

function Injuries({ notify }: { notify: Notify }) {
  const { data, error, reload } = useLoad<{ injuries: Injury[] }>("/injuries");
  const [area, setArea] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [ex, setEx] = useState<string[]>([]);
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
  const pickArea = (a: string) => (setArea(a), setEx(INJURY_AREAS[a].exercises));
  return (
    <>
      <div className="small muted" style={{ lineHeight: 1.45 }}>
        Solange ein Eintrag offen ist, kommen die betroffenen Übungen beim Start eines Plans nicht in den Kraft-Log und sind dort ausgegraut. Bei Schmerzen bitte ärztlich abklären lassen.
      </div>
      {data.injuries.map((i) => (
        <div key={i.id} className={"card" + (i.active ? " hint-rest" : "")}>
          <div className="between">
            <div style={{ fontWeight: 600 }}>{i.area}</div>
            <div className="small muted">seit {fmtDate(i.start_date, { day: "numeric", month: "short" })}{i.end_date ? `, verheilt ${fmtDate(i.end_date, { day: "numeric", month: "short" })}` : ""}</div>
          </div>
          {i.note && <div className="small">{i.note}</div>}
          {i.active && i.exercises.length > 0 && <div className="small muted">Pausiert: {i.exercises.join(", ")}</div>}
          {i.active && INJURY_AREAS[i.area]?.running && <div className="small muted">Beim Laufen lieber kürzer und flach, oder Rad und Schwimmen.</div>}
          <div className="row">
            {i.active ? <button className="btn small" onClick={() => run(() => api(`/injuries/${i.id}`, { method: "PATCH", body: { healed: true } }), "Gute Besserung gehabt 💪")}>Verheilt</button>
              : <button className="btn ghost small" onClick={() => run(() => api(`/injuries/${i.id}`, { method: "PATCH", body: { healed: false } }))}>Wieder offen</button>}
            <button className="btn danger small" onClick={() => confirm("Eintrag löschen?") && run(() => api(`/injuries/${i.id}`, { method: "DELETE" }))}>Löschen</button>
          </div>
        </div>
      ))}
      <div className="card hl">
        <div style={{ fontWeight: 600, fontSize: 14 }}>Neuer Eintrag</div>
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {Object.keys(INJURY_AREAS).map((a) => <button key={a} className={"pill" + (area === a ? " on" : "")} onClick={() => pickArea(a)}>{a}</button>)}
        </div>
        {area && (
          <>
            <label className="field">Notiz<input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Ziehen beim Treppensteigen" /></label>
            <div className="label">Diese Übungen pausieren</div>
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              {LIBRARY.filter((l) => INJURY_AREAS[area].exercises.includes(l.name) || ex.includes(l.name)).map((l) => (
                <button key={l.name} className={"pill" + (ex.includes(l.name) ? " on" : "")} onClick={() => setEx(ex.includes(l.name) ? ex.filter((x) => x !== l.name) : [...ex, l.name])}>{l.name}</button>
              ))}
            </div>
            <button className="btn" onClick={() => run(() => api("/injuries", { body: { area, note, exercises: ex } }), "Eingetragen").then(() => (setArea(null), setNote("")))}>Eintragen</button>
          </>
        )}
      </div>
    </>
  );
}
