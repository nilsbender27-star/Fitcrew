import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { createUser, sessionUser, SESSION_COOKIE, SESSION_DAYS } from "./auth";
import { decrypt, encrypt } from "./crypto";
import { seedReviewData } from "./reviewData";
import type { AppEnv, Env, User } from "./env";
import { sha256Hex, newHookToken as randomToken } from "./healthHook";
import { b64url } from "./push";

// Login ohne Cloudflare Access: „Mit Apple anmelden“ für alle und ein Testzugang für Apples Prüfer.
// Solange Access vor der App liegt, kommt hier niemand Fremdes an. Ohne Secrets sind beide Wege aus.

const APPLE = "https://appleid.apple.com";
const STATE_COOKIE = "__Host-fitcrew-apple";
const now = () => Math.floor(Date.now() / 1000);
type C = Context<AppEnv>;

export const appleEnabled = (env: Env) => !!(env.APPLE_SERVICES_ID && env.APPLE_SIGNIN_KEY && env.APPLE_SIGNIN_KEY_ID && env.APPLE_TEAM_ID);
export const reviewEnabled = (env: Env) => (env.REVIEW_PASSWORD ?? "").length >= 16;
export const REVIEW_EMAIL = "apple-review@fitcrew.invalid";

async function startSession(c: C, userId: number) {
  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").bind(now()),
    c.env.DB.prepare("INSERT INTO auth_sessions (hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256Hex(token), userId, now() + SESSION_DAYS * 86400),
  ]);
  setCookie(c, SESSION_COOKIE, token, { path: "/", secure: true, httpOnly: true, sameSite: "Lax", maxAge: SESSION_DAYS * 86400 });
}

/** Mit dem Apple-Schlüssel unterschriebenes Client-Secret für Apples Token-Server. */
export async function appleClientSecret(env: Env): Promise<string> {
  const der = Uint8Array.from(atob(env.APPLE_SIGNIN_KEY!.replace(/-----[^-]+-----/g, "").replace(/\\n|\s/g, "")), (x) => x.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const enc = new TextEncoder();
  const part = (o: unknown) => b64url(enc.encode(JSON.stringify(o)));
  const data = `${part({ alg: "ES256", kid: env.APPLE_SIGNIN_KEY_ID })}.${part({ iss: env.APPLE_TEAM_ID, iat: now(), exp: now() + 300, aud: APPLE, sub: env.APPLE_SERVICES_ID })}`;
  return `${data}.${b64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(data)))}`;
}

async function applePost(env: Env, path: string, params: Record<string, string>): Promise<Response> {
  return fetch(APPLE + path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.APPLE_SERVICES_ID!, client_secret: await appleClientSecret(env), ...params }).toString(),
  });
}

/** Zugriff bei Apple widerrufen, Pflicht beim Löschen des Kontos. Scheitert das, wird trotzdem gelöscht. */
export async function revokeApple(env: Env, u: User): Promise<void> {
  if (!u.apple_refresh_enc || !appleEnabled(env)) return;
  try {
    const res = await applePost(env, "/auth/revoke", { token: await decrypt(env.ENCRYPTION_KEY, u.apple_refresh_enc), token_type_hint: "refresh_token" });
    if (!res.ok) console.warn("Apple revoke", res.status);
  } catch (e) {
    console.warn("Apple revoke", e);
  }
}

export type AppleClaims = { sub: string; email: string | null };
let jwks: JWTVerifyGetKey | null = null;

export async function verifyAppleToken(env: Env, idToken: string, nonce: string, keys?: JWTVerifyGetKey): Promise<AppleClaims> {
  const { payload } = await jwtVerify(idToken, keys ?? (jwks ??= createRemoteJWKSet(new URL(APPLE + "/auth/keys"))), {
    issuer: APPLE, audience: env.APPLE_SERVICES_ID, algorithms: ["RS256"], requiredClaims: ["sub", "exp"],
  });
  if (payload.nonce !== nonce) throw new Error("nonce passt nicht");
  const verified = payload.email_verified === true || payload.email_verified === "true";
  return { sub: payload.sub!, email: verified && typeof payload.email === "string" ? payload.email.toLowerCase() : null };
}

type Outcome = { user: User } | { error: "verknuepft" | "einwilligung" };

