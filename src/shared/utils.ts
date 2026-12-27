export const AUTHOR_NAME_MAX = 64;
export const DEFAULT_AUTHOR_NAME = "익명";

/** Display name stored on posts/comments. Trim, cap length, empty → 익명. */
export function normalizeAuthorName(raw: string | null | undefined): string {
  const name = (raw ?? "").trim().slice(0, AUTHOR_NAME_MAX);
  return name || DEFAULT_AUTHOR_NAME;
}

/** Relative post/comment time for the attribution row. Invalid ISO → "". */
export function formatPostTime(iso: string, nowMs?: number): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const delta = (nowMs ?? Date.now()) - then;
  if (delta < 60_000) return "방금";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}분 전`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}시간 전`;
  return new Date(then).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
}

export function uid(prefix = ""): string {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return prefix ? `${prefix}_${id}` : id;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * URL slug for boards. ASCII-only so share links pass Classroom / strict validators.
 * (Hangul titles still work as board *title*; slug becomes board-xxxxxxxx when no latin chars.)
 */
export function slugify(input: string): string {
  const base = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]+/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return base || `board-${uid().slice(0, 8)}`;
}

/** If `slugify(title)` is already used, append a short alphanumeric suffix. */
export function uniqueBoardSlug(
  title: string,
  taken: ReadonlySet<string>,
  collisionSuffix: string,
): string {
  const base = slugify(title);
  if (!taken.has(base)) return base;
  const extra = collisionSuffix.replace(/[^a-z0-9]+/gi, "").slice(-8) || "dup";
  return `${base}-${extra}`;
}

/** Percent-encode slug for path segments (Classroom rejects raw Hangul in URLs). */
export function encodeBoardSlug(slug: string): string {
  return encodeURIComponent(slug);
}

export function boardSharePath(
  slug: string,
  mode: "view" | "edit" | "submit",
  kind: "b" | "embed" = "b",
  sectionId?: string | null,
): string {
  const q = new URLSearchParams({ share: mode });
  if (sectionId) q.set("section", sectionId);
  return `/${kind}/${encodeBoardSlug(slug)}?${q.toString()}`;
}

/** Absolute permalink to one post. Share query is not included. */
export function postPermalink(origin: string, slug: string, postId: string): string {
  return `${origin}/b/${encodeBoardSlug(slug)}#${postId}`;
}

/** Post id from `location.hash` (`#id`). Empty → null. */
export function postIdFromHash(hash: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch (err) {
    if (err instanceof URIError) return raw;
    throw err;
  }
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Decode base64url with the padding omitted by URL-safe encoders. */
export function decodeBase64Url(raw: string): Uint8Array {
  const base64 = raw.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function hashPassword(password: string, salt?: string): Promise<string> {
  const saltBytes = salt
    ? Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))
    : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  const hash = btoa(String.fromCharCode(...new Uint8Array(bits)));
  const saltB64 = btoa(String.fromCharCode(...saltBytes));
  return `pbkdf2$${saltB64}$${hash}`;
}

export function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, salt, hash] = stored.split("$");
  if (algo !== "pbkdf2" || !salt || !hash) return Promise.resolve(false);
  return hashPassword(password, salt).then((next) => timingSafeEqual(next, stored));
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

type SpotlightCandidate = {
  id: string;
  status: string;
  position?: { hidden?: boolean } | null;
};

/** Published, not owner-hidden. Skip `currentId` when another candidate exists. */
export function spotlightDrawIds(
  posts: readonly SpotlightCandidate[],
  currentId?: string | null,
): string[] {
  const pool = posts.filter((p) => p.status === "published" && p.position?.hidden !== true);
  const others = currentId ? pool.filter((p) => p.id !== currentId) : pool;
  return (others.length ? others : pool).map((p) => p.id);
}

export function pickRandomSpotlightId(
  posts: readonly SpotlightCandidate[],
  currentId?: string | null,
  random: () => number = Math.random,
): string | null {
  const bag = spotlightDrawIds(posts, currentId);
  if (!bag.length) return null;
  const i = Math.min(bag.length - 1, Math.max(0, Math.floor(random() * bag.length)));
  return bag[i] ?? null;
}

export async function verifySignedPayload(
  payload: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  const expected = await signPayload(payload, secret);
  return timingSafeEqual(expected, signature);
}
