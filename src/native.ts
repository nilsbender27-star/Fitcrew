import { api } from "./api";
import { uploadHealth, type HealthRows } from "./appleHealth";

// Brücke zur iPhone-App (ios-app/, Swift-Plugin „FitCrewNative“): Apple Health und Apple-Push.
// Im Browser ist nichts davon da, alle Aufrufe sind deshalb mit isNativeApp() abgesichert.

type Bridge = { isNativePlatform?: () => boolean; nativePromise?: <T>(plugin: string, method: string, options?: object) => Promise<T> };
const bridge = () => (window as { Capacitor?: Bridge }).Capacitor;

/** Läuft FitCrew in der iPhone-App statt im Browser? */
export const isNativeApp = () => bridge()?.isNativePlatform?.() === true;

function call<T>(method: string, options: object = {}): Promise<T> {
  const b = bridge();
  if (!b?.nativePromise) return Promise.reject(new Error("Geht nur in der iPhone-App"));
  return b.nativePromise<T>("FitCrewNative", method, options);
}

// ---------- Apple Health ----------

const ON = "fitcrew-native-health";
const LAST = "fitcrew-native-health-last";
const DAY = 864e5;

export const nativeHealthOn = () => localStorage.getItem(ON) === "1";
export const nativeHealthLast = () => Number(localStorage.getItem(LAST)) || null;

/** Wie viele Tage gelesen werden: beim ersten Mal 90, danach alles seit dem letzten Abgleich plus zwei Tage Puffer. */
export function healthDays(last: number | null, now = Date.now()): number {
  if (!last || last > now) return 90;
  return Math.min(90, Math.ceil((now - last) / DAY) + 2);
}

let running: Promise<HealthRows | null> | null = null;

export function syncNativeHealth(): Promise<HealthRows | null> {
  return (running ??= (async () => {
    const started = Date.now();
    const rows = await call<HealthRows>("readHealth", { days: healthDays(nativeHealthLast()) });
    await uploadHealth(rows, { live: true });
    localStorage.setItem(LAST, String(started));
    return rows;
  })().finally(() => (running = null)));
}

export async function enableNativeHealth(): Promise<HealthRows | null> {
  await call("authorizeHealth");
  const r = await syncNativeHealth();
  localStorage.setItem(ON, "1");
  return r;
}

export function disableNativeHealth() {
  localStorage.removeItem(ON);
  localStorage.removeItem(LAST);
}

// ---------- Mitteilungen ----------

const TOKEN = "fitcrew-apns-token";
export const nativePushOn = () => !!localStorage.getItem(TOKEN);

export async function enableNativePush(): Promise<void> {
  const { apns } = await api<{ apns?: boolean }>("/push");
  if (!apns) throw new Error("Mitteilungen für die iPhone-App sind auf dem Server noch nicht eingerichtet");
  const { token } = await call<{ token: string }>("registerPush");
  await api("/push/apns", { body: { token } });
  localStorage.setItem(TOKEN, token);
}

export async function disableNativePush(): Promise<void> {
  const token = localStorage.getItem(TOKEN);
  if (token) await api(`/push/apns/${token}`, { method: "DELETE" });
  localStorage.removeItem(TOKEN);
}

/** Apple kann das Gerätetoken ändern, deshalb bei jedem Start neu melden. */
async function refreshPush() {
  if (nativePushOn()) await enableNativePush();
}

// ---------- Start ----------

/** Beim Start und bei jeder Rückkehr in die App: Health abgleichen (höchstens alle 15 Minuten) und angetippte Mitteilung öffnen. */
export function startNative(open: (url: string) => void, synced: () => void): () => void {
  if (!isNativeApp()) return () => {};
  const openPending = () => call<{ url?: string }>("takeOpenUrl").then((r) => r.url && open(r.url), () => {});
  const tick = () => {
    if (document.visibilityState !== "visible") return;
    openPending();
    if (nativeHealthOn() && Date.now() - (nativeHealthLast() ?? 0) > 15 * 60_000) syncNativeHealth().then(synced, (e) => console.warn("Apple Health", e));
  };
  tick();
  refreshPush().catch((e) => console.warn("Apple-Push", e));
  document.addEventListener("visibilitychange", tick);
  window.addEventListener("fitcrewOpen", openPending);
  return () => {
    document.removeEventListener("visibilitychange", tick);
    window.removeEventListener("fitcrewOpen", openPending);
  };
}
