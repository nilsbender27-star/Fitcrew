import { useState } from "react";
import { api } from "../api";
import { Bar, Loading, todayIso, useLoad } from "../util";
import { addDays, weekStart } from "../../shared/logic";
import { fmtDate } from "../ui";

type Ch = {
  id: number; title: string; metric: string; unit: string; start: string; end: string; mine: boolean; creator: string; mode: "versus" | "team"; target: number | null; total: number;
  myStatus: "invited" | "joined" | null; state: "upcoming" | "running" | "done"; rows: { id: number; name: string; value: number; me: boolean }[]; invited: string[];
};
type More = {
  days: number;
  weeks: { training: { weeks: number; thisWeek: number; best: number }; three: { weeks: number; best: number }; moving: { weeks: number; best: number } };
  milestones: { id: string; name: string; earned: boolean; progress: number }[];
  ranking: { from: string; sessions: { id: number; name: string; value: number; me: boolean }[]; minutes: { id: number; name: string; value: number; me: boolean }[] };
};
type Rec = { key: string; label: string; value: string; previous: string | null; date: string; fresh: boolean };

const METRICS = [["sessions", "Einheiten"], ["steps", "Schritte"], ["km", "Kilometer"], ["hm", "Höhenmeter"], ["minutes", "Trainingszeit"]] as const;

/** Selbst angelegte Challenges mit Freunden: gegeneinander oder gemeinsam auf ein Ziel. */
export function FriendChallenges({ notify }: { notify: (m: string) => void }) {
  const { data, error, reload } = useLoad<{ challenges: Ch[] }>("/friend-challenges");
  const [form, setForm] = useState(false);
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
  return (
    <>
      {data.challenges.length === 0 && !form && <div className="small muted">Noch keine eigene Challenge. Fordere deine Freunde heraus, zum Beispiel: Wer schafft im Monat die meisten Schritte?</div>}
      {data.challenges.map((c) => {
        const top = Math.max(1, ...c.rows.map((r) => r.value));
        const daysLeft = Math.round((Date.parse(c.end) - Date.parse(todayIso())) / 864e5);
        return (
          <div key={c.id} className={"card" + (c.myStatus === "invited" ? " hl" : "")}>
            <div className="between">
              <div className="grow">
                <div className="small muted">
                  {c.mode === "team" ? "Gemeinsam" : "Gegeneinander"} · {fmtDate(c.start, { day: "numeric", month: "numeric" })}–{fmtDate(c.end, { day: "numeric", month: "numeric" })} ·{" "}
                  {c.state === "upcoming" ? "startet bald" : c.state === "done" ? "vorbei" : daysLeft === 0 ? "letzter Tag" : `noch ${daysLeft} Tage`}
                </div>
                <div className="title">{c.title}</div>
              </div>
              {c.mine ? (
                <button className="btn danger small" onClick={() => confirm("Challenge löschen?") && run(() => api(`/friend-challenges/${c.id}`, { method: "DELETE" }))}>×</button>
              ) : c.myStatus === "joined" && c.state !== "done" ? (
                <button className="btn ghost small" onClick={() => confirm("Challenge verlassen?") && run(() => api(`/friend-challenges/${c.id}/join`, { method: "DELETE" }))}>Verlassen</button>
              ) : null}
            </div>
            {c.myStatus === "invited" ? (
              <>
                <div className="small" style={{ lineHeight: 1.45 }}>{c.creator} lädt dich ein. Wenn du mitmachst, sehen die anderen in dieser Challenge deine Summe ({c.unit}).</div>
                <div className="grid2">
                  <button className="btn ghost" onClick={() => run(() => api(`/friend-challenges/${c.id}/join`, { method: "DELETE" }), "Abgelehnt")}>Ablehnen</button>
                  <button className="btn" onClick={() => run(() => api(`/friend-challenges/${c.id}/join`, { body: {} }), "Du bist dabei")}>Mitmachen</button>
                </div>
              </>
            ) : c.mode === "team" ? (
              <>
                <div className="between"><span className="big">{c.total.toLocaleString("de-DE")}</span><span className="muted">von {(c.target ?? 0).toLocaleString("de-DE")} {c.unit}</span></div>
                <Bar pct={(c.total / (c.target || 1)) * 100} me />
                {c.rows.map((r) => (
                  <div key={r.id} className="between small"><span>{r.name}{r.me ? " (du)" : ""}</span><span className="muted">{r.value.toLocaleString("de-DE")} {c.unit}</span></div>
                ))}
              </>
            ) : (
              c.rows.map((r, i) => (
                <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div className="between" style={{ fontSize: 14 }}>
                    <span style={{ fontWeight: 600 }}>{i === 0 && r.value > (c.rows[1]?.value ?? 0) ? "🏆 " : `${i + 1}. `}{r.name}{r.me ? " (du)" : ""}</span>
                    <span>{r.value.toLocaleString("de-DE")} {c.unit}</span>
                  </div>
                  <Bar pct={(r.value / top) * 100} me={r.me} />
                </div>
              ))
            )}
            {c.invited.length > 0 && c.myStatus === "joined" && <div className="small muted">Eingeladen, noch nicht dabei: {c.invited.join(", ")}</div>}
          </div>
        );
      })}
      {form ? <NewChallenge notify={notify} onDone={() => (setForm(false), reload())} /> : <button className="btn ghost" onClick={() => setForm(true)}>+ Challenge mit Freunden starten</button>}
    </>
  );
}

