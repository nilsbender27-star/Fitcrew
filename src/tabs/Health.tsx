import { useState } from "react";
import type { TabProps } from "../App";
import HealthPeriod from "./HealthPeriod";
import Nutrition from "./Nutrition";
import { Bar, Loading, useLoad } from "../util";
import { fmtHours, type DailyMetrics, type Recovery } from "../../shared/logic";

type Data = { latest: DailyMetrics | null; recovery: Recovery; nights: DailyMetrics[]; weeks: { from: string; km: number }[] };

const PHASES = [
  ["deep_s", "Tiefschlaf", "#3D6BFF"],
  ["light_s", "Leichtschlaf", "#4DA3FF"],
  ["rem_s", "REM", "#B48CFF"],
  ["awake_s", "Wach", "#FF8A3D"],
] as const;

type View = "today" | "week" | "month" | "food";

export default function Health(props: TabProps) {
  const [view, setView] = useState<View>(() => {
    const v = sessionStorage.getItem("fitcrew-health-view");
    return v === "week" || v === "month" || v === "food" ? v : "today";
  });
  const pick = (v: View) => {
    setView(v);
    sessionStorage.setItem("fitcrew-health-view", v);
  };
  return (
    <>
      <div className="seg">
        <button className={view === "today" ? "on" : ""} onClick={() => pick("today")}>Heute</button>
        <button className={view === "week" ? "on" : ""} onClick={() => pick("week")}>Woche</button>
        <button className={view === "month" ? "on" : ""} onClick={() => pick("month")}>Monat</button>
        <button className={view === "food" ? "on" : ""} onClick={() => pick("food")}>Ernährung</button>
      </div>
      {view === "today" ? <HealthToday {...props} /> : view === "food" ? <Nutrition {...props} /> : <HealthPeriod key={view} kind={view} />}
    </>
  );
}

