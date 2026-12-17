import { useState } from "react";
import type { TabProps } from "../App";
import { Bar, Loading, useLoad } from "../util";
import { fmtDuration } from "../../shared/logic";
import { FriendChallenges, MoreStats } from "./FriendChallenges";
import { YearReviewButton } from "./YearReview";

type Data = {
  challenges: { id: string; title: string; sub: string; unit: string; rows: { id: number; name: string; value: number; me: boolean }[] }[];
  streaks: { id: string; label: string; days: number }[];
  badges: { id: string; name: string; earned: boolean }[];
  best: { label: string; seconds: number }[];
};

export default function Challenges({ notify }: TabProps) {
  const { data, error } = useLoad<Data>("/challenges");
  const [pick, setPick] = useState("km");
  if (!data) return <Loading error={error} />;
  const ch = data.challenges.find((c) => c.id === pick)!;
  const top = Math.max(1, ...ch.rows.map((r) => r.value));
  return (
    <>
      <div className="seg">
        {data.challenges.map((c) => (
          <button key={c.id} className={c.id === pick ? "on" : ""} onClick={() => setPick(c.id)}>
            {c.id === "km" ? "Kilometer" : c.id === "hm" ? "Höhenmeter" : "Schlaf"}
          </button>
        ))}
      </div>
      <div className="card">
        <div>
          <div className="title">{ch.title}</div>
          <div className="small muted">{ch.sub}</div>
        </div>
        {ch.rows.length === 0 && <div className="small muted">Noch keine Werte. Wer seinen Schlaf teilt, taucht hier auf.</div>}
        {ch.rows.map((r, i) => (
          <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div className="between" style={{ fontSize: 14 }}>
              <span style={{ fontWeight: 600 }}>{i + 1}. {r.name}{r.me ? " (du)" : ""}</span>
              <span>{r.value.toLocaleString("de-DE")} {ch.unit}</span>
            </div>
            <Bar pct={(r.value / top) * 100} me={r.me} />
          </div>
        ))}
      </div>
      <div className="section">Eure Challenges</div>
      <FriendChallenges notify={notify} />
      <div className="section">Deine Serien</div>
      <div className="grid3">
        {data.streaks.map((s) => (
          <div key={s.id} className="card" style={{ alignItems: "center", gap: 2, padding: 12 }}>
            <div className="big" style={{ color: "var(--orange)" }}>{s.days}</div>
            <div className="small muted" style={{ textAlign: "center" }}>{s.label}</div>
          </div>
        ))}
      </div>
      {data.best.length > 0 && (
        <>
          <div className="section">Bestzeiten</div>
          <div className="card" style={{ gap: 6 }}>
            {data.best.map((b) => (
              <div key={b.label} className="between">
                <span>{b.label}</span>
                <span className="display accent" style={{ fontWeight: 700 }}>{fmtDuration(b.seconds)}</span>
              </div>
            ))}
            <div className="small muted">Geschätzt aus deiner Ø-Pace bei Läufen, die mindestens so lang waren.</div>
          </div>
        </>
      )}
      <div className="section">Abzeichen · {data.badges.filter((b) => b.earned).length} von {data.badges.length}</div>
      <div className="grid3">
        {data.badges.map((b) => (
          <div key={b.id} className="card" style={{ alignItems: "center", padding: "12px 8px", gap: 6, opacity: b.earned ? 1 : 0.5 }}>
            <svg viewBox="0 0 40 40" width="36" height="36" aria-hidden="true">
              <path d="M20 3 L35 11 V29 L20 37 L5 29 V11 Z" fill="none" stroke={b.earned ? "var(--accent)" : "#5a6170"} strokeWidth="2.5" />
              {b.earned && <path d="M14 20 L18 24 L26 15" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />}
            </svg>
            <div style={{ fontSize: 11, textAlign: "center", lineHeight: 1.3 }}>{b.name}</div>
          </div>
        ))}
      </div>
      <MoreStats />
      <YearReviewButton />
    </>
  );
}
