export class ApiError extends Error {
  constructor(message: string, public status = 0) {
    super(message);
  }
}

// Läuft die Anmeldung bei Cloudflare Access ab, leitet Access API-Aufrufe auf seine Login-Seite um.
// fetch() scheitert dann (andere Domain) und es kommt kein JSON zurück. Ein Neuladen der Seite
// zeigt die Login-Seite. Das betrifft vor allem die iPhone-App, die oft tagelang im Hintergrund liegt.
// Höchstens einmal pro Minute, damit bei einem echten Fehler keine Schleife entsteht.
function reloadForLogin(): boolean {
  if (!navigator.onLine) return false;
  const last = Number(sessionStorage.getItem("fitcrew-relogin") ?? 0);
  if (Date.now() - last < 60_000) return false;
  sessionStorage.setItem("fitcrew-relogin", String(Date.now()));
  location.reload();
  return true;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    if (reloadForLogin()) return new Promise<T>(() => {});
    throw new ApiError(navigator.onLine ? "Server nicht erreichbar" : "Keine Internetverbindung");
  }
  const loginPage = res.redirected && new URL(res.url).host !== location.host;
  // 401 vom eigenen Server heißt: nicht angemeldet, App.tsx zeigt dann die Anmeldeseite
  if (loginPage && reloadForLogin()) return new Promise<T>(() => {});
  // Der Service Worker liefert ohne Netz den letzten Stand und markiert ihn.
  window.dispatchEvent(new CustomEvent("fitcrew-offline", { detail: res.headers.get("X-FitCrew-Offline") === "1" }));
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `Fehler ${res.status}`, res.status);
  return data as T;
}
