import { importSPKI, jwtVerify } from "jose";
import { describe, expect, it, vi } from "vitest";
import { apnsJwt, isApnsToken, notifyApns } from "../worker/apns";
import type { Env } from "../worker/env";

const pem = (label: string, der: ArrayBuffer) => `-----BEGIN ${label}-----\n${btoa(String.fromCharCode(...new Uint8Array(der))).replace(/(.{64})/g, "$1\n")}\n-----END ${label}-----`;

async function setup(tokens: string[]) {
  const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const deleted: string[] = [];
  const DB = {
    prepare: (sql: string) => ({
      bind: (arg: string) => ({
        all: async () => ({ results: tokens.map((token) => ({ token })) }),
        run: async () => void (sql.startsWith("DELETE") && deleted.push(arg)),
      }),
    }),
  };
  const env = { DB, APNS_KEY: pem("PRIVATE KEY", (await crypto.subtle.exportKey("pkcs8", keys.privateKey)) as ArrayBuffer), APNS_KEY_ID: crypto.randomUUID().slice(0, 10), APPLE_TEAM_ID: "TEAM123456" } as unknown as Env;
  return { env, deleted, pub: pem("PUBLIC KEY", (await crypto.subtle.exportKey("spki", keys.publicKey)) as ArrayBuffer) };
}

describe("Apple-Push", () => {
  it("unterschreibt das Token so, dass Apple es prüfen kann, und verwendet es wieder", async () => {
    const { env, pub } = await setup([]);
    const jwt = await apnsJwt(env);
    const { payload, protectedHeader } = await jwtVerify(jwt, await importSPKI(pub, "ES256"));
    expect(payload.iss).toBe("TEAM123456");
    expect(protectedHeader.kid).toBe(env.APNS_KEY_ID);
    expect(await apnsJwt(env)).toBe(jwt);
  });

  it("schickt an alle Geräte und löscht abgemeldete", async () => {
    const good = "a".repeat(64), gone = "b".repeat(64);
    const { env, deleted } = await setup([good, gone]);
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (calls.push([url, init]), url.endsWith(gone) ? Response.json({ reason: "Unregistered" }, { status: 410 }) : new Response(null)));
    expect(await notifyApns(env, 1, { title: "T", body: "B", url: "/#feed", tag: "act-1" })).toBe(1);
    vi.unstubAllGlobals();
    expect(deleted).toEqual([gone]);
    expect(calls[0][0]).toBe(`https://api.push.apple.com/3/device/${good}`);
    expect((calls[0][1].headers as Record<string, string>)["apns-topic"]).toBe("de.nilsbender.fitcrew");
    expect(JSON.parse(calls[0][1].body as string)).toEqual({ aps: { alert: { title: "T", body: "B" }, sound: "default" }, url: "/#feed" });
  });

  it("ist ohne Schlüssel aus und prüft Gerätetokens", async () => {
    expect(await notifyApns({} as Env, 1, { title: "", body: "" })).toBe(0);
    expect(isApnsToken("a".repeat(64))).toBe(true);
    expect(isApnsToken("../" + "a".repeat(64))).toBe(false);
  });
});
