import { useEffect, useRef, useState, type ReactNode } from "react";

// Kleine Bausteine, die mehrere Tabs nutzen: Liniendiagramm, Overlay, Zeitformat, Ton.

/**
 * Liniendiagramm für eine Reihe (z. B. Gewicht über die Zeit). Eine Farbe, keine Legende,
 * Tippen oder Überfahren zeigt den Wert des nächsten Punkts. Darunter gibt es eine Tabelle als Alternative.
 */
export function LineChart({ points, unit, label, height = 170, digits = 1 }: { points: { x: string; y: number }[]; unit: string; label: string; height?: number; digits?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  if (points.length === 0) return <div className="small muted">Noch keine Werte.</div>;
  const W = 340, H = height, padL = 38, padR = 10, padT = 12, padB = 22;
  const ys = points.map((p) => p.y);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1e-9) (lo -= 1), (hi += 1);
  const span = hi - lo;
  lo -= span * 0.1;
  hi += span * 0.1;
  const t0 = Date.parse(points[0].x), t1 = Date.parse(points[points.length - 1].x);
  const x = (s: string) => (t1 === t0 ? (padL + W - padR) / 2 : padL + ((Date.parse(s) - t0) / (t1 - t0)) * (W - padL - padR));
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: digits });
  const ticks = [lo + (hi - lo) * 0.15, lo + (hi - lo) * 0.5, lo + (hi - lo) * 0.85];
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(" ");
  const dateLabel = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((clientX - r.left) / r.width) * W;
    let best = 0;
    points.forEach((p, i) => Math.abs(x(p.x) - px) < Math.abs(x(points[best].x) - px) && (best = i));
    setHover(best);
  };
  const h = hover != null ? points[hover] : null;
  return (
    <div style={{ position: "relative" }}>
      <svg
        ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${label}: ${points.length} Werte von ${fmt(points[0].y)} bis ${fmt(points[points.length - 1].y)} ${unit}`}
        onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)} style={{ touchAction: "pan-y", display: "block" }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{fmt(t)}</text>
          </g>
        ))}
        <text x={padL} y={H - 6} fontSize="10" fill="var(--muted)">{dateLabel(points[0].x)}</text>
        {points.length > 1 && <text x={W - padR} y={H - 6} fontSize="10" fill="var(--muted)" textAnchor="end">{dateLabel(points[points.length - 1].x)}</text>}
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.length <= 40 && points.map((p) => <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r="3" fill="var(--accent)" stroke="var(--card)" strokeWidth="2" />)}
        {h && (
          <g>
            <line x1={x(h.x)} x2={x(h.x)} y1={padT} y2={H - padB} stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={x(h.x)} cy={y(h.y)} r="5" fill="var(--accent)" stroke="var(--card)" strokeWidth="2" />
          </g>
        )}
      </svg>
      {h && (
        <div className="tip" style={{ left: `${Math.min(70, Math.max(5, (x(h.x) / W) * 100 - 15))}%` }}>
          <b>{fmt(h.y)} {unit}</b>
          <span className="muted"> · {dateLabel(h.x)}</span>
        </div>
      )}
    </div>
  );
}

/** Werte als Tabelle, aufklappbar unter einem Diagramm. */
export function ValueTable({ rows, unit, digits = 1 }: { rows: { x: string; y: number }[]; unit: string; digits?: number }) {
  return (
    <details className="small">
      <summary className="muted" style={{ cursor: "pointer" }}>Als Tabelle</summary>
      <div className="tpl-list" style={{ marginTop: 6, maxHeight: 220, overflow: "auto" }}>
        {rows.slice().reverse().map((r) => (
          <div key={r.x} className="between">
            <span className="muted">{new Date(r.x + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "2-digit" })}</span>
            <span>{r.y.toLocaleString("de-DE", { maximumFractionDigits: digits })} {unit}</span>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Overlay über dem Tab, z. B. für Timer, Details oder den Jahresrückblick. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
    };
  }, [onClose]);
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="between" style={{ alignItems: "center" }}>
          <div className="title">{title}</div>
          <button className="btn ghost small" onClick={onClose} aria-label="Schließen">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, "0")}`;

/** Kurzer Ton und Vibration, wenn ein Timer abläuft. */
export function beep() {
  try {
    navigator.vibrate?.([200, 100, 200]);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.2, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.5);
  } catch {
    // Ohne Ton geht es auch
  }
}

/** Sekunden-Takt, solange `on` gilt. Rechnet mit der Uhrzeit, damit der Timer im Hintergrund nicht nachgeht. */
export function useTick(on: boolean) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [on]);
}

export const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "numeric" }) =>
  new Date(d + "T12:00:00").toLocaleDateString("de-DE", opts);

export const num = (v: string) => Number(v.replace(",", "."));
