import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AppEnv, Env, User } from "./env";
import { sha256Hex } from "./healthHook";

// Login läuft über Cloudflare Access (kostenlos bis 50 Personen). Access legt sich vor die
// ganze App und schickt jedem Request ein signiertes JWT mit. Wir prüfen Signatur und Audience.
// Ohne Access-Token gilt das eigene Sitzungs-Cookie aus worker/login.ts („Mit Apple anmelden“).

export const SESSION_COOKIE = "__Host-fitcrew";
export const SESSION_DAYS = 180;

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
let jwksDomain = "";

async function emailFromRequest(req: Request, env: Env): Promise<string | null> {
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (token && env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    if (!jwks || jwksDomain !== env.ACCESS_TEAM_DOMAIN) {
      jwks = createRemoteJWKSet(new URL(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`));
      jwksDomain = env.ACCESS_TEAM_DOMAIN;
    }
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
      audience: env.ACCESS_AUD,
    });
    return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  }
  // Nur lokal: in .dev.vars gesetzt, nie in Produktion.
  if (env.DEV_USER_EMAIL && !env.ACCESS_AUD) {
    return req.headers.get("X-Dev-User")?.toLowerCase() || env.DEV_USER_EMAIL.toLowerCase();
  }
  return null;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function makeInviteCode(name: string): string {
  const prefix = (name.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase() || "FIT").slice(0, 4);
  const rnd = crypto.getRandomValues(new Uint8Array(4));
  return prefix + "-" + Array.from(rnd, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

async function findOrCreate(db: D1Database, email: string): Promise<User> {
  const existing = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<User>();
  if (existing) return existing;
  const raw = email.split("@")[0].replace(/[._-]+/g, " ").trim();
  return createUser(db, email, raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Neu");
}

/** Legt ein Konto an. Gibt es die E-Mail durch einen parallelen Aufruf schon, kommt dieses Konto zurück. */
export async function createUser(db: D1Database, email: string, name: string): Promise<User> {
  for (let i = 0; i < 5; i++) {
    try {
      return (await db
        .prepare("INSERT INTO users (email, name, invite_code) VALUES (?, ?, ?) RETURNING *")
        .bind(email, name, makeInviteCode(name))
        .first<User>()) as User;
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e;
      const again = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<User>();
      if (again) return again;
    }
  }
  throw new Error("Konnte keinen Einladungscode erzeugen");
}

/** Wer fragt an? Erst Cloudflare Access, sonst das eigene Sitzungs-Cookie. Wirft bei ungültigem Access-Token. */
export async function sessionUser(c: Context<AppEnv>): Promise<{ user: User; via: "access" | "session" } | null> {
  const token = getCookie(c, SESSION_COOKIE);
  const bySession = async () => {
    if (!token) return null;
    const user = await c.env.DB.prepare("SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?")
      .bind(await sha256Hex(token), Math.floor(Date.now() / 1000)).first<User>();
    return user && { user, via: "session" as const };
  };
  const email = await emailFromRequest(c.req.raw, c.env);
  return email ? { user: await findOrCreate(c.env.DB, email), via: "access" } : bySession();
}

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  let found: Awaited<ReturnType<typeof sessionUser>>;
  try {
    found = await sessionUser(c);
  } catch (e) {
    console.warn("Login", e);
    return c.json({ error: "Login ungültig" }, 401);
  }
  if (!found) return c.json({ error: "Nicht angemeldet" }, 401);
  c.set("user", found.user);
  c.set("via", found.via);
  await next();
});
