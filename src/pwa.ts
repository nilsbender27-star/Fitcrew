import { api } from "./api";

// Alles rund um "FitCrew als App auf dem Home-Bildschirm": Service Worker, Installation, Push.

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("Service Worker:", e));
  });
}

/** Läuft FitCrew als installierte App (vom Home-Bildschirm gestartet)? */
export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** Läuft FitCrew in der iPhone-App (Capacitor-Hülle aus ios-app/) statt im Browser? */
export const isNativeApp = () =>
  (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Push geht im Browser dieses Geräts überhaupt? Auf dem iPhone nur als installierte App. */
export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Muss direkt aus einem Tipp auf einen Knopf aufgerufen werden, sonst fragt iOS nicht nach. */
export async function enablePush(): Promise<void> {
  if (isNativeApp()) throw new Error("In der iPhone-App gibt es keine Mitteilungen");
  if (!pushSupported()) throw new Error(isIos() && !isStandalone() ? "Erst FitCrew zum Home-Bildschirm hinzufügen" : "Dieser Browser kann keine Mitteilungen");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Mitteilungen sind in den Einstellungen ausgeschaltet");
  const { enabled, publicKey } = await api<{ enabled: boolean; publicKey: string | null }>("/push");
  if (!enabled || !publicKey) throw new Error("Push ist auf dem Server noch nicht eingerichtet");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Passt der gespeicherte Schlüssel nicht mehr (neues Schlüsselpaar auf dem Server), neu abonnieren.
  const old = sub?.options.applicationServerKey;
  if (sub && old && btoa(String.fromCharCode(...new Uint8Array(old))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api("/push/subscribe", { body: sub.toJSON() });
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/push/unsubscribe", { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
