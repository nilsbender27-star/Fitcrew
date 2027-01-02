import { useCallback, useState } from "react";
import type { TabProps } from "../App";
import { api } from "../api";
import { Bar, Loading, todayIso, useLoad } from "../util";
import { Sheet, fmtDate, num } from "../ui";
import { addDays } from "../../shared/logic";
import { ACTIVITY, FOODS, MEALS, NUTRITION_GOALS, SEX, portionOf, searchFoods, type Activity, type Food, type Meal, type Need, type NutritionGoal, type Sex } from "../../shared/nutrition";

type Portion = { name: string; grams: number | null; kcal: number; protein: number | null; carbs: number | null; fat: number | null };
type Entry = Portion & { id: number; meal: Meal };
type Profile = { sex: Sex; birth_date: string; height_cm: number; activity: Activity; training_h: number | null; goal: NutritionGoal };
export type NutritionData = {
  date: string; profile: Profile | null; weight: { date: string; weight_kg: number } | null; need: Need | null;
  entries: Entry[]; recent: Portion[]; week: { date: string; kcal: number }[];
};

const n0 = (v: number) => Math.round(v).toLocaleString("de-DE");
const de = (v: number) => String(v).replace(".", ",");

/** Ernährung: Bedarf ausrechnen und Essen eintragen. */
export default function Nutrition({ notify }: TabProps) {
  const today = todayIso();
  const [date, setDate] = useState(today);
  const { data, error, reload } = useLoad<NutritionData>(`/nutrition?date=${date}`);
  const [adding, setAdding] = useState<Meal | null>(null);
  const [editing, setEditing] = useState(false);
  const closeAdd = useCallback(() => setAdding(null), []);
  const closeEdit = useCallback(() => setEditing(false), []);
  if (!data) return <Loading error={error} />;
  const { need, entries } = data;
  const sum = (k: "kcal" | "protein" | "carbs" | "fat") => entries.reduce((a, e) => a + (e[k] ?? 0), 0);
  const eaten = sum("kcal");
  const left = need ? need.target - eaten : 0;

  const remove = async (e: Entry) => {
    try {
      await api(`/nutrition/entries/${e.id}`, { method: "DELETE" });
      reload();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  const days = Array.from({ length: 7 }, (_, i) => addDays(data.date, i - 6));
  const perDay = new Map(data.week.map((w) => [w.date, w.kcal]));
  const max = Math.max(need?.target ?? 0, ...data.week.map((w) => w.kcal), 1);

  return (
    <>
      <div className="between" style={{ alignItems: "center" }}>
        <button className="btn ghost small" aria-label="Tag zurück" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <div style={{ fontWeight: 600 }}>{date === today ? "Heute" : fmtDate(date, { weekday: "long", day: "numeric", month: "long" })}</div>
        <button className="btn ghost small" aria-label="Tag vor" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}>›</button>
      </div>

      {!need ? (
        <div className="card hl">
          <div className="title">Wie viel brauchst du?</div>
          <div className="small muted" style={{ lineHeight: 1.45 }}>Aus Größe, Gewicht, Alltag und deinem Training rechnet FitCrew deinen Kalorienbedarf aus, passend zu deinem Ziel. Das siehst nur du.</div>
          <button className="btn" onClick={() => setEditing(true)}>Bedarf ausrechnen</button>
        </div>
      ) : (
        <div className="card">
          <div className="between">
            <div>
              <div className="small muted">{left >= 0 ? "Noch übrig" : "Über dem Ziel"}</div>
              <div className="big">{n0(Math.abs(left))} kcal</div>
            </div>
            <div className="small muted" style={{ textAlign: "right" }}>{n0(eaten)} gegessen<br />Ziel {n0(need.target)}</div>
          </div>
          <Bar pct={(eaten / need.target) * 100} me />
          <div className="grid3">
            {([["Eiweiß", "protein"], ["Kohlenhydrate", "carbs"], ["Fett", "fat"]] as const).map(([l, k]) => (
              <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div className="label">{l}</div>
                <Bar pct={(sum(k) / Math.max(1, need[k])) * 100} me />
                <div className="small">{n0(sum(k))} / {n0(need[k])} g</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(Object.keys(MEALS) as Meal[]).map((m) => {
        const list = entries.filter((e) => e.meal === m);
        return (
          <div key={m} className="card" style={{ gap: 8 }}>
            <div className="between" style={{ alignItems: "center" }}>
              <div style={{ fontWeight: 600 }}>{MEALS[m]}{list.length > 0 && <span className="small muted"> · {n0(list.reduce((a, e) => a + e.kcal, 0))} kcal</span>}</div>
              <button className="btn ghost small" onClick={() => setAdding(m)} aria-label={`${MEALS[m]}: Essen eintragen`}>+ Essen</button>
            </div>
            {list.map((e) => (
              <div key={e.id} className="row" style={{ fontSize: 14 }}>
                <div className="grow">{e.name}{e.grams != null && <span className="small muted"> · {n0(e.grams)} g</span>}</div>
                <div>{n0(e.kcal)} kcal</div>
                <button className="btn ghost small" aria-label={`${e.name} löschen`} onClick={() => remove(e)}>✕</button>
              </div>
            ))}
          </div>
        );
      })}

      {data.week.length > 0 && (
        <div className="card">
          <div className="between"><div style={{ fontWeight: 600 }}>Gegessen</div><div className="small muted">7 Tage, in kcal</div></div>
          <div className="chart" style={{ height: 120 }}>
            {days.map((d) => (
              <div className="col" key={d}>
                <span>{perDay.has(d) ? n0(perDay.get(d)!) : "–"}</span>
                <div className="b" style={{ height: `${((perDay.get(d) ?? 0) / max) * 80}px`, background: d === date ? "var(--accent)" : "var(--bar)" }} />
                <span>{fmtDate(d, { weekday: "short" }).slice(0, 2)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {need && data.profile && (
        <div className="card" style={{ gap: 8 }}>
          <div className="between" style={{ alignItems: "center" }}>
            <div style={{ fontWeight: 600 }}>Dein Bedarf</div>
            <button className="btn ghost small" onClick={() => setEditing(true)}>Ändern</button>
          </div>
          {([
            ["Grundumsatz", need.bmr, ""],
            ["Alltag", need.daily, ACTIVITY[data.profile.activity].label],
            ["Training im Schnitt", need.training, data.profile.training_h == null ? "aus den letzten 4 Wochen" : `${de(data.profile.training_h)} Std. pro Woche`],
          ] as const).map(([l, v, sub]) => (
            <div key={l} className="between" style={{ fontSize: 14 }}>
              <span>{l}{sub && <span className="small muted"> · {sub}</span>}</span><span>{n0(v)}</span>
            </div>
          ))}
          <div className="between" style={{ fontWeight: 600 }}><span>Verbrauch pro Tag</span><span>{n0(need.total)} kcal</span></div>
          <div className="between accent" style={{ fontWeight: 600 }}><span>Ziel: {NUTRITION_GOALS[need.goal].label}</span><span>{n0(need.target)} kcal</span></div>
          {need.note && <div className="small" style={{ lineHeight: 1.45 }}>{need.note}</div>}
          <div className="small muted" style={{ lineHeight: 1.45 }}>
            Gerechnet mit {de(data.weight!.weight_kg)} kg vom {fmtDate(data.weight!.date, { day: "numeric", month: "long" })}. Das Training ist im Ziel schon drin, du musst es nicht extra draufrechnen.
            Es ist ein Richtwert nach der Mifflin-St-Jeor-Formel und ersetzt keine ärztliche Beratung. Für Schwangerschaft, Stillzeit oder bei Essstörungen ist der Rechner nicht gedacht.
          </div>
        </div>
      )}

      {adding && <AddFood meal={adding} date={date} recent={data.recent} notify={notify} onClose={closeAdd} onSaved={reload} />}
      {editing && <NeedForm data={data} notify={notify} onClose={closeEdit} onSaved={reload} />}
    </>
  );
}

// ---------- Bedarf ----------

function NeedForm({ data, notify, onClose, onSaved }: { data: NutritionData; notify: TabProps["notify"]; onClose: () => void; onSaved: () => void }) {
  const p = data.profile;
  const [f, setF] = useState({
    sex: p?.sex ?? "", birthDate: p?.birth_date ?? "", heightCm: p ? de(p.height_cm) : "", weightKg: data.weight ? de(data.weight.weight_kg) : "",
    activity: p?.activity ?? "sit", trainingH: p?.training_h != null ? de(p.training_h) : "", goal: p?.goal ?? "keep",
  });
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      notify(msg);
      onSaved();
      onClose();
    } catch (err) {
      notify((err as Error).message);
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.sex) return notify("Wähl noch eine Angabe beim Geschlecht");
    run(() => api("/nutrition/profile", {
      method: "PUT",
      body: { ...f, date: todayIso(), heightCm: num(f.heightCm), weightKg: num(f.weightKg), trainingH: f.trainingH.trim() ? num(f.trainingH) : null },
    }), "Bedarf ausgerechnet");
  };
  return (
    <Sheet title="Bedarf ausrechnen" onClose={onClose}>
      <form style={{ display: "flex", flexDirection: "column", gap: 12 }} onSubmit={save}>
        <div>
          <div className="label" style={{ marginBottom: 6 }}>Geschlecht (für die Formel)</div>
          <div className="seg">
            {(Object.keys(SEX) as Sex[]).map((s) => <button type="button" key={s} className={f.sex === s ? "on" : ""} aria-pressed={f.sex === s} onClick={() => setF({ ...f, sex: s })}>{SEX[s]}</button>)}
          </div>
        </div>
        <label className="field">Geburtsdatum<input className="input" type="date" required value={f.birthDate} max={todayIso()} onChange={(e) => setF({ ...f, birthDate: e.target.value })} /></label>
        <div className="grid2">
          <label className="field">Größe (cm)<input className="input" inputMode="decimal" required value={f.heightCm} onChange={(e) => setF({ ...f, heightCm: e.target.value })} /></label>
          <label className="field">Gewicht (kg)<input className="input" inputMode="decimal" required value={f.weightKg} onChange={(e) => setF({ ...f, weightKg: e.target.value })} /></label>
        </div>
        <label className="field">Dein Alltag, ohne Sport
          <select className="input" value={f.activity} onChange={(e) => setF({ ...f, activity: e.target.value as Activity })}>
            {(Object.keys(ACTIVITY) as Activity[]).map((a) => <option key={a} value={a}>{ACTIVITY[a].label} ({ACTIVITY[a].hint})</option>)}
          </select>
        </label>
        <label className="field">Training in Stunden pro Woche
          <input className="input" inputMode="decimal" placeholder="leer = aus deinen letzten 4 Wochen" value={f.trainingH} onChange={(e) => setF({ ...f, trainingH: e.target.value })} />
        </label>
        <div>
          <div className="label" style={{ marginBottom: 6 }}>Ziel</div>
          <div className="plan-pick">
            {(Object.keys(NUTRITION_GOALS) as NutritionGoal[]).map((g) => (
              <button type="button" key={g} className={f.goal === g ? "on" : ""} aria-pressed={f.goal === g} onClick={() => setF({ ...f, goal: g })}>
                <span className="plan-pick-name">{NUTRITION_GOALS[g].label}</span><span className="plan-pick-sub">{NUTRITION_GOALS[g].hint}</span>
              </button>
            ))}
          </div>
        </div>
        <button className="btn" disabled={busy}>Ausrechnen</button>
        {p && <button type="button" className="btn danger" disabled={busy} onClick={() => run(() => api("/nutrition/profile", { method: "DELETE" }), "Angaben gelöscht")}>Angaben löschen</button>}
      </form>
    </Sheet>
  );
}

// ---------- Essen eintragen ----------

/** Eine frühere Portion als Lebensmittel mit Werten pro 100 g, falls eine Menge dabei war. */
const asFood = (p: Portion): Food | null =>
  p.grams ? { name: p.name, portion: p.grams, kcal: (p.kcal / p.grams) * 100, protein: ((p.protein ?? 0) / p.grams) * 100, carbs: ((p.carbs ?? 0) / p.grams) * 100, fat: ((p.fat ?? 0) / p.grams) * 100 } : null;

function AddFood({ meal: initial, date, recent, notify, onClose, onSaved }: { meal: Meal; date: string; recent: Portion[]; notify: TabProps["notify"]; onClose: () => void; onSaved: () => void }) {
  const [meal, setMeal] = useState(initial);
  const [q, setQ] = useState("");
  const [food, setFood] = useState<Food | null>(null);
  const [grams, setGrams] = useState("");
  const [own, setOwn] = useState(false);
  const [per100, setPer100] = useState(true);
  const [o, setO] = useState({ name: "", kcal: "", protein: "", carbs: "", fat: "", grams: "100" });
  const [busy, setBusy] = useState(false);
  // Markenprodukte kommen nur auf Knopfdruck, Open Food Facts erlaubt keine Suche bei jedem Buchstaben
  const [brand, setBrand] = useState<{ q: string; items: Food[] | null; error?: string } | null>(null);
  const searchBrands = async () => {
    const term = q.trim();
    if (term.length < 2 || (brand?.q === term && !brand.error)) return;
    setBrand({ q: term, items: null });
    let next: { q: string; items: Food[]; error?: string };
    try {
      next = { q: term, items: (await api<{ products: Food[] }>(`/nutrition/products?q=${encodeURIComponent(term)}`)).products };
    } catch (err) {
      next = { q: term, items: [], error: (err as Error).message };
    }
    // Nur übernehmen, wenn inzwischen keine neuere Suche läuft
    setBrand((b) => (b?.q === term ? next : b));
  };

  const add = async (p: Portion) => {
    setBusy(true);
    try {
      await api("/nutrition/entries", { body: { ...p, date, meal } });
      notify(`${p.name} eingetragen`);
      onSaved();
      onClose();
    } catch (err) {
      notify((err as Error).message);
      setBusy(false);
    }
  };
  const pick = (f: Food) => (setFood(f), setGrams(de(f.portion)));
  const known = new Set(recent.map((r) => r.name));
  const hits: (Portion | Food)[] = q.trim() ? searchFoods<Portion | Food>([...recent, ...FOODS.filter((f) => !known.has(f.name))], q) : recent.slice(0, 12);

  const row = (h: Portion | Food) => {
    const f = "portion" in h ? h : asFood(h);
    const kcal = "portion" in h ? portionOf(h, h.portion).kcal : h.kcal;
    return (
      <button key={h.name} className="card" disabled={busy} style={{ border: 0, color: "inherit", cursor: "pointer", flexDirection: "row", justifyContent: "space-between", padding: "12px 14px", textAlign: "left", fontSize: 14 }}
        onClick={() => (f ? pick(f) : add(h as Portion))}>
        <span>{h.name}{f && <span className="small muted"> · {f.unit ? `${f.unit}, ` : ""}{n0(f.portion)} g</span>}</span>
        <span className="muted" style={{ flex: "none" }}>{n0(kcal)} kcal</span>
      </button>
    );
  };

  const g = num(grams);
  const preview = food && g > 0 ? portionOf(food, g) : null;
  const val = (v: string) => (v.trim() ? num(v) : null);
  const og = num(o.grams);
  const factor = per100 ? og / 100 : 1;
  const ownKcal = o.kcal.trim() ? num(o.kcal) * factor : NaN;
  const scale = (v: string) => (val(v) == null ? null : val(v)! * factor);

  return (
    <Sheet title="Essen eintragen" onClose={onClose}>
      <div className="seg">
        {(Object.keys(MEALS) as Meal[]).map((m) => <button key={m} className={meal === m ? "on" : ""} aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEALS[m]}</button>)}
      </div>
      {food ? (
        <form style={{ display: "flex", flexDirection: "column", gap: 12 }} onSubmit={(e) => (e.preventDefault(), preview && add({ name: food.name, grams: g, ...preview }))}>
          <div className="title">{food.name}</div>
          <label className="field">Menge in Gramm oder ml<input className="input" inputMode="decimal" autoFocus value={grams} onChange={(e) => setGrams(e.target.value)} /></label>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {[0.5, 1, 1.5, 2].map((x) => <button type="button" key={x} className="pill" onClick={() => setGrams(de(Math.round(food.portion * x)))}>{x === 1 && food.unit ? food.unit : `${de(x)} ×`} ({n0(food.portion * x)} g)</button>)}
          </div>
          <div className="card" style={{ gap: 2 }}>
            <div className="big">{preview ? n0(preview.kcal) : "–"} kcal</div>
            {preview && <div className="small muted">{n0(preview.protein)} g Eiweiß · {n0(preview.carbs)} g Kohlenhydrate · {n0(preview.fat)} g Fett</div>}
          </div>
          <div className="grid2">
            <button type="button" className="btn ghost" onClick={() => setFood(null)}>Zurück</button>
            <button className="btn" disabled={busy || !preview}>Eintragen</button>
          </div>
        </form>
      ) : own ? (
        <form style={{ display: "flex", flexDirection: "column", gap: 12 }} onSubmit={(e) => {
          e.preventDefault();
          add({ name: o.name, grams: per100 ? og : null, kcal: ownKcal, protein: scale(o.protein), carbs: scale(o.carbs), fat: scale(o.fat) });
        }}>
          <label className="field">Was war es?<input className="input" required maxLength={80} autoFocus value={o.name} onChange={(e) => setO({ ...o, name: e.target.value })} /></label>
          <div className="seg">
            <button type="button" className={per100 ? "on" : ""} aria-pressed={per100} onClick={() => setPer100(true)}>Werte pro 100 g</button>
            <button type="button" className={per100 ? "" : "on"} aria-pressed={!per100} onClick={() => setPer100(false)}>Ganze Portion</button>
          </div>
          <div className="grid2">
            <label className="field">Kalorien (kcal)<input className="input" inputMode="decimal" required value={o.kcal} onChange={(e) => setO({ ...o, kcal: e.target.value })} /></label>
            {per100 && <label className="field">Gegessene Menge (g)<input className="input" inputMode="decimal" required value={o.grams} onChange={(e) => setO({ ...o, grams: e.target.value })} /></label>}
          </div>
          <div className="grid3">
            {([["protein", "Eiweiß (g)"], ["carbs", "Kohlenhydr. (g)"], ["fat", "Fett (g)"]] as const).map(([k, l]) => (
              <label key={k} className="field">{l}<input className="input" inputMode="decimal" placeholder="optional" value={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.value })} /></label>
            ))}
          </div>
          <div className="big">{Number.isFinite(ownKcal) ? n0(ownKcal) : "–"} kcal</div>
          <div className="grid2">
            <button type="button" className="btn ghost" onClick={() => setOwn(false)}>Zurück</button>
            <button className="btn" disabled={busy || !o.name.trim() || !Number.isFinite(ownKcal) || (per100 && !(og > 0))}>Eintragen</button>
          </div>
        </form>
      ) : (
        <>
          <form onSubmit={(e) => (e.preventDefault(), searchBrands())}>
            <input className="input" type="search" enterKeyHint="search" maxLength={60} placeholder="Lebensmittel, Marke oder Strichcode-Nummer" aria-label="Lebensmittel suchen" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          {hits.length > 0 && <div className="small muted">{q.trim() ? "Treffer" : "Zuletzt gegessen"}</div>}
          {hits.map(row)}
          {q.trim().length > 1 && brand?.q !== q.trim() && <button className="btn" onClick={searchBrands}>In Markenprodukten suchen</button>}
          {brand && brand.q === q.trim() && (
            <>
              <div className="small muted" role="status">
                {brand.items == null ? "Suche Markenprodukte …" : brand.error ? <span className="err">{brand.error}</span>
                  : brand.items.length ? "Markenprodukte" : "Kein Markenprodukt gefunden. Trag es mit den Werten von der Packung selbst ein, FitCrew merkt es sich."}
              </div>
              {brand.error && <button className="btn ghost" onClick={searchBrands}>Nochmal suchen</button>}
              {brand.items?.map(row)}
              {!!brand.items?.length && (
                <div className="small muted">Markendaten: <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer" style={{ color: "inherit" }}>Open Food Facts</a> (Lizenz ODbL). Die Angaben tragen Freiwillige ein, vergleich sie im Zweifel mit der Packung.</div>
              )}
            </>
          )}
          <button className="btn ghost" onClick={() => (setOwn(true), setO({ ...o, name: q.trim() }))}>Selbst eintragen</button>
          <div className="small muted">Die Werte in der Liste sind gerundete Richtwerte. Genauer ist immer die Packung.</div>
        </>
      )}
    </Sheet>
  );
}

/** Kachel auf „Heute“, sobald der Bedarf ausgerechnet ist. */
export function NutritionTile({ go }: Pick<TabProps, "go">) {
  const { data } = useLoad<NutritionData>(`/nutrition?date=${todayIso()}`);
  if (!data?.need) return null;
  const eaten = data.entries.reduce((a, e) => a + e.kcal, 0);
  const left = data.need.target - eaten;
  return (
    <button className="card" style={{ padding: 14, gap: 6, textAlign: "left", border: 0, cursor: "pointer", color: "inherit" }}
      onClick={() => (sessionStorage.setItem("fitcrew-health-view", "food"), go("health"))}>
      <div className="between" style={{ width: "100%" }}>
        <span className="small muted">Ernährung</span>
        <span className="small muted">{n0(eaten)} von {n0(data.need.target)} kcal</span>
      </div>
      <div style={{ width: "100%" }}><Bar pct={(eaten / data.need.target) * 100} me /></div>
      <div className="small">{left >= 0 ? `Noch ${n0(left)} kcal übrig` : `${n0(-left)} kcal über dem Ziel`}</div>
    </button>
  );
}
