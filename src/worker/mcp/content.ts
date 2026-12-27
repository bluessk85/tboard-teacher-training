import {
  readResponseBytesCapped,
  ResponseTooLargeError,
} from "../lib/httpBody";

const MAX_URL_BYTES = 2_000_000;

/** Best-effort HTML → plain text for MCP URL reading. */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
  s = s.replace(/<\/(p|div|h[1-6]|li|tr|br|hr)[^>]*>/gi, "\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  s = s.replace(/[ \t]{2,}/g, " ").trim();
  return s;
}

export async function fetchUrlAsText(
  url: string,
  opts?: { maxChars?: number; timeoutMs?: number },
): Promise<{ ok: true; text: string; contentType: string } | { ok: false; error: string }> {
  const maxChars = opts?.maxChars ?? 40_000;
  const timeoutMs = opts?.timeoutMs ?? 12_000;
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, error: "Only http(s) URLs are allowed" };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "user-agent": "TBoard-MCP/1.0",
        accept: "text/html,application/xhtml+xml,text/plain,application/json,*/*;q=0.8",
      },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const contentType = res.headers.get("content-type") || "";
    const bytes = await readResponseBytesCapped(res, MAX_URL_BYTES);
    const raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    let text = raw;
    if (/html/i.test(contentType) || /<html[\s>]/i.test(raw.slice(0, 500))) {
      text = htmlToText(raw);
    }
    if (text.length > maxChars) {
      text = `${text.slice(0, maxChars)}\n\n…[truncated ${text.length - maxChars} chars]`;
    }
    return { ok: true, text, contentType };
  } catch (err) {
    if (err instanceof ResponseTooLargeError) {
      return { ok: false, error: "Response too large (>2MB)" };
    }
    return { ok: false, error: err instanceof Error ? err.message : "Fetch failed" };
  } finally {
    clearTimeout(timer);
  }
}

export function bytesToBase64(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export const MAX_IMAGE_BYTES = 3_500_000;
