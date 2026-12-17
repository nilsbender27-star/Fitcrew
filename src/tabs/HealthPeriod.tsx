import { useState } from "react";
import { Loading, TYPE_LABEL, todayIso, useLoad } from "../util";
import { addDays, addMonths, fmtHours, pctChange, weekStart, type MonthStats } from "../../shared/logic";

type Kind = "week" | "month";
type Data = {
  month?: string;
  week?: string;
  running: boolean;
  current: MonthStats;
  previous: MonthStats;
  history: { month?: string; from?: string; distance_m: number; count: number; sleep_s: number | null; steps: number | null }[];
  firstMonth?: string | null;
  firstWeek?: string | null;
};

/** ISO-Kalenderwoche eines Montags. */
function isoWeek(monday: string): number {
  const thu = new Date(addDays(monday, 3) + "T00:00:00Z");
  const jan1 = Date.UTC(thu.getUTCFullYear(), 0, 1);
  return Math.floor((thu.getTime() - jan1) / 86400000 / 7) + 1;
}
const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

const monthName = (m: string, opts: Intl.DateTimeFormatOptions = { month: "long", year: "numeric" }) =>
  new Date(m + "-15T12:00:00").toLocaleDateString("de-DE", opts);
const dayMonth = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long" });
const shortDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "numeric" });
const weekRange = (w: string) => {
  const end = addDays(w, 6);
  const sameMonth = w.slice(0, 7) === end.slice(0, 7);
  return `${sameMonth ? Number(w.slice(8, 10)) + "." : dayMonth(w)} bis ${dayMonth(end)}`;
};
const num = (v: number, digits = 0) => v.toLocaleString("de-DE", { maximumFractionDigits: digits });
const kmStr = (m: number) => num(m / 1000, m < 100000 ? 1 : 0);
const hoursStr = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};

/** Pfeil mit Prozent zum Vormonat; lowerIsBetter färbt fallende Werte grün (Ruhepuls, Stress). */
function Delta({ cur, prev, lowerIsBetter, unit, abs }: { cur: number | null; prev: number | null; lowerIsBetter?: boolean; unit?: string; abs?: boolean }) {
  if (cur == null || prev == null) return <div className="small muted">kein Vergleich</div>;
  const diff = cur - prev;
  const pct = pctChange(cur, prev);
  const shown = abs || pct == null ? `${diff > 0 ? "+" : diff < 0 ? "−" : "±"}${num(Math.abs(diff), Math.abs(diff) < 10 && !Number.isInteger(diff) ? 1 : 0)}${unit ? " " + unit : ""}` : `${pct > 0 ? "+" : pct < 0 ? "−" : "±"}${Math.abs(pct)} %`;
  const flat = abs || pct == null ? Math.abs(diff) < 0.5 : Math.abs(pct) < 2;
  const good = flat ? null : lowerIsBetter ? diff < 0 : diff > 0;
  const arrow = flat ? "→" : diff > 0 ? "↑" : "↓";
  return (
    <div className="small" style={{ color: good == null ? "var(--muted)" : good ? "var(--green)" : "var(--orange)" }}>
      {arrow} {shown}
    </div>
  );
}

