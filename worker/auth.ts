import { createMiddleware } from "hono/factory";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AppEnv, Env, User } from "./env";

// Login läuft über Cloudflare Access (kostenlos bis 50 Personen). Access legt sich vor die
// ganze App und schickt jedem Request ein signiertes JWT mit. Wir prüfen Signatur und Audience.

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
  const name = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Neu";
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

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  let email: string | null;
  try {
    email = await emailFromRequest(c.req.raw, c.env);
  } catch {
    return c.json({ error: "Login ungültig" }, 401);
  }
  if (!email) return c.json({ error: "Nicht angemeldet" }, 401);
  c.set("user", await findOrCreate(c.env.DB, email));
  await next();
});
