import { describe, expect, it, vi } from "vitest";
import { importJWK, jwtVerify } from "jose";
import { b64url, encryptPayload, fromB64url, isPushEndpoint, notifyUser } from "../worker/push";
import type { Env } from "../worker/env";

const enc = new TextEncoder();

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** Entschlüsselt wie der Browser (RFC 8291), unabhängig vom Code in worker/push.ts. */
async function decrypt(body: Uint8Array<ArrayBuffer>, ua: CryptoKeyPair, auth: Uint8Array<ArrayBuffer>): Promise<string> {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer).getUint32(16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  expect(rs).toBe(4096);
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
  const info = new Uint8Array([...enc.encode("WebPush: info\0"), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(auth, ecdh, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

async function browserSubscription() {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = b64url((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  return { ua, auth, sub: { endpoint: "https://web.push.apple.com/QAbc123", p256dh, auth: b64url(auth) } };
}

describe("Web Push", () => {
  it("verschlüsselt so, dass der Browser es lesen kann", async () => {
    const { ua, auth, sub } = await browserSubscription();
    const body = await encryptPayload(sub, enc.encode('{"title":"Hallo"}'));
    expect(await decrypt(body, ua, auth)).toBe('{"title":"Hallo"}');
  });

  it("kodiert Base64url hin und zurück", () => {
    const b = crypto.getRandomValues(new Uint8Array(65));
    expect(fromB64url(b64url(b))).toEqual(b);
  });

  it("lässt nur echte Push-Dienste zu", () => {
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(isPushEndpoint("https://evil.example.com/web.push.apple.com")).toBe(false);
    expect(isPushEndpoint("http://web.push.apple.com/abc")).toBe(false);
    expect(isPushEndpoint("kaputt")).toBe(false);
  });

  it("schickt mit gültigem VAPID-Token und löscht abgelaufene Abos", async () => {
    const vapid = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const pub = b64url((await crypto.subtle.exportKey("raw", vapid.publicKey)) as ArrayBuffer);
    const jwk = await crypto.subtle.exportKey("jwk", vapid.privateKey);
    const { ua, auth, sub } = await browserSubscription();
    const gone = { ...sub, endpoint: "https://web.push.apple.com/gone" };

    const deleted: unknown[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          all: async () => ({ results: [sub, gone] }),
          run: async () => (sql.startsWith("DELETE") && deleted.push(args[0]), {}),
        }),
      }),
    };
    const env = { DB: db, VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: jwk.d } as unknown as Env;

    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: url.endsWith("gone") ? 410 : 201 });
    });
    const sent = await notifyUser(env, 1, { title: "Kudos", body: "Alma gibt dir Kudos" }, "https://fitcrew.example.workers.dev");
    vi.unstubAllGlobals();

    expect(sent).toBe(1);
    expect(deleted).toEqual(["https://web.push.apple.com/gone"]);
    const h = calls[0].init.headers as Record<string, string>;
    expect(h["Content-Encoding"]).toBe("aes128gcm");
    const [, t, k] = h.Authorization.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(pub);
    const key = await importJWK({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, "ES256");
    const { payload } = await jwtVerify(t, key, { audience: "https://web.push.apple.com" });
    expect(payload.sub).toBe("https://fitcrew.example.workers.dev");
    expect(JSON.parse(await decrypt(calls[0].init.body as Uint8Array<ArrayBuffer>, ua, auth))).toEqual({ title: "Kudos", body: "Alma gibt dir Kudos" });
  });
});
