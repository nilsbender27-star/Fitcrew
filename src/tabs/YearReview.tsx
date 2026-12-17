import { useState } from "react";
import { Loading, TYPE_LABEL, useLoad } from "../util";
import { Sheet, fmtDate } from "../ui";

type Review = {
  year: number; years: number[]; count: number; km: number; hours: number; hm: number; activeDays: number;
  topType: { type: string; count: number } | null;
  longest: { title: string; km: number; date: string } | null;
  biggestMonth: { month: string; km: number; count: number } | null;
  favoriteWeekday: { day: string; count: number } | null;
  earlyBird: number;
  strength: { workouts: number; tonnes: number; topLift: { name: string; kg: number } | null };
  sleep: { avgH: number; bestNight: { date: string; h: number } | null } | null;
  steps: number | null; bestDayStreak: number; records: number;
  months: { month: string; km: number; count: number }[];
};

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const monthName = (m: string) => new Date(m + "-15T12:00:00").toLocaleDateString("de-DE", { month: "long" });

export function YearReviewButton() {
  const [open, setOpen] = useState(false);
  const now = new Date();
  // Im Dezember das laufende Jahr, im Januar das vergangene
  const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>✨ Dein Jahr {year}</button>
      {open && <YearReview initial={year} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function YearReview({ initial, onClose }: { initial: number; onClose: () => void }) {
  const [year, setYear] = useState(initial);
  const { data, error } = useLoad<Review>(`/year?y=${year}`);
  return (
    <Sheet title={`Dein Jahr ${year}`} onClose={onClose}>
      {!data ? <Loading error={error} /> : <Story r={data} />}
      {data && data.years.length > 1 && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {data.years.map((y) => <button key={y} className={"pill" + (y === year ? " on" : "")} onClick={() => setYear(y)}>{y}</button>)}
        </div>
      )}
    </Sheet>
  );
}

function Story({ r }: { r: Review }) {
  if (!r.count && !r.strength.workouts) return <div className="empty">Für {r.year} gibt es noch keine Trainings.</div>;
  const top = Math.max(1, ...r.months.map((m) => m.km || m.count));
  const topMonth = r.biggestMonth?.month;
  return (
    <>
      <div className="year-hero">
        <div className="small muted">{r.year} warst du an</div>
        <div className="big">{r.activeDays} Tagen</div>
        <div className="small muted">aktiv. {r.count} Aktivitäten, {r.hours} Stunden Sport.</div>
      </div>
      <div className="stat-grid">
        <Tile label="Kilometer" value={r.km.toLocaleString("de-DE")} />
        <Tile label="Höhenmeter" value={r.hm.toLocaleString("de-DE")} />
        <Tile label="Längste Serie" value={`${r.bestDayStreak} Tage`} />
        <Tile label="Neue Rekorde" value={String(r.records)} />
      </div>
      <div className="card">
        <div style={{ fontWeight: 600 }}>Dein Jahr in Monaten</div>
        <div className="month-bars" aria-label="Kilometer pro Monat">
          {r.months.map((m) => <div key={m.month} className={m.month === topMonth ? "top" : ""} style={{ height: `${((m.km || m.count) / top) * 100}%` }} title={`${monthName(m.month)}: ${m.km} km, ${m.count} Aktivitäten`} />)}
        </div>
        <div className="month-bars" style={{ height: "auto" }}>{MONTHS.map((m, i) => <span key={i} className="small muted" style={{ textAlign: "center", background: "none" }}>{m}</span>)}</div>
        {r.biggestMonth && <div className="small">Stärkster Monat: <b>{monthName(r.biggestMonth.month)}</b> mit {r.biggestMonth.km} km und {r.biggestMonth.count} Aktivitäten.</div>}
      </div>
      <div className="card" style={{ gap: 8, lineHeight: 1.45 }}>
        <div style={{ fontWeight: 600 }}>Highlights</div>
        {r.topType && <div className="small">Am liebsten: <b>{TYPE_LABEL[r.topType.type] ?? r.topType.type}</b> ({r.topType.count}×)</div>}
        {r.longest && <div className="small">Weiteste Einheit: <b>{r.longest.title}</b>, {r.longest.km.toLocaleString("de-DE")} km am {fmtDate(r.longest.date, { day: "numeric", month: "long" })}</div>}
        {r.favoriteWeekday && <div className="small">Dein Trainingstag: <b>{r.favoriteWeekday.day}</b></div>}
        {r.earlyBird > 0 && <div className="small">Frühaufsteher: <b>{r.earlyBird}×</b> vor 7 Uhr unterwegs</div>}
        {r.strength.workouts > 0 && (
          <div className="small">
            Kraft: <b>{r.strength.workouts} Einheiten</b>, {r.strength.tonnes.toLocaleString("de-DE")} Tonnen bewegt
            {r.strength.topLift && <>, schwerstes Gewicht {r.strength.topLift.kg.toLocaleString("de-DE")} kg bei {r.strength.topLift.name}</>}
          </div>
        )}
        {r.sleep && <div className="small">Schlaf: im Schnitt <b>{String(r.sleep.avgH).replace(".", ",")} h</b>{r.sleep.bestNight && <>, beste Nacht am {fmtDate(r.sleep.bestNight.date, { day: "numeric", month: "long" })}</>}</div>}
        {r.steps != null && <div className="small">Schritte: <b>{r.steps.toLocaleString("de-DE")}</b></div>}
      </div>
    </>
  );
}

const Tile = ({ label, value }: { label: string; value: string }) => (
  <div className="card" style={{ padding: 14, gap: 2 }}>
    <div className="small muted">{label}</div>
    <div className="big">{value}</div>
  </div>
);
