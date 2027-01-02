import { useState } from "react";
import type { TabProps } from "../App";
import { Bar, Loading, todayIso, useLoad } from "../util";
import { addDays } from "../../shared/logic";
import { fmtDate } from "../ui";
import { type DayData } from "./DayPlanner";
import CheckinCard from "./Checkin";
import { RoutineList } from "./Routines";
import { QuickAddEvent } from "./Calendar";
import { NutritionTile } from "./Nutrition";
import { YearReviewButton } from "./YearReview";

type Goal = { id: number; label: string; unit: string; period: string; target: number; value: number; timeShare: number };
type More = { days: number; weeks: { training: { weeks: number; thisWeek: number } } };
type CalItem = { type: "event" | "session"; id: number; date: string; start: string | null; end: string | null; title: string; kind: string; mine: boolean; myStatus?: string | null; done?: boolean; busy: boolean };
type Records = { crew: { key: string; label: string; value: string; previous: string | null; date: string; user: { name: string }; me: boolean }[] };

const PERIOD: Record<string, string> = { week: "diese Woche", month: "diesen Monat", year: "dieses Jahr" };

/** Startseite: alles Wichtige auf einen Blick, wie Widgets. */
export default function Home({ me, go, notify }: TabProps) {
  const t = todayIso();
  const day = useLoad<DayData & { steps: number | null }>("/day");
  const goals = useLoad<{ goals: Goal[] }>("/goals");
  const more = useLoad<More>("/challenges/more");
  const cal = useLoad<{ items: CalItem[] }>(`/calendar?from=${t}&to=${addDays(t, 7)}`);
  const recs = useLoad<Records>("/records");
  const [showRoutines, setShowRoutines] = useState(false);
  if (!day.data) return <Loading error={day.error} />;
  const d = day.data;
  const hour = new Date().getHours();
  const hello = hour < 11 ? "Guten Morgen" : hour < 18 ? "Hallo" : "Guten Abend";

  const mineItems = (cal.data?.items ?? []).filter((i) => !i.busy && (i.mine || i.myStatus === "yes" || i.myStatus === "invited") && !(i.type === "session" && i.done));
  const nowStr = d.now ?? "00:00";
  const next = mineItems
    .filter((i) => i.date > t || (i.date === t && (!i.start || i.start >= nowStr)))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? "99").localeCompare(b.start ?? "99"))[0];
  const todayOpen = d.sessions.filter((s) => !s.done && s.kind !== "rest");
  const todayDone = d.sessions.filter((s) => s.done && s.kind !== "rest");
  const steps = d.steps ?? 0;
  const byDay = new Map<string, CalItem[]>();
  for (const i of mineItems.filter((i) => i.date > t)) byDay.set(i.date, [...(byDay.get(i.date) ?? []), i]);

  const tile = { padding: 14, gap: 4, textAlign: "left", border: 0, cursor: "pointer", color: "inherit" } as const;
  const strengthToday = todayOpen.some((s) => s.kind === "strength");
  const openPlan = (seg?: string) => (seg && sessionStorage.setItem("fitcrew-plan-open", seg), go("plan"));

  return (
    <>
      <div>
        <div className="title">{hello}, {me.name.split(" ")[0]}</div>
        <div className="small muted">{fmtDate(t, { weekday: "long", day: "numeric", month: "long" })}</div>
      </div>
      {/* Täglicher Check-in, danach die Ausgangslage für den Tag (ersetzt den reinen Erholungs-Hinweis) */}
      <CheckinCard notify={notify} go={go} onSaved={day.reload} />

      {/* Vier Kacheln, jede führt zum passenden Bereich */}
      <div className="grid2">
        <button className="card" style={tile} onClick={() => openPlan()}>
          <div className="small muted">Training heute</div>
          <div className="big">{todayDone.length}/{todayDone.length + todayOpen.length || 0}</div>
          <div className="small muted">{todayOpen.length ? `offen: ${todayOpen.map((s) => s.title).join(", ")}` : todayDone.length ? "alles erledigt 💪" : "kein Training geplant"}</div>
        </button>
        <button className="card" style={tile} onClick={() => go("health")}>
          <div className="small muted">Schritte</div>
          <div className="big">{d.steps != null ? steps.toLocaleString("de-DE") : "–"}</div>
          <Bar pct={(steps / 10000) * 100} me={steps >= 10000} />
          <div className="small muted">Tagesziel 10.000</div>
        </button>
        <button className="card" style={tile} onClick={() => go("chall")}>
          <div className="small muted">Serie</div>
          <div className="big" style={{ color: "var(--orange)" }}>{more.data?.days ?? "–"}</div>
          <div className="small muted">Tage am Stück · {more.data?.weeks.training.weeks ?? 0} Wochen</div>
        </button>
        <button className="card" style={tile} onClick={() => go("cal")}>
          <div className="small muted">Als Nächstes</div>
          {next ? (
            <>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{next.title}</div>
              <div className="small muted">{next.date === t ? "heute" : fmtDate(next.date, { weekday: "long" })}{next.start ? `, ${next.start} Uhr` : ""}</div>
            </>
          ) : (
            <div className="small muted">Nichts geplant</div>
          )}
        </button>
      </div>

      <NutritionTile go={go} />

      <div className="shortcuts">
        <button className={"shortcut" + (strengthToday ? " on" : "")} onClick={() => openPlan("strength")}>
          <span className="ico" aria-hidden="true">🏋️</span>Kraft-Log
        </button>
        <button className="shortcut" onClick={() => openPlan("progress")}>
          <span className="ico" aria-hidden="true">📈</span>Statistik
        </button>
        <button className="shortcut" onClick={() => (sessionStorage.setItem("fitcrew-cal-view", "day"), go("cal"))}>
          <span className="ico" aria-hidden="true">🗓️</span>Tagesplaner
        </button>
        <button className={"shortcut" + (showRoutines ? " on" : "")} onClick={() => setShowRoutines(!showRoutines)} aria-expanded={showRoutines}>
          <span className="ico" aria-hidden="true">🧘</span>Aufwärmen & Dehnen
        </button>
      </div>
      {showRoutines && <RoutineList />}

      {goals.data && goals.data.goals.length > 0 && (
        <div className="card" style={{ gap: 8 }}>
          <div className="between"><div style={{ fontWeight: 600 }}>Deine Ziele</div><button className="linkbtn small muted" onClick={() => (sessionStorage.setItem("fitcrew-profile-jump", "goals"), go("profile"))}>Bearbeiten</button></div>
          {goals.data.goals.map((g) => {
            const pct = (g.value / g.target) * 100;
            const onTrack = g.value >= g.target * g.timeShare;
            return (
              <div key={g.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div className="between small">
                  <span>{g.target.toLocaleString("de-DE")} {g.unit} {PERIOD[g.period]}</span>
                  <span className={pct >= 100 ? "ok" : onTrack ? "" : "muted"}>{g.value.toLocaleString("de-DE")} · {pct >= 100 ? "geschafft" : onTrack ? "im Plan" : "noch hinterher"}</span>
                </div>
                <Bar pct={pct} me />
              </div>
            );
          })}
        </div>
      )}

      <div className="card" style={{ gap: 8 }}>
        <div className="between"><div style={{ fontWeight: 600 }}>Nächste 7 Tage</div><button className="linkbtn small muted" onClick={() => openPlan()}>Zum Plan</button></div>
        <div><QuickAddEvent date={t} notify={notify} onDone={() => (cal.reload(), day.reload())} /></div>
        {byDay.size === 0 && <div className="small muted">Noch nichts geplant. Unter Training kannst du dir einen Plan erstellen lassen.</div>}
        {[...byDay.entries()].map(([date, items]) => (
          <div key={date} className="row small" style={{ alignItems: "flex-start" }}>
            <span className="muted" style={{ width: 34, flex: "none" }}>{fmtDate(date, { weekday: "short" })}</span>
            <span className="grow">{items.map((i) => `${i.start ? i.start + " " : ""}${i.title}${i.type === "event" && !i.mine ? " (mit Freunden)" : ""}`).join(" · ")}</span>
          </div>
        ))}
        {d.week.length > 0 && (
          <div className="small muted">Am meisten Zeit hast du {fmtDate(d.week.slice().sort((a, b) => b.freeMin - a.freeMin)[0].date, { weekday: "long" })}.</div>
        )}
      </div>

      {recs.data && recs.data.crew.length > 0 && (
        <div className="card" style={{ gap: 8 }}>
          <div style={{ fontWeight: 600 }}>🏆 Neue Rekorde in der Crew</div>
          {recs.data.crew.slice(0, 3).map((r, i) => (
            <div key={i} className="small" style={{ lineHeight: 1.4 }}>
              <b>{r.me ? "Du" : r.user.name}</b> · {r.label}: <span className="accent" style={{ fontWeight: 700 }}>{r.value}</span>
              {r.previous && <span className="muted"> (vorher {r.previous})</span>}
            </div>
          ))}
        </div>
      )}

      {goals.data && goals.data.goals.length === 0 && (
        <button className="btn ghost" onClick={() => (sessionStorage.setItem("fitcrew-profile-jump", "goals"), go("profile"))}>+ Ziel setzen, z. B. 50 km im Monat</button>
      )}
      <YearReviewButton />
    </>
  );
}