/** Findet oder erstellt das Konto zu einer geprüften Apple-Anmeldung. */
export async function accountForApple(db: D1Database, claims: AppleClaims, opts: { linkUserId: number | null; consent: boolean; name: string }): Promise<Outcome> {
  const byId = (id: number) => db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<User>();
  const known = await db.prepare("SELECT * FROM users WHERE apple_sub = ?").bind(claims.sub).first<User>();
  if (opts.linkUserId != null) {
    if (known && known.id !== opts.linkUserId) return { error: "verknuepft" };
    await db.prepare("UPDATE users SET apple_sub = ? WHERE id = ?").bind(claims.sub, opts.linkUserId).run();
    return { user: (await byId(opts.linkUserId))! };
  }
  if (known) return { user: known };
  // Gleiche, von Apple bestätigte E-Mail wie bisher über Cloudflare Access: dasselbe Konto
  const same = claims.email ? await db.prepare("SELECT * FROM users WHERE email = ?").bind(claims.email).first<User>() : null;
  if (same?.apple_sub) return { error: "verknuepft" };
  if (!same && !opts.consent) return { error: "einwilligung" };
  const user = same ?? (await createUser(db, claims.email ?? `apple-${(await sha256Hex(claims.sub)).slice(0, 24)}@fitcrew.invalid`, opts.name || "Neu"));
  await db.prepare("UPDATE users SET apple_sub = ?, consent_at = COALESCE(consent_at, CASE WHEN ? THEN datetime('now') END) WHERE id = ?").bind(claims.sub, opts.consent ? 1 : 0, user.id).run();
  return { user: (await byId(user.id))! };
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Öffentliche Login-Routen. Muss vor requireUser registriert werden. */
export function registerLogin(app: Hono<AppEnv>) {
  app.get("/auth/config", (c) => c.json({ apple: appleEnabled(c.env), review: reviewEnabled(c.env) }));

  app.get("/auth/apple/start", async (c) => {
    if (!appleEnabled(c.env)) return c.redirect("/?login=aus");
    let link: number | null = null;
    if (c.req.query("link")) {
      // Verknüpfen nur, wenn der Aufruf aus der App selbst kommt, nicht über einen fremden Link
      const site = c.req.header("Sec-Fetch-Site");
      const me = site === undefined || site === "same-origin" ? await sessionUser(c) : null;
      if (!me) return c.redirect("/?login=fehler#profile");
      link = me.user.id;
    }
    const state = randomToken(), nonce = randomToken();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM auth_pending WHERE expires_at < ?").bind(now()),
      c.env.DB.prepare("INSERT INTO auth_pending (hash, nonce, link_user_id, consent, expires_at) VALUES (?, ?, ?, ?, ?)")
        .bind(await sha256Hex(state), nonce, link, c.req.query("consent") === "1" ? 1 : 0, now() + 600),
    ]);
    // Apple schickt die Antwort als POST von seiner Seite, deshalb SameSite=None
    setCookie(c, STATE_COOKIE, state, { path: "/", secure: true, httpOnly: true, sameSite: "None", maxAge: 600 });
    const q = new URLSearchParams({
      client_id: c.env.APPLE_SERVICES_ID!, redirect_uri: `${c.env.APP_ORIGIN}/api/auth/apple/callback`, response_type: "code id_token",
      scope: "name email", response_mode: "form_post", state, nonce,
    });
    return c.redirect(`${APPLE}/auth/authorize?${q.toString().replace(/\+/g, "%20")}`);
  });

  app.post("/auth/apple/callback", async (c) => {
    const f = await c.req.parseBody();
    const text = (k: string) => (typeof f[k] === "string" ? (f[k] as string) : "");
    const state = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/", secure: true });
    if (!appleEnabled(c.env)) return c.redirect("/?login=aus", 303);
    if (!state || state !== text("state")) return c.redirect("/?login=fehler", 303);
    const pending = await c.env.DB.prepare("DELETE FROM auth_pending WHERE hash = ? RETURNING nonce, link_user_id, consent, expires_at")
      .bind(await sha256Hex(state)).first<{ nonce: string; link_user_id: number | null; consent: number; expires_at: number }>();
    if (!pending || pending.expires_at < now()) return c.redirect("/?login=fehler", 303);
    const hash = pending.link_user_id != null ? "#profile" : "";
    if (text("error")) return c.redirect("/?login=abgebrochen" + hash, 303);
    try {
      const claims = await verifyAppleToken(c.env, text("id_token"), pending.nonce);
      const res = await applePost(c.env, "/auth/token", { grant_type: "authorization_code", code: text("code"), redirect_uri: `${c.env.APP_ORIGIN}/api/auth/apple/callback` });
      if (!res.ok) throw new Error(`Apple token ${res.status}`);
      const refresh = ((await res.json()) as { refresh_token?: string }).refresh_token;
      let name = "";
      try {
        const n = JSON.parse(text("user") || "{}").name ?? {};
        name = [n.firstName, n.lastName].filter((x) => typeof x === "string").join(" ").trim().slice(0, 40);
      } catch {}
      const out = await accountForApple(c.env.DB, claims, { linkUserId: pending.link_user_id, consent: !!pending.consent, name });
      if ("error" in out) return c.redirect(`/?login=${out.error}${hash}`, 303);
      if (refresh) await c.env.DB.prepare("UPDATE users SET apple_refresh_enc = ? WHERE id = ?").bind(await encrypt(c.env.ENCRYPTION_KEY, refresh), out.user.id).run();
      await startSession(c, out.user.id);
      return c.redirect(`/?login=ok${hash}`, 303);
    } catch (e) {
      console.error("Apple-Anmeldung", e);
      return c.redirect("/?login=fehler" + hash, 303);
    }
  });

  app.post("/auth/review", async (c) => {
    if (!reviewEnabled(c.env)) return c.json({ error: "Testzugang ist aus" }, 404);
    const db = c.env.DB;
    await db.prepare("DELETE FROM auth_failures WHERE at < ?").bind(now() - 3600).run();
    const n = await db.prepare("SELECT COUNT(*) AS n FROM auth_failures").first<{ n: number }>();
    if ((n?.n ?? 0) >= 20) return c.json({ error: "Zu viele Versuche, bitte später noch einmal" }, 429);
    const b = (await c.req.json().catch(() => ({}))) as { password?: unknown };
    if (typeof b.password !== "string" || !(await sameSecret(b.password.trim(), c.env.REVIEW_PASSWORD!))) {
      await db.prepare("INSERT INTO auth_failures (at) VALUES (?)").bind(now()).run();
      return c.json({ error: "Passwort stimmt nicht" }, 403);
    }
    let u = await db.prepare("SELECT * FROM users WHERE email = ?").bind(REVIEW_EMAIL).first<User>();
    if (!u) {
      u = await createUser(db, REVIEW_EMAIL, "App Review");
      await seedReviewData(db, u.id);
    }
    await startSession(c, u.id);
    return c.json({ ok: true });
  });

  app.post("/auth/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await c.env.DB.prepare("DELETE FROM auth_sessions WHERE hash = ?").bind(await sha256Hex(token)).run();
    deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
    return c.json({ ok: true });
  });
}
