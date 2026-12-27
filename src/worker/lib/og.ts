import type { LinkPreview } from "@shared/types";
import { isDirectImageUrl, urlFileName, urlHostname } from "@shared/urlMedia";

export function fallbackLinkPreview(url: string): LinkPreview {
  const host = urlHostname(url);
  const image = isDirectImageUrl(url) ? url : "";
  return {
    url,
    title: image ? urlFileName(url) || host || "이미지" : host || "링크",
    description: "",
    image,
    siteName: host,
  };
}

export async function fetchLinkPreviewSafe(
  rawUrl: string,
): Promise<{ preview: LinkPreview; warning?: string }> {
  try {
    return { preview: await fetchLinkPreview(rawUrl) };
  } catch (err) {
    const warning = err instanceof Error ? err.message : "미리보기를 가져오지 못했습니다.";
    return { preview: fallbackLinkPreview(rawUrl), warning };
  }
}

const META_RE =
  /<meta[^>]+(?:property|name)=["']([^"']+)["'][^>]+content=["']([^"']*)["'][^>]*>/gi;
const META_RE_ALT =
  /<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']([^"']+)["'][^>]*>/gi;
const TITLE_RE = /<title[^>]*>([^<]*)<\/title>/i;

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function absolutize(base: string, maybeRelative: string): string {
  try {
    return new URL(maybeRelative, base).toString();
  } catch {
    return maybeRelative;
  }
}

function collectMeta(html: string): Record<string, string> {
  const map: Record<string, string> = {};
  let m: RegExpExecArray | null;
  META_RE.lastIndex = 0;
  while ((m = META_RE.exec(html))) {
    map[m[1].toLowerCase()] = decodeEntities(m[2]);
  }
  META_RE_ALT.lastIndex = 0;
  while ((m = META_RE_ALT.exec(html))) {
    map[m[2].toLowerCase()] = decodeEntities(m[1]);
  }
  return map;
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreview> {
  if (!isHttpUrl(rawUrl)) throw new Error("Invalid URL");
  const url = new URL(rawUrl).toString();
  if (isDirectImageUrl(url)) {
    const host = urlHostname(url);
    return {
      url,
      title: urlFileName(url) || host,
      description: "",
      image: url,
      siteName: host,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": "TBoardBot/1.0 (+https://workers.dev)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) throw new Error(`Fetch failed (${res.status})`);
    const ctype = (res.headers.get("content-type") || "").toLowerCase();
    const host = urlHostname(url);
    if (ctype.startsWith("image/")) {
      return {
        url,
        title: urlFileName(url) || host,
        description: "",
        image: url,
        siteName: host,
      };
    }
    if (!ctype.includes("text/html") && !ctype.includes("application/xhtml")) {
      return {
        url,
        title: host || new URL(url).hostname,
        description: "",
        image: "",
        siteName: host || new URL(url).hostname,
      };
    }
    const html = (await res.text()).slice(0, 200_000);
    const meta = collectMeta(html);
    const titleMatch = html.match(TITLE_RE);
    const title =
      meta["og:title"] ||
      meta["twitter:title"] ||
      (titleMatch ? decodeEntities(titleMatch[1]) : "") ||
      new URL(url).hostname;
    const description =
      meta["og:description"] || meta["twitter:description"] || meta.description || "";
    const imageRaw = meta["og:image"] || meta["twitter:image"] || meta["og:image:url"] || "";
    const siteName = meta["og:site_name"] || new URL(url).hostname;
    return {
      url: meta["og:url"] && isHttpUrl(meta["og:url"]) ? meta["og:url"] : url,
      title: title.slice(0, 200),
      description: description.slice(0, 400),
      image: imageRaw ? absolutize(url, imageRaw).slice(0, 2000) : "",
      siteName: siteName.slice(0, 120),
    };
  } finally {
    clearTimeout(timer);
  }
}
