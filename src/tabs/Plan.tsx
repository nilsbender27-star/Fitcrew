import { useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { Bar, Loading, TYPE_LABEL, todayIso, useLoad } from "../util";
import { addDays } from "../../shared/logic";
import { LIBRARY, pausedBy } from "../../shared/library";
import { doneVolume, setsLabel, setsOf, type SetRow } from "../../shared/sets";
import { HintCard, type DayData } from "./DayPlanner";
import Progress, { LibSheet } from "./Progress";
import { GeneratorSheet, RestTimer, SessionSheet, VoiceButton, parseSpoken, restDefault, useInjuries } from "./PlanExtras";

type Session = { id: number; date: string; kind: string; title: string; detail: string | null; done: number; plan_id: number | null; coach_note: string | null; template_id: number | null; time: string | null; duration_min: number | null; note: string | null };
type PlanT = { id: number; title: string; goal: string | null; goal_date: string | null; mine: boolean; members: { id: number; name: string; done: number; total: number }[] };
type PlanData = { weekStart: string; sessions: Session[]; plans: PlanT[]; coach: { message: string } | null; hint: DayData["hint"] };
type Exercise = { id: number; session_id: number | null; name: string; sets: number; reps: number; weight_kg: number; done_sets: number; set_detail: string | null };
type Workout = { id: number; title: string; done: number; template_id: number | null };
/** Eine schon mal eingetragene Übung mit den Werten vom letzten Mal. */
type Known = { name: string; sets: number; reps: number; last_kg: number; set_detail: string | null; best_kg: number; times: number; last: string };

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const KINDS = ["run", "strength", "ride", "swim", "mobility", "rest"];

type TplExercise = { name: string; sets: number; reps: number; weightKg: number; perSet: SetRow[] | null };
type Template = { id: number; name: string; kind: string; note: string | null; last_used: string | null; exercises: TplExercise[] };
/** Ein Satz im Formular, als Text, damit Felder auch mal leer sein dürfen. */
type SetDraft = { reps: string; kg: string };
type Draft = { id?: number; name: string; kind: string; note: string; exercises: { name: string; sets: SetDraft[] }[] };
type Seg = "plan" | "templates" | "strength" | "progress";
type Nav = { go: (seg: Seg, logDate?: string) => void; editDraft: (d: Draft) => void; progress: (exercise: string) => void };

const TPL_KINDS = ["strength", "run", "ride", "swim", "mobility"];
const kgLabel = (kg: number) => (kg ? `${kg.toLocaleString("de-DE")} kg` : "KG");
const fmtKg = (v: number) => (v ? String(v).replace(".", ",") : "");
const toSetDrafts = (rows: SetRow[]): SetDraft[] => rows.map((r) => ({ reps: String(r.reps), kg: fmtKg(r.kg) }));
const fromSetDrafts = (rows: SetDraft[]) => rows.map((r) => ({ reps: Number(r.reps), kg: Number((r.kg || "0").replace(",", ".")) }));
const tplSets = (e: TplExercise): SetRow[] => e.perSet ?? setsOf({ sets: e.sets, reps: e.reps, weight_kg: e.weightKg });
const knownSets = (k: Known): SetRow[] => setsOf({ sets: k.sets, reps: k.reps, weight_kg: k.last_kg, set_detail: k.set_detail });
const blankSets = (reps = "10", n = 3): SetDraft[] => Array.from({ length: n }, () => ({ reps, kg: "" }));

/**
 * Sätze einzeln eingeben: pro Satz Wiederholungen und Gewicht. Eine Änderung zieht in die folgenden Sätze mit,
 * solange die dort noch denselben Wert hatten. So reicht bei gleichen Sätzen ein Eintrag, und eine Pyramide
 * (12/10/8) tippt man Satz für Satz von oben nach unten.
 */
function SetRowsEditor({ rows, onChange, label }: { rows: SetDraft[]; onChange: (rows: SetDraft[]) => void; label: string }) {
  const set = (i: number, key: keyof SetDraft, value: string) => {
    const old = rows[i]![key];
    onChange(rows.map((r, j) => (j === i || (j > i && r[key] === old) ? { ...r, [key]: value } : r)));
  };
  return (
    <div className="set-rows">
      <span className="small muted">Satz</span><span className="small muted">Wdh.</span><span className="small muted">kg</span><span />
      {rows.map((r, i) => (
        <div key={i} style={{ display: "contents" }}>
          <span className="set-no">{i + 1}</span>
          <input className="input" inputMode="numeric" aria-label={`${label}, Satz ${i + 1}: Wiederholungen`} value={r.reps} onChange={(e) => set(i, "reps", e.target.value)} />
          <input className="input" inputMode="decimal" aria-label={`${label}, Satz ${i + 1}: Gewicht in kg`} value={r.kg} placeholder="0" onChange={(e) => set(i, "kg", e.target.value)} />
          <button type="button" className="btn ghost small" aria-label={`Satz ${i + 1} entfernen`} disabled={rows.length <= 1} onClick={() => onChange(rows.filter((_, j) => j !== i))}>−</button>
        </div>
      ))}
      <button type="button" className="btn ghost small set-add" onClick={() => onChange([...rows, { ...(rows.at(-1) ?? { reps: "10", kg: "" }) }])}>+ Satz</button>
    </div>
  );
}

export default function Plan(props: TabProps) {
  // Die Startseite kann direkt einen Bereich öffnen, z. B. den Kraft-Log
  const [seg, setSeg] = useState<Seg>(() => {
    const open = sessionStorage.getItem("fitcrew-plan-open");
    sessionStorage.removeItem("fitcrew-plan-open");
    return open === "strength" || open === "templates" || open === "progress" ? open : "plan";
  });
  const [logDate, setLogDate] = useState(todayIso());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [exercise, setExercise] = useState<string | null>(null);
  const nav: Nav = {
    go: (next, d) => (d && setLogDate(d), setSeg(next), window.scrollTo(0, 0)),
    editDraft: (d) => (setDraft(d), setSeg("templates"), window.scrollTo(0, 0)),
    progress: (name) => (setExercise(name), setSeg("progress"), window.scrollTo(0, 0)),
  };
  return (
    <>
      <div className="seg">
        <button className={seg === "plan" ? "on" : ""} onClick={() => setSeg("plan")}>Woche</button>
        <button className={seg === "templates" ? "on" : ""} onClick={() => setSeg("templates")}>Meine Pläne</button>
        <button className={seg === "strength" ? "on" : ""} onClick={() => setSeg("strength")}>Kraft-Log</button>
        <button className={seg === "progress" ? "on" : ""} onClick={() => (setExercise(null), setSeg("progress"))}>Statistik</button>
      </div>
      {seg === "plan" && <Week {...props} nav={nav} />}
      {seg === "templates" && <Templates {...props} nav={nav} draft={draft} setDraft={setDraft} />}
      {seg === "strength" && <Strength {...props} nav={nav} date={logDate} setDate={setLogDate} />}
      {seg === "progress" && <Progress key={exercise ?? ""} notify={props.notify} initialExercise={exercise} />}
    </>
  );
}

/** Startet einen gespeicherten Plan an einem Tag. Kraftpläne öffnen danach den Kraft-Log. */
async function startTemplate(t: Template, date: string, nav: Nav, notify: (m: string) => void) {
  try {
    const r = await api<{ existing: boolean; skipped?: string[] }>(`/templates/${t.id}/start`, { body: { date } });
    if (t.exercises.length) {
      const skip = r.skipped?.length ? `. Pausiert wegen Verletzung: ${r.skipped.join(", ")}` : "";
      notify((r.existing ? `${t.name} läuft schon, weiter geht's` : `${t.name} gestartet`) + skip);
      nav.go("strength", date);
    } else {
      notify(r.existing ? "Ist schon im Plan" : `${t.name} steht im Plan`);
      nav.go("plan");
    }
  } catch (e) {
    notify((e as Error).message);
  }
}

function Templates({ notify, nav, draft, setDraft }: TabProps & { nav: Nav; draft: Draft | null; setDraft: (d: Draft | null) => void }) {
  const { data, error, reload } = useLoad<{ templates: Template[] }>("/templates");
  const [busy, setBusy] = useState<number | null>(null);
  const [gen, setGen] = useState(false);
  if (draft) return <TemplateEditor draft={draft} notify={notify} onDone={() => (setDraft(null), reload())} />;
  if (!data) return <Loading error={error} />;
  const t = todayIso();
  const blank: Draft = { name: "", kind: "strength", note: "", exercises: [{ name: "", sets: blankSets() }] };
  return (
    <>
      {data.templates.length === 0 && (
        <div className="empty">
          Hier speicherst du feste Trainingspläne, zum Beispiel „Push“, „Pull“ und „Beine“, mit Übungen, Sätzen, Wiederholungen und Gewicht.
          Danach reicht ein Tipp auf <b>Starten</b>, und alles steht vorausgefüllt im Kraft-Log zum Abhaken.
        </div>
      )}
      {data.templates.map((p) => (
        <div key={p.id} className="card">
          <div className="between">
            <div className="grow">
              <div className="small muted">
                {[TYPE_LABEL[p.kind] ?? p.kind, p.last_used ? `${p.last_used > t ? "geplant" : "zuletzt"} ${p.last_used === t ? "heute" : new Date(p.last_used + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short" })}` : "noch nie gestartet"].join(" · ")}
              </div>
              <div className="title">{p.name}</div>
            </div>
            <button className="btn ghost small" onClick={() => setDraft(toDraft(p))}>Bearbeiten</button>
          </div>
          {p.note && <div className="small muted">{p.note}</div>}
          {p.exercises.length > 0 && (
            <div className="tpl-list">
              {p.exercises.map((e, i) => (
                <div key={i} className="between small">
                  <span className="grow">{e.name}</span>
                  <span className="muted">{setsLabel(tplSets(e))}</span>
                </div>
              ))}
            </div>
          )}
          <button className="btn" disabled={busy === p.id} onClick={async () => (setBusy(p.id), await startTemplate(p, t, nav, notify), setBusy(null))}>
            Training starten
          </button>
        </div>
      ))}
      <button className="btn ghost" onClick={() => setDraft(blank)}>+ Neuer Trainingsplan</button>
      <button className="btn" onClick={() => setGen(true)}>✨ Plan erstellen lassen</button>
      {gen && <GeneratorSheet notify={notify} onClose={() => setGen(false)} onDone={() => (reload(), nav.go("plan"))} />}
    </>
  );
}

const toDraft = (p: Template): Draft => ({
  id: p.id, name: p.name, kind: p.kind, note: p.note ?? "",
  exercises: p.exercises.map((e) => ({ name: e.name, sets: toSetDrafts(tplSets(e)) })),
});

function TemplateEditor({ draft, notify, onDone }: { draft: Draft; notify: (m: string) => void; onDone: () => void }) {
  const [f, setF] = useState(draft);
  const recent = useLoad<{ recent: Known[] }>(`/exercises?date=${todayIso()}`);
  const [showAll, setShowAll] = useState(false);
  // Gemerkte Übungen mit einem Tipp einfügen, mit den Werten vom letzten Mal. Eine leere letzte Zeile wird dabei ersetzt.
  const insert = (k: Known) => {
    const row = { name: k.name, sets: toSetDrafts(knownSets(k)) };
    const ex = f.exercises.at(-1)?.name.trim() === "" ? f.exercises.slice(0, -1) : f.exercises;
    setF({ ...f, exercises: [...ex, row, { name: "", sets: blankSets(String(k.reps), k.sets) }] });
  };
  const inDraft = new Set(f.exercises.map((x) => x.name.trim().toLowerCase()));
  const known = (recent.data?.recent ?? []).filter((k) => !inDraft.has(k.name.toLowerCase()));
  const setEx = (i: number, patch: Partial<Draft["exercises"][number]>) => setF({ ...f, exercises: f.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const move = (i: number, d: -1 | 1) => {
    const ex = [...f.exercises];
    [ex[i], ex[i + d]] = [ex[i + d]!, ex[i]!];
    setF({ ...f, exercises: ex });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const exercises = f.exercises.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), perSet: fromSetDrafts(x.sets) }));
    try {
      const b = { name: f.name, kind: f.kind, note: f.note, exercises };
      if (f.id) await api(`/templates/${f.id}`, { method: "PUT", body: b });
      else await api("/templates", { body: b });
      notify("Plan gespeichert");
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  const remove = async () => {
    if (!f.id || !confirm(`„${f.name}“ löschen? Bisherige Trainings bleiben im Kraft-Log.`)) return;
    try {
      await api(`/templates/${f.id}`, { method: "DELETE" });
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>{f.id ? "Plan bearbeiten" : "Neuer Trainingsplan"}</div>
      <div className="grid2">
        <label className="field">Name<input className="input" required value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="z. B. Push" /></label>
        <label className="field">Art
          <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            {TPL_KINDS.map((k) => <option key={k} value={k}>{TYPE_LABEL[k]}</option>)}
          </select>
        </label>
      </div>
      <label className="field">Notiz<input className="input" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={f.kind === "strength" ? "z. B. 90 s Pause zwischen den Sätzen" : "z. B. 6 × 800 m in 4:30 /km"} /></label>
      <div className="label">Übungen</div>
      <datalist id="tpl-recent">{recent.data?.recent.map((r) => <option key={r.name} value={r.name} />)}</datalist>
      {f.exercises.map((x, i) => (
        <div key={i} className="tpl-ex">
          <div className="row">
            <input className="input grow" list="tpl-recent" aria-label={`Übung ${i + 1}`} value={x.name} maxLength={80} placeholder="z. B. Bankdrücken"
              onChange={(e) => {
                const r = recent.data?.recent.find((y) => y.name === e.target.value);
                // Gemerkte Übung gewählt: Sätze vom letzten Mal übernehmen, außer es stehen schon Gewichte drin
                setEx(i, r ? { name: r.name, sets: x.sets.some((y) => y.kg) ? x.sets : toSetDrafts(knownSets(r)) } : { name: e.target.value });
              }} />
            <button type="button" className="btn ghost small" aria-label="Nach oben" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="btn danger small" aria-label="Übung entfernen" onClick={() => setF({ ...f, exercises: f.exercises.filter((_, j) => j !== i) })}>×</button>
          </div>
          <SetRowsEditor rows={x.sets} label={x.name || `Übung ${i + 1}`} onChange={(sets) => setEx(i, { sets })} />
        </div>
      ))}
      <button type="button" className="btn ghost small" onClick={() => setF({ ...f, exercises: [...f.exercises, { name: "", sets: (f.exercises.at(-1)?.sets ?? blankSets()).map((y) => ({ reps: y.reps, kg: "" })) }] })}>
        + Übung
      </button>
      {known.length > 0 && (
        <>
          <div className="label">Schnell einfügen: deine Übungen mit den Werten vom letzten Mal</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {(showAll ? known : known.slice(0, 10)).map((k) => (
              <button type="button" key={k.name} className="pill known" onClick={() => insert(k)} aria-label={`${k.name} einfügen`}>
                + {k.name} <span className="muted">{setsLabel(knownSets(k))}</span>
              </button>
            ))}
            {!showAll && known.length > 10 && <button type="button" className="pill" onClick={() => setShowAll(true)}>Alle {known.length}</button>}
          </div>
        </>
      )}
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={onDone}>Abbrechen</button>
        <button className="btn">Speichern</button>
      </div>
      {f.id && <button type="button" className="btn danger small" onClick={remove}>Plan löschen</button>}
    </form>
  );
}

function Week({ notify, me, nav }: TabProps & { nav: Nav }) {
  const [week, setWeek] = useState(todayIso());
  const { data, error, reload } = useLoad<PlanData>(`/plan?week=${week}`);
  const [editing, setEditing] = useState(false);
  const [newPlan, setNewPlan] = useState(false);
  const [open, setOpen] = useState<Session | null>(null);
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
  const t = todayIso();
  const label = new Date(data.weekStart + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  return (
    <>
      {week <= t && addDays(data.weekStart, 6) >= t && <HintCard hint={data.hint} />}
      {open && <SessionSheet s={open} notify={notify} onClose={() => setOpen(null)} onChanged={reload} />}
      {data.plans.map((p) => (
        <div key={p.id} className="card">
          <div className="between">
            <div>
              <div className="small muted">{p.members.length > 1 ? `Gemeinsam mit ${p.members.filter((m) => m.id !== me.id).map((m) => m.name).join(", ")}` : "Dein Plan"}</div>
              <div className="title">{p.title}</div>
            </div>
            <button className="btn danger small" onClick={() => confirm(p.mine ? "Plan löschen?" : "Plan verlassen?") && run(() => api(`/plans/${p.id}`, { method: "DELETE" }))}>
              {p.mine ? "Löschen" : "Verlassen"}
            </button>
          </div>
          {(p.goal || p.goal_date) && <div className="small muted">{[p.goal, p.goal_date && `bis ${new Date(p.goal_date).toLocaleDateString("de-DE")}`].filter(Boolean).join(" · ")}</div>}
          {p.members.map((m) => (
            <div key={m.id} className="row small">
              <span style={{ width: 64 }} className="muted">{m.name}</span>
              <div className="grow"><Bar pct={m.total ? (m.done / m.total) * 100 : 0} me={m.id === me.id} /></div>
              <span className="muted">{m.done}/{m.total}</span>
            </div>
          ))}
        </div>
      ))}
      {newPlan ? <NewPlan onDone={() => (setNewPlan(false), reload())} notify={notify} /> : (
        <button className="btn ghost" onClick={() => setNewPlan(true)}>+ Neues Ziel oder gemeinsamer Plan</button>
      )}
      {data.coach && (
        <div className="card coach">
          <div className="small" style={{ fontWeight: 600, color: "var(--blue)" }}>Coach</div>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>{data.coach.message}</div>
          <button className="btn blue" onClick={() => run(() => api("/coach/apply", { body: {} }), "Plan angepasst")}>Vorschlag übernehmen</button>
        </div>
      )}
      <div className="between" style={{ alignItems: "center", marginTop: 4 }}>
        <div className="row">
          <button className="btn ghost small" aria-label="Vorige Woche" onClick={() => setWeek(addDays(data.weekStart, -7))}>‹</button>
          <div style={{ fontWeight: 600 }}>Woche ab {label}</div>
          <button className="btn ghost small" aria-label="Nächste Woche" onClick={() => setWeek(addDays(data.weekStart, 7))}>›</button>
        </div>
        <button className="btn ghost small" onClick={() => setEditing(!editing)}>{editing ? "Fertig" : "Bearbeiten"}</button>
      </div>
      {editing && <NewSession weekStart={data.weekStart} plans={data.plans} onDone={reload} notify={notify} nav={nav} />}
      {data.sessions.length === 0 && !editing && <div className="empty">Diese Woche ist noch leer. Tippe auf Bearbeiten, um Einheiten anzulegen.</div>}
      {data.sessions.map((s) => {
        const dow = DAYS[(new Date(s.date + "T12:00:00").getDay() + 6) % 7];
        const status = s.done ? "erledigt" : s.date === t ? "heute" : s.date < t ? "verpasst" : "offen";
        const color = s.done ? "var(--green)" : s.date === t ? "var(--accent)" : s.coach_note ? "var(--blue)" : "var(--muted)";
        return (
          <div key={s.id} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: "12px 14px" }}>
            <div className="display" style={{ width: 30, fontWeight: 700, color: "var(--muted)" }}>{dow}</div>
            <button className="grow linkbtn" style={{ textDecoration: "none" }} onClick={() => setOpen(s)} aria-label={`${s.title}: Details, Uhrzeit, Notiz und Fotos`}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{s.title}{s.note ? " 📝" : ""}</div>
              <div className="small muted">{[s.time ? `${s.time} Uhr` : null, TYPE_LABEL[s.kind] ?? s.kind, s.detail, s.coach_note].filter(Boolean).join(" · ")}</div>
            </button>
            {!editing && s.template_id != null && s.kind === "strength" && (
              <button className="btn ghost small" onClick={() => nav.go("strength", s.date)}>Öffnen</button>
            )}
            {editing ? (
              <button className="btn danger small" aria-label="Einheit löschen" onClick={() => run(() => api(`/sessions/${s.id}`, { method: "DELETE" }))}>×</button>
            ) : (
              <button className="btn ghost small" style={{ color, borderColor: "transparent" }} onClick={() => run(() => api(`/sessions/${s.id}`, { method: "PATCH", body: { done: !s.done } }))}>
                {status}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

function NewSession({ weekStart, plans, onDone, notify, nav }: { weekStart: string; plans: PlanT[]; onDone: () => void; notify: (m: string) => void; nav: Nav }) {
  const t = todayIso();
  const templates = useLoad<{ templates: Template[] }>("/templates");
  const [tplDate, setTplDate] = useState(t >= weekStart && t <= addDays(weekStart, 6) ? t : weekStart);
  const dayOptions = DAYS.map((d, i) => <option key={d} value={addDays(weekStart, i)}>{d}, {new Date(addDays(weekStart, i) + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })}</option>);
  const schedule = async (tpl: Template) => {
    try {
      const r = await api<{ existing: boolean }>(`/templates/${tpl.id}/start`, { body: { date: tplDate } });
      notify(r.existing ? "Steht an dem Tag schon im Plan" : `${tpl.name} eingeplant`);
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  const [f, setF] = useState({ date: t >= weekStart && t <= addDays(weekStart, 6) ? t : weekStart, kind: "run", title: "", detail: "", plan: plans[0]?.id ? String(plans[0].id) : "", time: "", duration: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/sessions", { body: { date: f.date, kind: f.kind, title: f.title.trim() || TYPE_LABEL[f.kind], detail: f.detail, planId: f.plan ? Number(f.plan) : null, time: f.time || null, durationMin: f.duration ? Number(f.duration) : null } });
      setF({ ...f, title: "", detail: "" });
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <>
    <div className="card hl">
      <div style={{ fontWeight: 600, fontSize: 14 }}>Gespeicherten Plan einplanen</div>
      {templates.data && templates.data.templates.length === 0 ? (
        <div className="small muted">
          Noch keine festen Pläne. <button type="button" className="linkbtn" onClick={() => nav.go("templates")}>Unter „Meine Pläne“ anlegen</button>
        </div>
      ) : (
        <>
          <label className="field">Tag<select className="input" value={tplDate} onChange={(e) => setTplDate(e.target.value)}>{dayOptions}</select></label>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {templates.data?.templates.map((tpl) => <button type="button" key={tpl.id} className="pill" onClick={() => schedule(tpl)}>+ {tpl.name}</button>)}
          </div>
        </>
      )}
    </div>
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Eigene Einheit anlegen</div>
      <div className="grid2">
        <label className="field">Tag
          <select className="input" value={f.date} onChange={set("date")}>
            {dayOptions}
          </select>
        </label>
        <label className="field">Art
          <select className="input" value={f.kind} onChange={set("kind")}>
            {KINDS.map((k) => <option key={k} value={k}>{TYPE_LABEL[k]}</option>)}
          </select>
        </label>
      </div>
      <label className="field">Titel<input className="input" value={f.title} onChange={set("title")} placeholder="z. B. Intervalle oder Oberkörper Push" maxLength={120} /></label>
      <label className="field">Details<input className="input" value={f.detail} onChange={set("detail")} placeholder="z. B. 6 × 800 m in 4:30 /km" maxLength={300} /></label>
      <div className="grid2">
        <label className="field">Uhrzeit (optional)<input className="input" type="time" value={f.time} onChange={set("time")} /></label>
        <label className="field">Dauer in min (optional)<input className="input" inputMode="numeric" value={f.duration} onChange={set("duration")} placeholder="60" /></label>
      </div>
      <div className="small muted">Ohne Uhrzeit schlägt dir der Tagesplaner im Kalender eine passende Zeit vor.</div>
      {plans.length > 0 && (
        <label className="field">Gehört zu
          <select className="input" value={f.plan} onChange={set("plan")}>
            <option value="">keinem Plan</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
      )}
      <button className="btn">Zum Plan hinzufügen</button>
    </form>
    </>
  );
}

function NewPlan({ onDone, notify }: { onDone: () => void; notify: (m: string) => void }) {
  const friends = useLoad<{ friends: { id: number; name: string }[] }>("/friends");
  const [f, setF] = useState({ title: "", goal: "", goalDate: "" });
  const [members, setMembers] = useState<number[]>([]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/plans", { body: { title: f.title, goal: f.goal, goalDate: f.goalDate || null, memberIds: members } });
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Neues Ziel</div>
      <label className="field">Name<input className="input" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="z. B. Halbmarathon im April" maxLength={120} /></label>
      <div className="grid2">
        <label className="field">Ziel<input className="input" value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} placeholder="unter 1:45" maxLength={200} /></label>
        <label className="field">Datum<input className="input" type="date" value={f.goalDate} onChange={(e) => setF({ ...f, goalDate: e.target.value })} /></label>
      </div>
      {!!friends.data?.friends.length && (
        <>
          <div className="label">Wer macht mit?</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {friends.data.friends.map((fr) => (
              <button type="button" key={fr.id} className={"pill" + (members.includes(fr.id) ? " on" : "")}
                onClick={() => setMembers(members.includes(fr.id) ? members.filter((x) => x !== fr.id) : [...members, fr.id])}>
                {fr.name}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={onDone}>Abbrechen</button>
        <button className="btn">Anlegen</button>
      </div>
    </form>
  );
}

function Strength({ notify, nav, date, setDate }: TabProps & { nav: Nav; date: string; setDate: (d: string) => void }) {
  const { data, error, reload, setData } = useLoad<{ exercises: Exercise[]; workouts: Workout[]; recent: Known[] }>(`/exercises?date=${date}`);
  const templates = useLoad<{ templates: Template[] }>("/templates");
  const [f, setF] = useState({ name: "", sets: "3", reps: "10", kg: "" });
  const [edit, setEdit] = useState<{ id: number; rows: SetDraft[] } | null>(null);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const injuries = useInjuries();
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  if (!data) return <Loading error={error} />;
  const ex = data.exercises;
  const done = ex.reduce((a, e) => a + Math.min(e.done_sets, e.sets), 0);
  const total = ex.reduce((a, e) => a + e.sets, 0);
  const volume = ex.reduce((a, e) => a + doneVolume(e), 0);
  const toggleSet = (e: Exercise, i: number) => {
    const next = i < e.done_sets && e.done_sets === i + 1 ? i : i + 1;
    const exercises = ex.map((x) => (x.id === e.id ? { ...x, done_sets: next } : x));
    const workouts = data.workouts.map((w) => (w.id === e.session_id ? { ...w, done: exercises.filter((x) => x.session_id === w.id).every((x) => x.done_sets >= x.sets) ? 1 : 0 } : w));
    setData({ ...data, exercises, workouts });
    const finished = e.session_id && workouts.find((w) => w.id === e.session_id)?.done && !data.workouts.find((w) => w.id === e.session_id)?.done;
    if (finished) notify("Training geschafft 💪");
    // Pausen-Timer nach jedem geschafften Satz, außer nach dem letzten des Trainings
    const allDone = exercises.every((x) => x.done_sets >= x.sets);
    setRestEnd(next > e.done_sets && !finished && !allDone ? Date.now() + restDefault() * 1000 : null);
    api(`/exercises/${e.id}`, { method: "PATCH", body: { doneSets: next } }).catch((err) => (notify(err.message), reload()));
  };
  const saveEdit = async (e: Exercise) => {
    if (!edit) return;
    await run(() => api(`/exercises/${e.id}`, { method: "PATCH", body: { perSet: fromSetDrafts(edit.rows) } }));
    setEdit(null);
  };
  const post = async (b: { name: string; sets?: number; reps?: number; weightKg?: number; perSet?: SetRow[] }) => {
    try {
      const r = await api<{ name: string; isNew: boolean }>("/exercises", { body: { date, ...b } });
      if (r.isNew) notify(`„${r.name}“ gemerkt. Nächstes Mal reicht ein Tipp.`);
      reload();
      return true;
    } catch (err) {
      notify((err as Error).message);
      return false;
    }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await post({ name: f.name, sets: Number(f.sets), reps: Number(f.reps), weightKg: Number((f.kg || "0").replace(",", ".")) })) setF({ ...f, name: "", kg: "" });
  };
  // Gemerkte Übungen: ein Tipp legt sie mit den Werten vom letzten Mal an
  const quick = (k: Known) => post({ name: k.name, perSet: knownSets(k) });
  const fillFrom = (k: Known | undefined, name: string) =>
    setF(k ? { name: k.name, sets: String(k.sets), reps: String(k.reps), kg: k.last_kg ? String(k.last_kg).replace(".", ",") : "" } : { ...f, name });
  const q = f.name.trim().toLowerCase();
  const inLog = new Set(ex.map((e) => e.name.toLowerCase()));
  const known = data.recent.filter((k) => !inLog.has(k.name.toLowerCase()) && (!q || k.name.toLowerCase().includes(q)));
  const shown = showAll || q ? known : known.slice(0, 8);
  const libHits = q.length >= 2 ? LIBRARY.filter((l) => l.name.toLowerCase().includes(q) && !data.recent.some((k) => k.name.toLowerCase() === l.name.toLowerCase())).slice(0, 6) : [];
  const loose = ex.filter((e) => !data.workouts.some((w) => w.id === e.session_id));
  const startable = (templates.data?.templates ?? []).filter((t) => t.exercises.length && !data.workouts.some((w) => w.template_id === t.id));

  const exerciseCard = (e: Exercise, fromPlan: boolean) => (
    <div key={e.id} className={"card" + (pausedBy(e.name, injuries) ? " dim" : "")} style={{ padding: 14, gap: 8 }}>
      <div className="row">
        <div className="grow">
          <div style={{ fontWeight: 600, fontSize: 15 }}>
            {e.name}{" "}
            <button className="linkbtn small muted" style={{ textDecoration: "none" }} aria-label={`Anleitung zu ${e.name}`} onClick={() => setInfo(e.name)}>ⓘ</button>{" "}
            <button className="linkbtn small muted" style={{ textDecoration: "none" }} aria-label={`Fortschritt bei ${e.name}`} onClick={() => nav.progress(e.name)}>📈</button>
          </div>
          {pausedBy(e.name, injuries) && <div className="small" style={{ color: "var(--orange)" }}>pausiert wegen {pausedBy(e.name, injuries)}</div>}
          <button className="linkbtn small muted" onClick={() => setEdit(edit?.id === e.id ? null : { id: e.id, rows: toSetDrafts(setsOf(e)) })}>
            {setsLabel(setsOf(e))} ✎
          </button>
        </div>
        <button className="btn ghost small" style={{ color: "var(--accent)" }} onClick={() => run(() => api(`/exercises/${e.id}`, { method: "PATCH", body: { sets: e.sets + 1 } }))}>+ Satz</button>
        <button className="btn danger small" aria-label="Übung löschen" onClick={() => run(() => api(`/exercises/${e.id}`, { method: "DELETE" }))}>×</button>
      </div>
      {edit?.id === e.id && (
        <div className="tpl-ex">
          <SetRowsEditor rows={edit.rows} label={e.name} onChange={(rows) => setEdit({ ...edit, rows })} />
          <div className="grid2">
            <button className="btn ghost small" onClick={() => setEdit(null)}>Abbrechen</button>
            <button className="btn small" onClick={() => saveEdit(e)}>Speichern</button>
          </div>
          {fromPlan && <div className="small muted">Wird auch im Plan gespeichert, fürs nächste Training.</div>}
        </div>
      )}
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {setsOf(e).map((r, i) => (
          <button key={i} className={"set" + (i < e.done_sets ? " done" : "")} onClick={() => toggleSet(e, i)}>
            {r.reps} × {kgLabel(r.kg)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <div className="row">
        <label className="field grow">Tag<input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      </div>
      {startable.length > 0 && (
        <div className="card hl">
          <div style={{ fontWeight: 600, fontSize: 14 }}>Plan starten</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {startable.map((t) => <button key={t.id} className="pill" onClick={() => startTemplate(t, date, { ...nav, go: () => reload() }, notify)}>▶ {t.name}</button>)}
          </div>
        </div>
      )}
      <div className="card grid3" style={{ display: "grid" }}>
        <div><div className="label">Sätze erledigt</div><div className="value">{done} / {total}</div></div>
        <div><div className="label">Volumen</div><div className="value">{volume.toLocaleString("de-DE")} kg</div></div>
        <div><div className="label">Übungen</div><div className="value">{ex.length}</div></div>
      </div>
      <button className="linkbtn small muted" style={{ alignSelf: "flex-start" }} onClick={() => nav.progress("")}>📈 Deine Statistik: Fortschritt pro Übung</button>
      {ex.length > 0 && <div className="small muted">Satz antippen, wenn er geschafft ist. Gewicht oder Wiederholungen änderst du mit ✎, auch für jeden Satz einzeln.</div>}
      {data.workouts.map((w) => (
        <div key={w.id} style={{ display: "contents" }}>
          <div className="between section">
            <span className="title">{w.title}</span>
            <span className="small" style={{ color: w.done ? "var(--green)" : "var(--muted)" }}>{w.done ? "geschafft" : "läuft"}</span>
          </div>
          {!!w.done && (
            <button className="btn ghost small" onClick={() => api(`/sessions/${w.id}/share`, { body: {} }).then(() => notify("Im Feed geteilt, deine Freunde können reagieren"), (err) => notify(err.message))}>
              Im Feed teilen
            </button>
          )}
          {ex.filter((e) => e.session_id === w.id).map((e) => exerciseCard(e, w.template_id != null))}
        </div>
      ))}
      {data.workouts.length > 0 && loose.length > 0 && <div className="section">Weitere Übungen</div>}
      {loose.map((e) => exerciseCard(e, false))}
      {loose.length > 0 && (
        <button className="btn ghost small" onClick={() => nav.editDraft({
          name: "", kind: "strength", note: "",
          exercises: loose.map((e) => ({ name: e.name, sets: toSetDrafts(setsOf(e)) })),
        })}>
          Diese Übungen als festen Plan speichern
        </button>
      )}
      <form className="card hl" onSubmit={add}>
        <div className="between" style={{ alignItems: "center" }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Übung hinzufügen</div>
          <VoiceButton notify={notify} onText={(text) => {
            const p = parseSpoken(text);
            setF({ name: p.name ?? f.name, sets: p.sets ? String(p.sets) : f.sets, reps: p.reps ? String(p.reps) : f.reps, kg: p.kg != null ? String(p.kg).replace(".", ",") : f.kg });
            notify(`Verstanden: „${text}“`);
          }} />
        </div>
        {data.recent.length > 0 && !q && <div className="label">Deine Übungen: Tippen legt sie mit den Werten vom letzten Mal an</div>}
        {shown.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {shown.map((k) => (
              <button type="button" key={k.name} className="pill known" onClick={() => (quick(k), setF({ ...f, name: "" }))} aria-label={`${k.name} hinzufügen: ${setsLabel(knownSets(k))}`}>
                + {k.name} <span className="muted">{setsLabel(knownSets(k))}</span>
              </button>
            ))}
            {!q && !showAll && known.length > shown.length && <button type="button" className="pill" onClick={() => setShowAll(true)}>Alle {known.length}</button>}
          </div>
        )}
        <label className="field">{data.recent.length ? "Oder neue Übung" : "Übung"}
          <input className="input" required value={f.name} maxLength={80} autoComplete="off"
            onChange={(e) => {
              const k = data.recent.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
              fillFrom(k && k.name.length === e.target.value.length ? k : undefined, e.target.value);
            }} placeholder="z. B. Bankdrücken" />
        </label>
        {libHits.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {libHits.map((l) => <button type="button" key={l.name} className="pill" onClick={() => setF({ ...f, name: l.name })}>{l.name}</button>)}
          </div>
        )}
        <div className="grid3">
          <label className="field">Sätze<input className="input" inputMode="numeric" value={f.sets} onChange={(e) => setF({ ...f, sets: e.target.value })} /></label>
          <label className="field">Wdh.<input className="input" inputMode="numeric" value={f.reps} onChange={(e) => setF({ ...f, reps: e.target.value })} /></label>
          <label className="field">kg<input className="input" inputMode="decimal" value={f.kg} onChange={(e) => setF({ ...f, kg: e.target.value })} placeholder="0" /></label>
        </div>
        <button className="btn">Übung hinzufügen</button>
        <div className="small muted">Mit 🎤 kannst du sagen, z. B. „Bankdrücken 80 Kilo 10 Wiederholungen 3 Sätze“.</div>
      </form>
      <RestTimer endAt={restEnd} onChange={setRestEnd} />
      {info && <LibSheet name={info} onClose={() => setInfo(null)} />}
    </>
  );
}
