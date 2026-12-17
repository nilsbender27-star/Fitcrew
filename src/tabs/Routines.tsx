import { useEffect, useRef, useState } from "react";
import { ROUTINES, type Routine } from "../../shared/library";
import { Sheet, beep, mmss, useTick } from "../ui";

/** Liste der Aufwärm- und Dehnroutinen. Tippen startet den Timer. */
export function RoutineList({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState<Routine | null>(null);
  return (
    <>
      <div className={compact ? "row" : "card"} style={compact ? { flexWrap: "wrap", gap: 6 } : undefined}>
        {!compact && <div style={{ fontWeight: 600 }}>Aufwärmen und Dehnen</div>}
        {ROUTINES.map((r) =>
          compact ? (
            <button key={r.id} className="pill" onClick={() => setOpen(r)}>▶ {r.name}</button>
          ) : (
            <button key={r.id} className="between linkbtn" style={{ textDecoration: "none", padding: "6px 0" }} onClick={() => setOpen(r)}>
              <span className="grow"><span style={{ fontWeight: 600 }}>{r.name}</span><br /><span className="small muted">{r.note}</span></span>
              <span className="accent">▶</span>
            </button>
          ),
        )}
      </div>
      {open && <RoutinePlayer routine={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Führt Schritt für Schritt durch eine Routine, mit Countdown, Ton am Ende jedes Schritts und Pause. */
export function RoutinePlayer({ routine, onClose }: { routine: Routine; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [endAt, setEndAt] = useState<number | null>(null);
  const [paused, setPaused] = useState<number | null>(routine.steps[0].seconds); // verbleibende Sekunden, wenn pausiert
  const done = i >= routine.steps.length;
  useTick(endAt != null);
  const left = endAt != null ? Math.ceil((endAt - Date.now()) / 1000) : paused ?? 0;
  const fired = useRef(-1);
  useEffect(() => {
    if (endAt == null || left > 0 || fired.current === i) return;
    fired.current = i;
    beep();
    const next = i + 1;
    setI(next);
    setEndAt(next < routine.steps.length ? Date.now() + routine.steps[next].seconds * 1000 : null);
  }, [left, endAt, i, routine.steps]);
  const total = routine.steps.reduce((a, s) => a + s.seconds, 0);
  const step = routine.steps[Math.min(i, routine.steps.length - 1)];
  const go = (n: number) => {
    const k = Math.max(0, Math.min(routine.steps.length - 1, n));
    fired.current = -1;
    setI(k);
    if (endAt != null) setEndAt(Date.now() + routine.steps[k].seconds * 1000);
    else setPaused(routine.steps[k].seconds);
  };
  return (
    <Sheet title={routine.name} onClose={onClose}>
      {done ? (
        <div className="empty">
          <div className="title">Geschafft 💪</div>
          {Math.round(total / 60)} Minuten, {routine.steps.length} Übungen.
          <br />
          <button className="btn" style={{ marginTop: 12 }} onClick={onClose}>Fertig</button>
        </div>
      ) : (
        <>
          <div className="small muted">Schritt {i + 1} von {routine.steps.length}</div>
          <div className="title">{step.name}</div>
          <div className="small" style={{ lineHeight: 1.5 }}>{step.how}</div>
          <div className="timer" aria-live="polite">{mmss(left)}</div>
          <div className="bar"><div className="me" style={{ width: `${100 - (left / step.seconds) * 100}%` }} /></div>
          <div className="grid3">
            <button className="btn ghost" onClick={() => go(i - 1)} disabled={i === 0}>Zurück</button>
            {endAt != null ? (
              <button className="btn" onClick={() => (setPaused(left), setEndAt(null))}>Pause</button>
            ) : (
              <button className="btn" onClick={() => (setEndAt(Date.now() + left * 1000), setPaused(null))}>{i === 0 && left === step.seconds ? "Start" : "Weiter"}</button>
            )}
            <button className="btn ghost" onClick={() => go(i + 1)} disabled={i === routine.steps.length - 1}>Nächste</button>
          </div>
          <div className="tpl-list small">
            {routine.steps.map((s, k) => (
              <div key={k} className="between" style={{ opacity: k < i ? 0.5 : 1, fontWeight: k === i ? 700 : 400 }}>
                <span>{s.name}</span>
                <span className="muted">{mmss(s.seconds)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}