function HealthToday({ me, go }: TabProps) {
  const { data, error } = useLoad<Data>("/health");
  if (!data) return <Loading error={error} />;
  const { latest: m, recovery: r } = data;
  if (!m) {
    return (
      <div className="empty">
        Noch keine Garmin-Werte.
        <br />
        {me.garmin.connected ? "Der nächste Sync läuft zur vollen Stunde." : !me.garmin.available ? "Verbinde Apple Health unter Mein Profil." : <button className="btn" style={{ marginTop: 12 }} onClick={() => go("profile")}>Garmin verbinden</button>}
      </div>
    );
  }
  const ringColor = r.score == null ? "var(--line)" : r.score >= 75 ? "var(--green)" : r.score >= 55 ? "var(--accent)" : "var(--orange)";
  const sleepTotal = PHASES.reduce((a, [k]) => a + (m[k] ?? 0), 0);
  const maxNight = Math.max(8 * 3600, ...data.nights.map((n) => n.sleep_s ?? 0));
  const maxKm = Math.max(1, ...data.weeks.map((w) => w.km));
  const metric = (label: string, value: string, note?: string, good?: boolean) => (
    <div className="card" style={{ padding: 14, gap: 2 }}>
      <div className="small muted">{label}</div>
      <div className="big">{value}</div>
      {note && <div className="small" style={{ color: good ? "var(--green)" : "var(--muted)" }}>{note}</div>}
    </div>
  );
  return (
    <>
      <div className="card" style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <div className="ring" style={{ borderColor: ringColor }}>{r.score ?? "–"}</div>
        <div className="grow">
          <div className="small" style={{ color: ringColor, fontWeight: 600 }}>Erholungs-Check: {r.label}</div>
          <div style={{ fontSize: 14, lineHeight: 1.45, marginTop: 2 }}>{r.advice}</div>
        </div>
      </div>
      {r.factors.length > 0 && (
        <div className="card" style={{ gap: 8 }}>
          <div style={{ fontWeight: 600 }}>Was in den Score einfließt</div>
          {r.factors.map((f) => (
            <div key={f.key} className="row small">
              <span style={{ width: 96, color: "#c9cdd4" }}>{f.label}</span>
              <div className="grow"><Bar pct={f.value} me={f.value >= 75} /></div>
              <span className="muted" style={{ width: 44, textAlign: "right" }}>{Math.round(f.weight * 100)} %</span>
            </div>
          ))}
        </div>
      )}
      <div className="small muted">Stand {new Date(m.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}{me.garmin.lastSync ? `, Sync ${new Date(me.garmin.lastSync + "Z").toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : ""}</div>
      <div className="grid2">
        {metric("Body Battery", m.body_battery_high != null ? String(m.body_battery_high) : "–", m.body_battery_low != null ? `Tief ${m.body_battery_low}` : undefined)}
        {metric("Schlaf", m.sleep_s ? fmtHours(m.sleep_s) : "–", m.sleep_score ? `Score ${m.sleep_score}` : undefined, (m.sleep_score ?? 0) >= 75)}
        {metric("HRV (Nacht)", m.hrv_avg ? `${m.hrv_avg} ms` : "–",
          m.hrv_avg && m.hrv_baseline_low && m.hrv_baseline_high ? (m.hrv_avg < m.hrv_baseline_low ? "unter Normalbereich" : "im Normalbereich") : undefined,
          !!(m.hrv_avg && m.hrv_baseline_low && m.hrv_avg >= m.hrv_baseline_low))}
        {metric("Ruhepuls", m.resting_hr ? String(m.resting_hr) : "–", "Schläge/min")}
        {metric("Schritte", m.steps != null ? m.steps.toLocaleString("de-DE") : "–", "Ziel 10.000", (m.steps ?? 0) >= 10000)}
        {metric("Stress", m.stress_avg != null ? String(m.stress_avg) : "–", m.stress_avg != null ? (m.stress_avg < 26 ? "niedrig" : m.stress_avg < 51 ? "mittel" : "hoch") : undefined, (m.stress_avg ?? 100) < 26)}
      </div>
      {m.sleep_s ? (
        <div className="card">
          <div className="between">
            <div style={{ fontWeight: 600 }}>Schlaf letzte Nacht</div>
            {m.respiration && <div className="small muted">Atmung {m.respiration.toLocaleString("de-DE", { maximumFractionDigits: 0 })} /min</div>}
          </div>
          {sleepTotal > 0 && (
            <>
              <div style={{ display: "flex", height: 14, borderRadius: 7, overflow: "hidden", gap: 2 }}>
                {PHASES.map(([k, , color]) => <div key={k} style={{ width: `${((m[k] ?? 0) / sleepTotal) * 100}%`, background: color }} />)}
              </div>
              <div className="grid2" style={{ gap: 8 }}>
                {PHASES.map(([k, label, color]) => (
                  <div key={k} className="row small">
                    <span style={{ width: 10, height: 10, borderRadius: 5, background: color }} />
                    <span style={{ color: "#c9cdd4" }}>{label}</span>
                    <span style={{ marginLeft: "auto", fontWeight: 600 }}>{fmtHours(m[k] ?? 0).replace(" h", "")}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}
      {data.nights.length > 1 && (
        <div className="card">
          <div className="between"><div style={{ fontWeight: 600 }}>Schlafdauer</div><div className="small muted">letzte 7 Nächte</div></div>
          <div className="chart" style={{ height: 110 }}>
            {data.nights.map((n) => {
              const h = (n.sleep_s ?? 0) / 3600;
              return (
                <div className="col" key={n.date}>
                  <span>{h ? h.toLocaleString("de-DE", { maximumFractionDigits: 1 }) : "–"}</span>
                  <div className="b" style={{ height: `${((n.sleep_s ?? 0) / maxNight) * 76}px`, background: h && h < 7 ? "var(--orange)" : "var(--bar)" }} />
                  <span>{new Date(n.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short" }).slice(0, 2)}</span>
                </div>
              );
            })}
          </div>
          <div className="small muted">Nächte unter 7 Stunden sind orange. Nach zwei kurzen Nächten schlägt der Coach im Plan leichtere Einheiten vor.</div>
        </div>
      )}
      <div className="card">
        <div className="between"><div style={{ fontWeight: 600 }}>Laufkilometer pro Woche</div><div className="small muted">letzte 8 Wochen</div></div>
        <div className="chart">
          {data.weeks.map((w, i) => (
            <div className="col" key={w.from}>
              <span>{Math.round(w.km)}</span>
              <div className="b" style={{ height: `${(w.km / maxKm) * 96}px`, background: i === data.weeks.length - 1 ? "var(--accent)" : "var(--bar)" }} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
