export type MediaEmbedProvider = "youtube" | "vimeo" | "spotify";

export type MediaEmbed = {
  readonly provider: MediaEmbedProvider;
  readonly embedSrc: string;
};

const YT_ID = /^[\w-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, "");
  if (host === "youtu.be" || host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] || "";
      return YT_ID.test(id) ? id : null;
    }
    const v = url.searchParams.get("v");
    if (v && YT_ID.test(v)) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") && parts[1] && YT_ID.test(parts[1])) {
      return parts[1];
    }
  }
  return null;
}

function vimeoId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, "");
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (host === "player.vimeo.com" && parts[0] === "video" && parts[1] && VIMEO_ID.test(parts[1])) {
      return parts[1];
    }
    const last = parts[parts.length - 1];
    if (last && VIMEO_ID.test(last) && parts[0] !== "manage") return last;
  }
  return null;
}

function spotifyPath(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, "");
  if (host !== "open.spotify.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const kind = parts[0] === "embed" ? parts[1] : parts[0];
  const id = parts[0] === "embed" ? parts[2] : parts[1];
  const kinds = new Set(["track", "album", "playlist", "episode", "show"]);
  if (!kind || !id || !kinds.has(kind)) return null;
  if (!/^[\w-]+$/.test(id)) return null;
  return `${kind}/${id}`;
}

/** Parse a watch/share URL into a privacy-friendly iframe src, or null. */
export function parseMediaEmbed(raw: string): MediaEmbed | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const yt = youtubeId(url);
  if (yt) {
    return {
      provider: "youtube",
      embedSrc: `https://www.youtube-nocookie.com/embed/${yt}`,
    };
  }
  const vim = vimeoId(url);
  if (vim) {
    return {
      provider: "vimeo",
      embedSrc: `https://player.vimeo.com/video/${vim}`,
    };
  }
  const sp = spotifyPath(url);
  if (sp) {
    return {
      provider: "spotify",
      embedSrc: `https://open.spotify.com/embed/${sp}`,
    };
  }
  return null;
}

export function mediaEmbedFromAttachments(
  attachments: ReadonlyArray<{ url?: string; preview?: { url?: string } }>,
): MediaEmbed | null {
  for (const a of attachments) {
    const found = parseMediaEmbed(a.preview?.url || a.url || "");
    if (found) return found;
  }
  return null;
}
