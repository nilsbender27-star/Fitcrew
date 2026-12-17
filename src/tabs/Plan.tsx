import { useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { Bar, Loading, TYPE_LABEL, todayIso, useLoad } from "../util";
import { addDays } from "../../shared/logic";
import Meetups from "./Meetups";

type Session = { id: number; date: string; kind: string; title: string; detail: string | null; done: number; plan_id: number | null; coach_note: string | null };
type PlanT = { id: number; title: string; goal: string | null; goal_date: string | null; mine: boolean; members: { id: number; name: string; done: number; total: number }[] };
type PlanData = { weekStart: string; sessions: Session[]; plans: PlanT[]; coach: { message: string } | null };
type Exercise = { id: number; name: string; sets: number; reps: number; weight_kg: number; done_sets: number };

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const KINDS = ["run", "strength", "ride", "swim", "mobility", "rest"];

export default function Plan(props: TabProps) {
  const [seg, setSeg] = useState<"plan" | "meet" | "strength">("plan");
  return (
    <>
      <div className="seg">
        <button className={seg === "plan" ? "on" : ""} onClick={() => setSeg("plan")}>Mein Plan</button>
        <button className={seg === "meet" ? "on" : ""} onClick={() => setSeg("meet")}>Gemeinsam</button>
        <button className={seg === "strength" ? "on" : ""} onClick={() => setSeg("strength")}>Kraft-Log</button>
      </div>
      {seg === "plan" ? <Week {...props} /> : seg === "meet" ? <Meetups {...props} /> : <Strength {...props} />}
    </>
  );
}

function Week({ notify, me }: TabProps) {
  const [week, setWeek] = useState(todayIso());
  const { data, error, reload } = useLoad<PlanData>(`/plan?week=${week}`);
  const [editing, setEditing] = useState(false);
  const [newPlan, setNewPlan] = useState(false);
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
      {editing && <NewSession weekStart={data.weekStart} plans={data.plans} onDone={reload} notify={notify} />}
      {data.sessions.length === 0 && !editing && <div className="empty">Diese Woche ist noch leer. Tippe auf Bearbeiten, um Einheiten anzulegen.</div>}
      {data.sessions.map((s) => {
        const dow = DAYS[(new Date(s.date + "T12:00:00").getDay() + 6) % 7];
        const status = s.done ? "erledigt" : s.date === t ? "heute" : s.date < t ? "verpasst" : "offen";
        const color = s.done ? "var(--green)" : s.date === t ? "var(--accent)" : s.coach_note ? "var(--blue)" : "var(--muted)";
        return (
          <div key={s.id} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: "12px 14px" }}>
            <div className="display" style={{ width: 30, fontWeight: 700, color: "var(--muted)" }}>{dow}</div>
            <div className="grow">
              <div style={{ fontWeight: 600, fontSize: 15 }}>{s.title}</div>
              <div className="small muted">{[TYPE_LABEL[s.kind] ?? s.kind, s.detail, s.coach_note].filter(Boolean).join(" · ")}</div>
            </div>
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

function NewSession({ weekStart, plans, onDone, notify }: { weekStart: string; plans: PlanT[]; onDone: () => void; notify: (m: string) => void }) {
  const t = todayIso();
  const [f, setF] = useState({ date: t >= weekStart && t <= addDays(weekStart, 6) ? t : weekStart, kind: "run", title: "", detail: "", plan: plans[0]?.id ? String(plans[0].id) : "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/sessions", { body: { date: f.date, kind: f.kind, title: f.title.trim() || TYPE_LABEL[f.kind], detail: f.detail, planId: f.plan ? Number(f.plan) : null } });
      setF({ ...f, title: "", detail: "" });
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Eigene Einheit anlegen</div>
      <div className="grid2">
        <label className="field">Tag
          <select className="input" value={f.date} onChange={set("date")}>
            {DAYS.map((d, i) => <option key={d} value={addDays(weekStart, i)}>{d}, {new Date(addDays(weekStart, i) + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })}</option>)}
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

function Strength({ notify }: TabProps) {
  const [date, setDate] = useState(todayIso());
  const { data, error, reload, setData } = useLoad<{ exercises: Exercise[]; recent: { name: string; best_kg: number }[] }>(`/exercises?date=${date}`);
  const [f, setF] = useState({ name: "", sets: "3", reps: "10", kg: "" });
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
  const done = ex.reduce((a, e) => a + e.done_sets, 0);
  const total = ex.reduce((a, e) => a + e.sets, 0);
  const volume = ex.reduce((a, e) => a + e.done_sets * e.reps * e.weight_kg, 0);
  const toggleSet = (e: Exercise, i: number) => {
    const next = i < e.done_sets && e.done_sets === i + 1 ? i : i + 1;
    setData({ ...data, exercises: ex.map((x) => (x.id === e.id ? { ...x, done_sets: next } : x)) });
    api(`/exercises/${e.id}`, { method: "PATCH", body: { doneSets: next } }).catch((err) => (notify(err.message), reload()));
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    await run(() => api("/exercises", { body: { date, name: f.name, sets: Number(f.sets), reps: Number(f.reps), weightKg: Number((f.kg || "0").replace(",", ".")) } }));
    setF({ ...f, name: "" });
  };
  return (
    <>
      <div className="row">
        <label className="field grow">Tag<input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      </div>
      <div className="card grid3" style={{ display: "grid" }}>
        <div><div className="label">Sätze erledigt</div><div className="value">{done} / {total}</div></div>
        <div><div className="label">Volumen</div><div className="value">{volume.toLocaleString("de-DE")} kg</div></div>
        <div><div className="label">Übungen</div><div className="value">{ex.length}</div></div>
      </div>
      {ex.length > 0 && <div className="small muted">Satz antippen, wenn er geschafft ist.</div>}
      {ex.map((e) => (
        <div key={e.id} className="card" style={{ padding: 14, gap: 8 }}>
          <div className="row">
            <div className="grow">
              <div style={{ fontWeight: 600, fontSize: 15 }}>{e.name}</div>
              <div className="small muted">{e.sets} Sätze · {e.reps} Wdh.{e.weight_kg ? ` · ${e.weight_kg} kg` : ""}</div>
            </div>
            <button className="btn ghost small" style={{ color: "var(--accent)" }} onClick={() => run(() => api(`/exercises/${e.id}`, { method: "PATCH", body: { sets: e.sets + 1 } }))}>+ Satz</button>
            <button className="btn danger small" aria-label="Übung löschen" onClick={() => run(() => api(`/exercises/${e.id}`, { method: "DELETE" }))}>×</button>
          </div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {Array.from({ length: e.sets }, (_, i) => (
              <button key={i} className={"set" + (i < e.done_sets ? " done" : "")} onClick={() => toggleSet(e, i)}>
                {e.reps} × {e.weight_kg ? `${e.weight_kg} kg` : "KG"}
              </button>
            ))}
          </div>
        </div>
      ))}
      <form className="card hl" onSubmit={add}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>Übung hinzufügen</div>
        <label className="field">Übung
          <input className="input" list="recent-ex" required value={f.name} maxLength={80}
            onChange={(e) => {
              const r = data.recent.find((x) => x.name === e.target.value);
              setF({ ...f, name: e.target.value, kg: r && !f.kg ? String(r.best_kg) : f.kg });
            }} placeholder="z. B. Bankdrücken" />
          <datalist id="recent-ex">{data.recent.map((r) => <option key={r.name} value={r.name} />)}</datalist>
        </label>
        <div className="grid3">
          <label className="field">Sätze<input className="input" inputMode="numeric" value={f.sets} onChange={(e) => setF({ ...f, sets: e.target.value })} /></label>
          <label className="field">Wdh.<input className="input" inputMode="numeric" value={f.reps} onChange={(e) => setF({ ...f, reps: e.target.value })} /></label>
          <label className="field">kg<input className="input" inputMode="decimal" value={f.kg} onChange={(e) => setF({ ...f, kg: e.target.value })} placeholder="0" /></label>
        </div>
        <button className="btn">Übung hinzufügen</button>
      </form>
    </>
  );
}
