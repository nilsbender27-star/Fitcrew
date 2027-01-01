import { SignJWT, createLocalJWKSet, decodeJwt, exportJWK, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { isOffensive } from "../shared/wordfilter";
import type { Env } from "../worker/env";
import { appleClientSecret, appleEnabled, reviewEnabled, verifyAppleToken } from "../worker/login";

const env = { APPLE_SERVICES_ID: "de.nilsbender.fitcrew.web" } as Env;

describe("Mit Apple anmelden", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" }] });
  const token = (claims: object, aud = env.APPLE_SERVICES_ID!, iss = "https://appleid.apple.com", exp = "5m") =>
    new SignJWT({ nonce: "n", email: "Lea@Example.com", email_verified: "true", ...claims }).setProtectedHeader({ alg: "RS256", kid: "k" })
      .setSubject("001.abc").setAudience(aud).setIssuer(iss).setExpirationTime(exp).sign(privateKey);

  it("nimmt ein gültiges Token an und übernimmt nur bestätigte E-Mails", async () => {
    expect(await verifyAppleToken(env, await token({}), "n", keys)).toEqual({ sub: "001.abc", email: "lea@example.com" });
    expect((await verifyAppleToken(env, await token({ email_verified: false }), "n", keys)).email).toBeNull();
  });
  it("lehnt falsche App, falschen Aussteller, falsche nonce und abgelaufene Tokens ab", async () => {
    await expect(verifyAppleToken(env, await token({}, "fremd"), "n", keys)).rejects.toThrow();
    await expect(verifyAppleToken(env, await token({}, undefined, "https://evil.example"), "n", keys)).rejects.toThrow();
    await expect(verifyAppleToken(env, await token({}), "andere", keys)).rejects.toThrow();
    await expect(verifyAppleToken(env, await token({}, undefined, undefined, "-5m"), "n", keys)).rejects.toThrow();
  });
  it("unterschreibt das Client-Secret mit den richtigen Angaben", async () => {
    const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
    const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
    const full = { ...env, APPLE_TEAM_ID: "TEAM", APPLE_SIGNIN_KEY_ID: "KID", APPLE_SIGNIN_KEY: `-----BEGIN PRIVATE KEY-----\\n${btoa(String.fromCharCode(...der))}\\n-----END PRIVATE KEY-----` } as Env;
    expect(appleEnabled(full)).toBe(true);
    expect(decodeJwt(await appleClientSecret(full))).toMatchObject({ iss: "TEAM", sub: env.APPLE_SERVICES_ID, aud: "https://appleid.apple.com" });
  });
  it("ist ohne Secrets aus, kurze Prüfer-Passwörter zählen nicht", () => {
    expect(appleEnabled(env)).toBe(false);
    expect(reviewEnabled({ REVIEW_PASSWORD: "kurz" } as Env)).toBe(false);
  });
});

describe("Wortfilter", () => {
  it("fängt klare Beleidigungen, auch verkleidet", () => {
    for (const t of ["Du Hurensohn", "w1chser!", "A r s c h l o c h", "Heil Hitler", "fotze", "haarschlochARSCHLOCH"]) expect(isOffensive(t), t).toBe(true);
  });
  it("lässt normale Texte durch", () => {
    for (const t of ["Scheiße, war das hart", "5 km in 25:30", "10k Lauf um 7", "Uhrenvergleich", "Chur nach Davos", "Spaß gehabt!", "Spaghetti danach?", "Kudos, stark!", "Negerkuss gibt es nicht mehr"]) expect(isOffensive(t), t).toBe(false);
  });
});