function NewChallenge({ notify, onDone }: { notify: (m: string) => void; onDone: () => void }) {
  const friends = useLoad<{ friends: { id: number; name: string }[] }>("/friends");
  const t = todayIso();
  const monthEnd = (() => {
    const d = new Date(t + "T12:00:00");
    return new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).toISOString().slice(0, 10);
  })();
  const [f, setF] = useState({ title: "", metric: "steps", mode: "versus", target: "", period: "month", start: t, end: monthEnd });
  const [members, setMembers] = useState<number[]>([]);
  const periods: Record<string, [string, string]> = { week: [t, addDays(weekStart(t), 6)], month: [t, monthEnd], custom: [f.start, f.end] };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const [start, end] = periods[f.period];
    const label = METRICS.find((m) => m[0] === f.metric)![1];
    try {
      await api("/friend-challenges", {
        body: {
          title: f.title.trim() || (f.mode === "team" ? `Gemeinsam ${f.target} ${label}` : `Meiste ${label} ${f.period === "week" ? "der Woche" : f.period === "month" ? "im Monat" : ""}`.trim()),
          metric: f.metric, mode: f.mode, target: f.mode === "team" ? Number(f.target.replace(/\./g, "").replace(",", ".")) : null, start, end, memberIds: members,
        },
      });
      notify("Challenge gestartet, deine Freunde bekommen eine Einladung");
      onDone();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  return (
    <form className="card hl" onSubmit={save}>
      <div style={{ fontWeight: 600, fontSize: 14 }}>Neue Challenge</div>
      <div className="seg">
        <button type="button" className={f.mode === "versus" ? "on" : ""} onClick={() => setF({ ...f, mode: "versus" })}>Gegeneinander</button>
        <button type="button" className={f.mode === "team" ? "on" : ""} onClick={() => setF({ ...f, mode: "team" })}>Gemeinsames Ziel</button>
      </div>
      <label className="field">Was zählt?
        <select className="input" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value })}>
          {METRICS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      {f.mode === "team" && <label className="field">Gemeinsames Ziel<input className="input" inputMode="decimal" required value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} placeholder="z. B. 500000 Schritte oder 200 km" /></label>}
      <div className="label">Zeitraum</div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {[["week", "Diese Woche"], ["month", "Dieser Monat"], ["custom", "Eigene Daten"]].map(([k, l]) => (
          <button type="button" key={k} className={"pill" + (f.period === k ? " on" : "")} onClick={() => setF({ ...f, period: k })}>{l}</button>
        ))}
      </div>
      {f.period === "custom" && (
        <div className="grid2">
          <label className="field">Von<input className="input" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
          <label className="field">Bis<input className="input" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        </div>
      )}
      <label className="field">Name (optional)<input className="input" value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="z. B. Dezember-Schrittduell" /></label>
      <div className="label">Wen lädst du ein?</div>
      {friends.data?.friends.length === 0 && <div className="small muted">Erst unter Crew → Freunde jemanden hinzufügen.</div>}
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {friends.data?.friends.map((fr) => (
          <button type="button" key={fr.id} className={"pill" + (members.includes(fr.id) ? " on" : "")} onClick={() => setMembers(members.includes(fr.id) ? members.filter((x) => x !== fr.id) : [...members, fr.id])}>{fr.name}</button>
        ))}
      </div>
      <div className="small muted">Einheiten zählen Aktivitäten und erledigte Plan-Einheiten. Schritte kommen von der Uhr.</div>
      <div className="grid2">
        <button type="button" className="btn ghost" onClick={onDone}>Abbrechen</button>
        <button className="btn" disabled={!members.length}>Starten</button>
      </div>
    </form>
  );
}

