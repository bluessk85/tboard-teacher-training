import type { Attachment } from "@shared/types";
import { isLinkAttachment } from "@shared/attachments";
import { isOfficeFile, officeEmbedUrl } from "@shared/mediaTypes";
import { inlineMediaKind } from "@shared/inlineMedia";
export { isLinkAttachment, isOfficeFile, officeEmbedUrl };
function isStoredMedia(a: Attachment): boolean {
  if (!a.url || a.url.startsWith("/api/media/")) return true;
  if (typeof location === "undefined") return false;
  try {
    const url = new URL(a.url, location.href);
    return url.origin === location.origin && url.pathname.startsWith("/api/media/");
  } catch {
    return false;
  }
}

export function isImage(a: Attachment): boolean {
  if (isStoredMedia(a)) return inlineMediaKind(a.type || "") === "image";
  if ((a.type || "").toLowerCase().split(";")[0] === "image/svg+xml" || /\.svg$/i.test(a.name)) return false;
  const type = (a.type || "").toLowerCase().split(";")[0];
  if (type.startsWith("image/")) {
    return ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp"].includes(type);
  }
  return /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(a.name);
}

export function isVideo(a: Attachment): boolean {
  if (isStoredMedia(a)) return inlineMediaKind(a.type || "") === "video";
  return (a.type || "").startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(a.name);
}

export function isAudio(a: Attachment): boolean {
  if (isStoredMedia(a)) return inlineMediaKind(a.type || "") === "audio";
  return (a.type || "").startsWith("audio/") || /\.(mp3|wav|m4a|ogg)$/i.test(a.name);
}

export function isPdf(a: Attachment): boolean {
  if (isStoredMedia(a)) return inlineMediaKind(a.type || "") === "pdf";
  return a.type === "application/pdf" || a.name.toLowerCase().endsWith(".pdf");
}

export function isOffice(a: Attachment): boolean {
  return isOfficeFile(a.type, a.name);
}

export function isTextFile(a: Attachment): boolean {
  const t = (a.type || "").toLowerCase();
  if (t.startsWith("text/plain") || t === "text/csv" || t === "text/markdown") return true;
  return /\.(txt|csv|md)$/i.test(a.name);
}

export function absoluteMediaUrl(a: Attachment, download = false): string {
  const src = mediaSrc(a, download);
  if (/^https?:\/\//i.test(src)) return src;
  if (typeof location === "undefined") return src;
  return new URL(src, location.origin).href;
}

export function officePreviewSrc(a: Attachment): string | null {
  const abs = absoluteMediaUrl(a);
  return officeEmbedUrl(abs);
}

export function mediaKind(a: Attachment): "image" | "video" | "audio" | "pdf" | "file" | "link" {
  if (isLinkAttachment(a)) return "link";
  if (isImage(a)) return "image";
  if (isVideo(a)) return "video";
  if (isAudio(a)) return "audio";
  if (isPdf(a)) return "pdf";
  return "file";
}

export function formatBytes(size: number): string {
  if (!size || size < 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileIcon(a: Attachment): string {
  const kind = mediaKind(a);
  if (kind === "image") return "🖼️";
  if (kind === "video") return "🎬";
  if (kind === "audio") return "🎵";
  if (kind === "pdf") return "📄";
  return "📎";
}

export function mediaSrc(a: Attachment, download = false): string {
  const base = a.url || `/api/media/${encodeURIComponent(a.key)}`;
  if (!download || base.startsWith("http")) return base;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}download=1`;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function asYoutubeId(value: string | undefined): string | null {
  if (!value || !YOUTUBE_ID_RE.test(value)) return null;
  return value;
}

/** Parse youtu.be, watch?v=, /shorts/, /embed/ URLs into an 11-char video id. */
export function youtubeIdFromUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") return asYoutubeId(segments[0]);
  if (host !== "youtube.com" && host !== "m.youtube.com") return null;

  const fromQuery = asYoutubeId(parsed.searchParams.get("v") ?? undefined);
  if (fromQuery) return fromQuery;

  const kind = segments[0];
  if (kind === "shorts" || kind === "embed") return asYoutubeId(segments[1]);
  return null;
}
