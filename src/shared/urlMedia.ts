import type { Attachment } from "./types";

const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|#|$)/i;
const URL_RE = /https?:\/\/[^\s<>"']+/gi;

function tidyText(value: string): string {
  return value.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function safeDecode(raw: string): string {
  try {
    return decodeURI(raw);
  } catch {
    return raw;
  }
}

function trimUrlMatch(raw: string): string {
  return raw.replace(/[),.;:!?]+$/g, "");
}

/** First-to-last unique http(s) URLs in text. */
export function extractHttpUrls(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(URL_RE.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const url = trimUrlMatch(match[0]);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

/** open.spotify.com/{track|album|playlist|episode|show}/{id} → embed URL. */
export function spotifyEmbedUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  if (host !== "open.spotify.com") return null;
  const [kind, id] = parsed.pathname.split("/").filter(Boolean);
  if (!kind || !id || !/^[A-Za-z0-9]+$/.test(id)) return null;
  if (kind !== "track" && kind !== "album" && kind !== "playlist" && kind !== "episode" && kind !== "show") {
    return null;
  }
  return `https://open.spotify.com/embed/${kind}/${id}`;
}

export function isDirectImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return IMAGE_PATH.test(u.pathname);
  } catch {
    return false;
  }
}

export function urlHostname(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

export function urlFileName(raw: string): string {
  try {
    const path = decodeURIComponent(new URL(raw).pathname);
    const name = path.split("/").filter(Boolean).pop() || "";
    return name.slice(0, 80);
  } catch {
    return "";
  }
}

export function isFailedPreviewDescription(description: string | undefined): boolean {
  const d = (description || "").trim();
  return /^fetch failed\b/i.test(d) || /unsupported client/i.test(d);
}

export function isUsablePreviewTitle(title: string, href: string): boolean {
  const t = title.trim();
  if (!t || t === href || isFailedPreviewDescription(t)) return false;
  const host = urlHostname(href);
  if (t === host) return false;
  if (isDirectImageUrl(href) && t === urlFileName(href)) return false;
  return true;
}

export function linkCardTitle(
  href: string,
  preview?: { readonly title?: string; readonly description?: string } | null,
): string {
  const raw = (preview?.title || "").trim();
  if (isUsablePreviewTitle(raw, href)) return raw;
  if (isDirectImageUrl(href)) return "이미지";
  return urlHostname(href) || "링크";
}

export function attachmentUrls(attachments: readonly Attachment[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const a of attachments || []) {
    for (const raw of [a.url, a.preview?.url]) {
      const t = (raw || "").trim();
      if (!t) continue;
      out.add(t);
      out.add(safeDecode(t));
    }
  }
  return out;
}

export type BodyPart =
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "url"; readonly value: string };

export function splitBodyUrls(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  const re = new RegExp(URL_RE.source, "gi");
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const trimmed = trimUrlMatch(m[0]);
    const trailLen = m[0].length - trimmed.length;
    if (m.index > last) parts.push({ type: "text", value: body.slice(last, m.index) });
    parts.push({ type: "url", value: trimmed });
    last = m.index + m[0].length - trailLen;
  }
  if (last < body.length) parts.push({ type: "text", value: body.slice(last) });
  return parts;
}

/** Drop body URLs that are already an attachment so they are not shown twice. */
export function stripAttachedUrls(
  body: string,
  attachments: readonly Attachment[] | undefined,
): string {
  const attached = attachmentUrls(attachments);
  if (!attached.size) return tidyText(body);
  const out: string[] = [];
  for (const part of splitBodyUrls(body)) {
    if (part.type === "text") {
      out.push(part.value);
      continue;
    }
    if (attached.has(part.value) || attached.has(safeDecode(part.value))) continue;
    out.push(part.value);
  }
  return tidyText(out.join(""));
}

export type ClassifiedBody = {
  readonly text: string;
  readonly imageUrls: readonly string[];
  readonly linkUrls: readonly string[];
};

export function classifyBody(
  body: string,
  attachments?: readonly Attachment[],
): ClassifiedBody {
  const imageUrls: string[] = [];
  const linkUrls: string[] = [];
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const part of splitBodyUrls(stripAttachedUrls(body, attachments))) {
    if (part.type === "text") {
      texts.push(part.value);
      continue;
    }
    if (seen.has(part.value)) continue;
    seen.add(part.value);
    if (isDirectImageUrl(part.value)) imageUrls.push(part.value);
    else linkUrls.push(part.value);
  }
  return { text: tidyText(texts.join("")), imageUrls, linkUrls };
}
