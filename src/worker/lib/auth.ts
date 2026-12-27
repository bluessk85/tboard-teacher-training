import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Context, Next } from "hono";
import {
  signPayload,
  timingSafeEqual,
  verifyPassword,
  verifySignedPayload,
} from "@shared/utils";
import type { AppEnv } from "../types";
import { cookieSecure } from "./cookies";

const SESSION_COOKIE = "tboard_owner";
const GUEST_COOKIE_PREFIX = "tboard_guest_";
const SESSION_TTL_SEC = 60 * 60 * 24 * 14;

export function getSessionSecret(env: Env): string {
  if (!env.SESSION_SECRET?.trim()) throw new Error("SESSION_SECRET is required");
  return env.SESSION_SECRET;
}

export function cookieFromRequest(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const raw = part.slice(idx + 1).trim();
      if (!raw) return null;
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export async function mintOwnerSessionToken(env: Env): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const payload = `owner:${exp}`;
  const sig = await signPayload(payload, getSessionSecret(env));
  const token = `${payload}.${sig}`;
  await env.SESSIONS.put(`session:${token}`, "owner", { expirationTtl: SESSION_TTL_SEC });
  return token;
}

export function ownerSessionSetCookieHeader(token: string, requestUrl: string): string {
  const secure = new URL(requestUrl).protocol === "https:";
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export async function createOwnerSession(c: Context<AppEnv>): Promise<void> {
  const token = await mintOwnerSessionToken(c.env);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });
}

export async function clearOwnerSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await c.env.SESSIONS.delete(`session:${token}`);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

export async function isOwnerRequest(request: Request, env: Env): Promise<boolean> {
  const token = cookieFromRequest(request, SESSION_COOKIE);
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const ok = await verifySignedPayload(payload, sig, getSessionSecret(env));
  if (!ok) return false;
  const [, expStr] = payload.split(":");
  const exp = Number(expStr);
  if (!exp || exp < Math.floor(Date.now() / 1000)) return false;
  const stored = await env.SESSIONS.get(`session:${token}`);
  return stored === "owner";
}

export async function isOwner(c: Context<AppEnv>): Promise<boolean> {
  return isOwnerRequest(c.req.raw, c.env);
}

export async function requireOwner(c: Context<AppEnv>, next: Next) {
  if (!(await isOwner(c))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  return next();
}

export async function verifyOwnerPassword(env: Env, password: string): Promise<boolean> {
  const hash = env.OWNER_PASSWORD_HASH;
  if (!hash) {
    // Local/dev password must be explicitly configured.
    return Boolean(env.OWNER_PASSWORD) && password === env.OWNER_PASSWORD;
  }
  if (hash.startsWith("pbkdf2$")) {
    return verifyPassword(password, hash);
  }
  // Plain comparison for simple local secrets (not recommended for production)
  return password === hash;
}

export function guestCookieName(boardId: string): string {
  return `${GUEST_COOKIE_PREFIX}${boardId}`;
}

const GUEST_UNLOCK_VERSION = "guest-unlock-v1";

async function guestPasswordTag(env: Env, passwordHash: string): Promise<string> {
  const tag = await signPayload(
    `guest-password-v1:${passwordHash}`,
    getSessionSecret(env),
  );
  return tag.slice(0, 32);
}

/**
 * Signed, expiring grant bound to this board and its current password hash.
 * A password change invalidates every previously issued guest grant.
 */
export async function markGuestUnlocked(
  c: Context<AppEnv>,
  boardId: string,
  passwordHash: string,
): Promise<void> {
  if (!passwordHash) throw new Error("Cannot unlock a password board without a password");
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const tag = await guestPasswordTag(c.env, passwordHash);
  const payload = `${GUEST_UNLOCK_VERSION}:${boardId}:${exp}:${tag}`;
  const sig = await signPayload(payload, getSessionSecret(c.env));
  setCookie(c, guestCookieName(boardId), `${payload}.${sig}`, {
    httpOnly: true,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });
}

export async function isGuestUnlocked(
  c: Context<AppEnv>,
  boardId: string,
  passwordHash: string | null | undefined,
): Promise<boolean> {
  if (!passwordHash) return false;
  const token = getCookie(c, guestCookieName(boardId));
  if (!token) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const parts = payload.split(":");
  if (
    parts.length !== 4 ||
    parts[0] !== GUEST_UNLOCK_VERSION ||
    parts[1] !== boardId
  ) {
    return false;
  }
  const exp = Number(parts[2]);
  if (!Number.isSafeInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  if (!(await verifySignedPayload(payload, sig, getSessionSecret(c.env)))) return false;
  const expectedTag = await guestPasswordTag(c.env, passwordHash);
  return timingSafeEqual(parts[3], expectedTag);
}

const AUTHOR_KEY_MAX_AGE = 60 * 60 * 24 * 400; // ~13 months; refresh on each hit

export function getAuthorKey(c: Context<AppEnv>): string {
  const existing = getCookie(c, "tboard_author_key");
  // MCP tools store the literal author key "mcp". Never adopt that cookie.
  const key = existing && existing !== "mcp" ? existing : crypto.randomUUID();
  // Re-set every request so active users don't silently expire mid-board use,
  // and new visitors still get a stable id for this browser.
  setCookie(c, "tboard_author_key", key, {
    httpOnly: false,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: AUTHOR_KEY_MAX_AGE,
  });
  return key;
}