/** Wochen-Serien, Wochen-Rangliste, Rekorde und Meilensteine. */
export function MoreStats() {
  const more = useLoad<More>("/challenges/more");
  const recs = useLoad<{ mine: Rec[] }>("/records");
  const [rank, setRank] = useState<"sessions" | "minutes">("sessions");
  const [allRecs, setAllRecs] = useState(false);
  if (!more.data) return <Loading error={more.error} />;
  const m = more.data;
  const rows = m.ranking[rank];
  const top = Math.max(1, ...rows.map((r) => r.value));
  const myRecs = recs.data?.mine ?? [];
  return (
    <>
      <div className="section">Serien in Wochen</div>
      <div className="grid3">
        {[
          [m.weeks.training.weeks, "Wochen mit Training", m.weeks.training.best],
          [m.weeks.three.weeks, "Wochen mit 3+ Trainings", m.weeks.three.best],
          [m.weeks.moving.weeks, "Wochen mit 5+ aktiven Tagen", m.weeks.moving.best],
        ].map(([v, l, b]) => (
          <div key={String(l)} className="card" style={{ alignItems: "center", gap: 2, padding: 12 }}>
            <div className="big" style={{ color: "var(--orange)" }}>{v}</div>
            <div className="small muted" style={{ textAlign: "center" }}>{l}</div>
            <div className="small muted">Rekord {b}</div>
          </div>
        ))}
      </div>

      <div className="section">Wochen-Rangliste</div>
      <div className="card">
        <div className="seg">
          <button className={rank === "sessions" ? "on" : ""} onClick={() => setRank("sessions")}>Einheiten</button>
          <button className={rank === "minutes" ? "on" : ""} onClick={() => setRank("minutes")}>Trainingszeit</button>
        </div>
        <div className="small muted">Seit Montag, {fmtDate(m.ranking.from, { day: "numeric", month: "numeric" })}</div>
        {rows.map((r, i) => (
          <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div className="between" style={{ fontSize: 14 }}>
              <span style={{ fontWeight: 600 }}>{i + 1}. {r.name}{r.me ? " (du)" : ""}</span>
              <span>{rank === "minutes" ? `${Math.floor(r.value / 60)}:${String(r.value % 60).padStart(2, "0")} h` : r.value}</span>
            </div>
            <Bar pct={(r.value / top) * 100} me={r.me} />
          </div>
        ))}
      </div>

      <div className="section">Persönliche Rekorde</div>
      <div className="card" style={{ gap: 8 }}>
        {myRecs.length === 0 && <div className="small muted">Sobald du trainierst, erkennt FitCrew deine Bestwerte automatisch und feiert neue mit einer Mitteilung.</div>}
        {(allRecs ? myRecs : myRecs.slice(0, 6)).map((r) => (
          <div key={r.key} className="between">
            <span className="grow small">{r.fresh && r.date >= addDays(todayIso(), -7) ? "🏆 " : ""}{r.label}<br /><span className="muted">{fmtDate(r.date, { day: "numeric", month: "short", year: "numeric" })}{r.previous ? ` · vorher ${r.previous}` : ""}</span></span>
            <span className="display accent" style={{ fontWeight: 700 }}>{r.value}</span>
          </div>
        ))}
        {myRecs.length > 6 && <button className="linkbtn small muted" onClick={() => setAllRecs(!allRecs)}>{allRecs ? "Weniger" : `Alle ${myRecs.length} zeigen`}</button>}
        {myRecs.some((r) => r.key.startsWith("est_")) && <div className="small muted">Bestzeiten sind aus der Ø-Pace längerer Läufe geschätzt.</div>}
      </div>

      <div className="section">Meilensteine · {m.milestones.filter((b) => b.earned).length} von {m.milestones.length}</div>
      <div className="grid3">
        {m.milestones.map((b) => (
          <div key={b.id} className="card" style={{ alignItems: "center", padding: "12px 8px", gap: 6, opacity: b.earned ? 1 : 0.75 }}>
            <svg viewBox="0 0 40 40" className="badge-ring" aria-hidden="true">
              <circle cx="20" cy="20" r="16" fill="none" stroke="var(--line)" strokeWidth="4" />
              <circle cx="20" cy="20" r="16" fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${b.progress * 100.5} 100.5`} transform="rotate(-90 20 20)" />
              {b.earned && <path d="M14 20 L18 24 L26 15" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />}
            </svg>
            <div style={{ fontSize: 11, textAlign: "center", lineHeight: 1.3 }}>{b.name}</div>
            {!b.earned && <div className="small muted">{Math.round(b.progress * 100)} %</div>}
          </div>
        ))}
      </div>
    </>
  );
}
