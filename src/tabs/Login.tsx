import { useEffect, useState } from "react";
import { api } from "../api";

export const LOGIN_RESULT: Record<string, string> = {
  ok: "Angemeldet",
  abgebrochen: "Anmeldung abgebrochen",
  fehler: "Die Anmeldung ging schief, bitte noch einmal versuchen",
  einwilligung: "Für ein neues Konto brauchen wir deine Einwilligung unten",
  verknuepft: "Diese Apple-Anmeldung gehört schon zu einem anderen Konto",
  aus: "Mit Apple anmelden ist noch nicht eingerichtet",
};

/** Ergebnis der Apple-Anmeldung aus der Adresse lesen und entfernen. */
export function takeLoginResult(): string | null {
  const q = new URLSearchParams(location.search);
  const r = q.get("login");
  if (!r) return null;
  history.replaceState(null, "", location.pathname + location.hash);
  return LOGIN_RESULT[r] ?? null;
}

export function AppleButton({ href, label, disabled }: { href: string; label: string; disabled?: boolean }) {
  return (
    <button className="btn apple" disabled={disabled} onClick={() => (location.href = href)}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
        <path d="M16.4 12.6c0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.7.9-.8 0-2-.9-3.2-.9-1.700 0-3.200 1-4 2.400-1.700 3-.4 7.400 1.200 9.800.8 1.200 1.800 2.500 3.100 2.500 1.200-.1 1.700-.8 3.200-.8s1.900.8 3.200.8 2.200-1.200 3-2.400c.9-1.400 1.300-2.700 1.300-2.800-.1 0-2.600-1-2.600-3.700zM14 5.300c.7-.8 1.100-1.900 1-3-1 0-2.100.6-2.800 1.400-.6.7-1.200 1.900-1 3 1.100.1 2.200-.6 2.800-1.400z" />
      </svg>
      {label}
    </button>
  );
}

/** Anmeldeseite. Erscheint nur, wenn Cloudflare Access nicht mehr vor der App liegt. */
export default function Login({ message }: { message: string | null }) {
  const [cfg, setCfg] = useState<{ apple: boolean; review: boolean } | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [review, setReview] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState(message);
  useEffect(() => {
    api("/auth/config").then(setCfg, (e) => setError(e.message));
  }, []);
  const reviewLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/auth/review", { body: { password } });
      location.replace("/");
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="app">
      <main className="main" style={{ paddingTop: "calc(72px + env(safe-area-inset-top))" }}>
        <div style={{ textAlign: "center" }}>
          <img src="/icon-192.png" alt="" width={84} height={84} style={{ borderRadius: 20 }} />
          <h1>FitCrew</h1>
          <div className="muted">Training, Erholung und deine Crew an einem Ort</div>
        </div>
        {error && <div className="card"><span className="err" role="alert">{error}</span></div>}
        {cfg && (
          <div className="card">
            {cfg.apple ? (
              <>
                <label className="row small" style={{ alignItems: "flex-start", lineHeight: 1.45 }}>
                  <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 3, flex: "none" }} />
                  <span>Ich bin mindestens 16 und willige ein, dass FitCrew meine Trainings- und Gesundheitsdaten verarbeitet, wie in der <a href="/datenschutz" className="accent">Datenschutzerklärung</a> beschrieben. Das kann ich jederzeit widerrufen.</span>
                </label>
                <AppleButton label="Mit Apple anmelden" disabled={!agreed} href="/api/auth/apple/start?consent=1" />
              </>
            ) : <div className="small muted">Die Anmeldung ist noch nicht eingerichtet.</div>}
            {cfg.review && (review ? (
              <form onSubmit={reviewLogin} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label className="field">App Review password
                  <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required />
                </label>
                <button className="btn ghost">Sign in</button>
              </form>
            ) : <button className="linkbtn small muted" style={{ alignSelf: "center" }} onClick={() => setReview(true)}>App Review</button>)}
          </div>
        )}
        <div className="small muted" style={{ textAlign: "center" }}><a href="/datenschutz" className="muted">Datenschutz</a> · <a href="/support" className="muted">Hilfe und Kontakt</a></div>
      </main>
    </div>
  );
}