export default function HealthPeriod({ kind }: { kind: Kind }) {
  const today = todayIso();
  const thisPeriod = kind === "month" ? today.slice(0, 7) : weekStart(today);
  const [period, setPeriod] = useState(thisPeriod);
  const step = (n: number) => (kind === "month" ? addMonths(period, n) : addDays(period, 7 * n));
  const { data, error } = useLoad<Data>(kind === "month" ? `/health/month?m=${period}` : `/health/week?w=${period}`);
  const loaded = data && (kind === "month" ? data.month : data.week) === period ? data : null;
  const first = kind === "month" ? data?.firstMonth : data?.firstWeek;
  const canBack = !first || period > first;
  const canFwd = period < thisPeriod;
  const title = kind === "month" ? monthName(period) : `KW ${isoWeek(period)} · ${weekRange(period)}`;
  const sub = !loaded
    ? null
    : kind === "month"
      ? loaded.running
        ? `bis heute, verglichen mit ${dayMonth(loaded.previous.from)} bis ${dayMonth(loaded.previous.to)}`
        : `verglichen mit ${monthName(loaded.previous.from.slice(0, 7), { month: "long" })}`
      : loaded.running
        ? `bis heute, verglichen mit Montag bis ${WEEKDAYS[(new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7]} der Vorwoche`
        : `verglichen mit der Vorwoche (${shortDate(loaded.previous.from)} bis ${shortDate(loaded.previous.to)})`;
  const label = kind === "month" ? "Monat" : "Woche";

  const nav = (
    <div className="card" style={{ flexDirection: "row", alignItems: "center", padding: 8 }}>
      <button className="btn ghost small" disabled={!canBack} onClick={() => setPeriod(step(-1))} aria-label={kind === "month" ? "Vormonat" : "Vorwoche"}>‹</button>
      <div className="grow" style={{ textAlign: "center" }}>
        <div className="title" style={kind === "week" ? { fontSize: 16 } : undefined}>{title}</div>
        {sub && <div className="small muted">{sub}</div>}
      </div>
      <button className="btn ghost small" disabled={!canFwd} onClick={() => setPeriod(step(1))} aria-label={kind === "month" ? "Nächster Monat" : "Nächste Woche"}>›</button>
    </div>
  );

  if (!loaded) return <>{nav}<Loading error={error} /></>;
  const { current: c, previous: p } = loaded;
  const empty = c.activities.count === 0 && c.days === 0;

  const tile = (label: string, value: string, delta: React.ReactNode, note?: string) => (
    <div className="card" style={{ padding: 14, gap: 2 }}>
      <div className="small muted">{label}</div>
      <div className="big">{value}</div>
      {note && <div className="small muted">{note}</div>}
      {delta}
    </div>
  );

  const hist = loaded.history.map((h) => {
    const key = (h.month ?? h.from)!;
    return { ...h, key, short: kind === "month" ? monthName(key, { month: "short" }).replace(".", "") : shortDate(key) };
  });
  const maxKm = Math.max(1, ...hist.map((h) => h.distance_m));

  return (
    <>
      {nav}
      {empty ? (
        <div className="empty">Für {kind === "month" ? monthName(period) : "diese Woche"} gibt es keine Garmin-Daten.<br />Ältere Werte holst du unter Profil (Aktivitäten bis 2 Jahre, Schlaf und Werte bis 90 Tage).</div>
      ) : (
        <>
          <div className="section">Training</div>
          <div className="grid2">
            {tile("Aktivitäten", String(c.activities.count), <Delta cur={c.activities.count} prev={p.activities.count} abs />, `an ${c.activities.activeDays} Tagen`)}
            {tile("Distanz", `${kmStr(c.activities.distance_m)} km`, <Delta cur={c.activities.distance_m / 1000} prev={p.activities.distance_m / 1000} unit="km" />)}
            {tile("Trainingszeit", hoursStr(c.activities.duration_s), <Delta cur={c.activities.duration_s / 3600} prev={p.activities.duration_s / 3600} unit="h" />)}
            {tile("Höhenmeter", `${num(c.activities.elevation_gain_m)} m`, <Delta cur={c.activities.elevation_gain_m} prev={p.activities.elevation_gain_m} unit="m" />)}
          </div>
          {c.activities.byType.length > 0 && (
            <div className="card" style={{ gap: 8 }}>
              <div className="between"><div style={{ fontWeight: 600 }}>Nach Sportart</div>{c.activities.calories > 0 && <div className="small muted">{num(c.activities.calories)} kcal</div>}</div>
              {c.activities.byType.map((t) => {
                const before = p.activities.byType.find((x) => x.type === t.type);
                const prevLabel = kind === "month" ? "Vormonat" : "Vorwoche";
                return (
                  <div key={t.type} className="row small">
                    <span style={{ width: 90, color: "#c9cdd4" }}>{TYPE_LABEL[t.type] ?? t.type}</span>
                    <span className="grow">{t.count}× {t.distance_m > 0 ? `· ${kmStr(t.distance_m)} km ` : ""}· {hoursStr(t.duration_s)}</span>
                    <span className="muted">{before ? `${prevLabel} ${before.count}×` : "neu"}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="section">Gesundheit</div>
          {c.days === 0 ? (
            <div className="card small muted">Für {kind === "month" ? "diesen Monat" : "diese Woche"} gibt es keine Tageswerte von der Uhr. Garmin liefert beim Nachholen Schlaf und Werte nur für die letzten 90 Tage.</div>
          ) : (
            <div className="grid2">
              {tile("Ø Schlaf", c.sleep.avg_s ? fmtHours(c.sleep.avg_s) : "–", <Delta cur={c.sleep.avg_s && c.sleep.avg_s / 60} prev={p.sleep.avg_s && p.sleep.avg_s / 60} unit="min" abs />, c.sleep.nights ? `${c.sleep.nights7h} von ${c.sleep.nights} Nächten ≥ 7 h` : undefined)}
              {tile("Ø Schlafscore", c.sleep.avgScore != null ? num(c.sleep.avgScore) : "–", <Delta cur={c.sleep.avgScore} prev={p.sleep.avgScore} abs />)}
              {tile("Ø Schritte", c.steps.avg != null ? num(c.steps.avg) : "–", <Delta cur={c.steps.avg} prev={p.steps.avg} />, c.steps.total != null ? `${num(c.steps.total)} gesamt · ${c.steps.days10k}× über 10.000` : undefined)}
              {tile("Ø Ruhepuls", c.restingHr != null ? num(c.restingHr) : "–", <Delta cur={c.restingHr} prev={p.restingHr} lowerIsBetter abs />, "Schläge/min")}
              {tile("Ø HRV (Nacht)", c.hrv != null ? `${num(c.hrv)} ms` : "–", <Delta cur={c.hrv} prev={p.hrv} unit="ms" abs />)}
              {tile("Ø Stress", c.stress != null ? num(c.stress) : "–", <Delta cur={c.stress} prev={p.stress} lowerIsBetter abs />)}
              {tile("Ø Body Battery", c.bodyBattery != null ? num(c.bodyBattery) : "–", <Delta cur={c.bodyBattery} prev={p.bodyBattery} abs />, "Tageshoch")}
              {tile("Tage mit Werten", String(c.days), null, `von ${Math.round((Date.parse(c.to) - Date.parse(c.from)) / 86400000) + 1} Tagen`)}
            </div>
          )}
        </>
      )}

      <div className="card">
        <div className="between"><div style={{ fontWeight: 600 }}>Kilometer pro {label}</div><div className="small muted">alle Sportarten, {kind === "month" ? "6 Monate" : "8 Wochen"}</div></div>
        <div className="chart">
          {hist.map((h) => (
            <div className="col" key={h.key}>
              <span>{Math.round(h.distance_m / 1000)}</span>
              <div className="b" style={{ height: `${(h.distance_m / maxKm) * 90}px`, background: h.key === period ? "var(--accent)" : "var(--bar)" }} />
              <span>{h.short}</span>
            </div>
          ))}
        </div>
        {hist.some((h) => h.sleep_s) && (
          <div className="small muted">
            Ø Schlaf: {hist.filter((h) => h.sleep_s).slice(kind === "week" ? -4 : 0).map((h) => `${h.short} ${fmtHours(h.sleep_s!).replace(" h", "")}`).join(" · ")}
          </div>
        )}
      </div>
    </>
  );
}
