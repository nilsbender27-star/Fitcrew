import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeKey } from "../worker/garmin";
import type { Env } from "../worker/env";

const env = { GARMIN_API_BASE: "https://garmin.test" } as Env;
const jwt = (exp: number) => `x.${btoa(JSON.stringify({ exp }))}.y`;

afterEach(() => vi.unstubAllGlobals());

describe("exchangeKey", () => {
  it("liest das Token als reinen Text, wie Garmin es schickt", async () => {
    const fetchMock = vi.fn(async () => new Response(jwt(2000000000) + "\n", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await exchangeKey(env, "  mein-schluessel \n");
    expect(r).toEqual({ token: jwt(2000000000), exp: 2000000000 });
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.headers).toEqual({ Authorization: "ApiKey mein-schluessel", Accept: "*/*" });
  });

  it("versteht weiterhin JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ access_token: "abc", expires_in: 100 })));
    const r = await exchangeKey(env, "k");
    expect(r.token).toBe("abc");
  });

  it("meldet einen abgelehnten Schlüssel verständlich", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 401 })));
    await expect(exchangeKey(env, "k")).rejects.toThrow("Garmin-Schlüssel ungültig oder abgelaufen");
  });
});
