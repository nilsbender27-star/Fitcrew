import type { Env } from "./env";
import { b64url, type PushMessage } from "./push";

// Mitteilungen an die iPhone-App über Apples Push-Dienst (APNs), angemeldet mit einem .p8-Schlüssel (ES256).
// Ohne die drei Secrets APNS_KEY, APNS_KEY_ID und APPLE_TEAM_ID ist dieser Weg aus.

export const APNS_TOPIC = "de.nilsbender.fitcrew";
const APNS_HOST = "https://api.push.apple.com";

export const apnsEnabled = (env: Env) => !!(env.APNS_KEY && env.APNS_KEY_ID && env.APPLE_TEAM_ID);
export const isApnsToken = (t: string) => /^[0-9a-f]{64,200}$/.test(t);

// Apple will dasselbe Token 20 bis 60 Minuten lang wiederverwendet sehen.
let cached: { jwt: string; iat: number; keyId: string } | null = null;

export async function apnsJwt(env: Env, now = Math.floor(Date.now() / 1000)): Promise<string> {
  if (cached && cached.keyId === env.APNS_KEY_ID && now - cached.iat < 40 * 60) return cached.jwt;
  const der = Uint8Array.from(atob(env.APNS_KEY!.replace(/-----[^-]+-----/g, "").replace(/\\n|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const enc = new TextEncoder();
  const part = (o: unknown) => b64url(enc.encode(JSON.stringify(o)));
  const data = `${part({ alg: "ES256", kid: env.APNS_KEY_ID })}.${part({ iss: env.APPLE_TEAM_ID, iat: now })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(data));
  cached = { jwt: `${data}.${b64url(sig)}`, iat: now, keyId: env.APNS_KEY_ID! };
  return cached.jwt;
}

/** Schickt eine Mitteilung an alle iPhones einer Person. Abgemeldete Geräte werden gelöscht. */
export async function notifyApns(env: Env, userId: number, msg: PushMessage): Promise<number> {
  if (!apnsEnabled(env)) return 0;
  const { results } = await env.DB.prepare("SELECT token FROM apns_devices WHERE user_id = ?").bind(userId).all<{ token: string }>();
  let sent = 0;
  for (const { token } of results) {
    try {
      const res = await fetch(`${APNS_HOST}/3/device/${token}`, {
        method: "POST",
        headers: {
          Authorization: `bearer ${await apnsJwt(env)}`,
          "apns-topic": APNS_TOPIC,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-expiration": String(Math.floor(Date.now() / 1000) + 86400),
          ...(msg.tag ? { "apns-collapse-id": msg.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) } : {}),
        },
        body: JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: "default" }, url: msg.url ?? "/" }),
      });
      if (res.ok) {
        sent++;
        continue;
      }
      const reason = ((await res.json().catch(() => ({}))) as { reason?: string }).reason;
      if (res.status === 410 || reason === "BadDeviceToken") {
        await env.DB.prepare("DELETE FROM apns_devices WHERE token = ?").bind(token).run();
      } else {
        console.warn("APNs fehlgeschlagen", res.status, reason);
      }
    } catch (e) {
      console.warn("APNs fehlgeschlagen", e);
    }
  }
  return sent;
}
