import { Hono } from "hono";
import type { LinkPreview } from "@shared/types";
import { inlineMediaKind } from "@shared/inlineMedia";
import { BoardRepo } from "../db/repo";
import { isOwner } from "../lib/auth";
import type { AppEnv } from "../types";
import { fetchLinkPreview, isHttpUrl } from "../lib/og";
import { getMedia, hasMediaStore } from "../lib/mediaStore";
import { assertBoardWritable } from "./boardGate";

export const mediaRoutes = new Hono<AppEnv>();

mediaRoutes.get("/geocode", async (c) => {
  const q = (c.req.query("q") || "").trim();
  if (q.length < 2) return c.json({ results: [] });
  if (q.length > 200) return c.json({ error: "검색어가 너무 깁니다." }, 400);

  // A single dedicated instance in the existing binding bounds the public
  // geocoding provider's aggregate traffic (no new namespace or migration).
  const stub = c.env.BOARD_DO.get(c.env.BOARD_DO.idFromName("system:map-geocode"));
  const target = new URL("https://do/geocode");
  target.searchParams.set("q", q);
  return stub.fetch(target.toString());
});

// Link Open Graph preview
mediaRoutes.post("/link-preview", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { url?: string };
  const url = (body.url || "").trim();
  if (!isHttpUrl(url)) return c.json({ error: "유효한 http(s) URL이 필요합니다." }, 400);
  try {
    const preview = await fetchLinkPreview(url);
    return c.json({ preview });
  } catch (err) {
    const message = err instanceof Error ? err.message : "미리보기를 가져오지 못했습니다.";
    // Soft fallback card so UX still works when remote blocks bots
    const fallback: LinkPreview = {
      url,
      title: (() => {
        try {
          return new URL(url).hostname;
        } catch {
          return url;
        }
      })(),
      description: "",
      image: "",
      siteName: (() => {
        try {
          return new URL(url).hostname;
        } catch {
          return "";
        }
      })(),
    };
    return c.json({ preview: fallback, warning: message });
  }
});

mediaRoutes.get("/web-search", async (c) => {
  const q = (c.req.query("q") || "").trim();
  if (q.length < 2) return c.json({ results: [] });
  if (q.length > 80) return c.json({ error: "검색어가 너무 깁니다." }, 400);
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_html", "1");
  url.searchParams.set("skip_disambig", "1");
  try {
    const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
    if (!res.ok) return c.json({ results: [] }, 502);
    const data = (await res.json()) as {
      AbstractText?: string;
      AbstractURL?: string;
      Heading?: string;
      RelatedTopics?: Array<{ Text?: string; FirstURL?: string; Topics?: Array<{ Text?: string; FirstURL?: string }> }>;
    };
    const results: { title: string; url: string; snippet: string }[] = [];
    const push = (title: string | undefined, href: string | undefined, snippet = "") => {
      if (!href || !href.startsWith("https://") || results.some((r) => r.url === href)) return;
      results.push({
        title: (title || href).slice(0, 140),
        url: href,
        snippet: snippet.slice(0, 180),
      });
    };
    push(data.Heading, data.AbstractURL, data.AbstractText || "");
    for (const topic of data.RelatedTopics || []) {
      push(topic.Text, topic.FirstURL, topic.Text || "");
      for (const nested of topic.Topics || []) push(nested.Text, nested.FirstURL, nested.Text || "");
      if (results.length >= 8) break;
    }
    return c.json({ results: results.slice(0, 8) });
  } catch {
    return c.json({ results: [] }, 502);
  }
});

mediaRoutes.get("/image-search", async (c) => {
  const q = (c.req.query("q") || "").trim();
  if (q.length < 2) return c.json({ results: [] });
  if (q.length > 80) return c.json({ error: "검색어가 너무 깁니다." }, 400);
  const url = new URL("https://api.openverse.org/v1/images/");
  url.searchParams.set("q", q);
  url.searchParams.set("page_size", "16");
  if (c.req.query("gif") === "1") url.searchParams.set("extension", "gif");
  try {
    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json", "User-Agent": "TBoard/1.0" },
    });
    if (!res.ok) return c.json({ results: [] }, 502);
    const data = (await res.json()) as {
      results?: Array<{
        title?: string;
        thumbnail?: string;
        url?: string;
        foreign_landing_url?: string;
      }>;
    };
    const results = (data.results || [])
      .map((r) => ({
        title: (r.title || "image").slice(0, 120),
        thumb: r.thumbnail || r.url || "",
        url: r.url || "",
        source: r.foreign_landing_url || r.url || "",
      }))
      .filter((r) => r.url.startsWith("https://"));
    return c.json({ results });
  } catch {
    return c.json({ results: [] }, 502);
  }
});

mediaRoutes.post("/media/from-url", async (c) => {
  const owner = await isOwner(c);
  const body = (await c.req.json().catch(() => ({}))) as { url?: string; boardSlug?: string };
  const src = (body.url || "").trim();
  if (!isHttpUrl(src) || !src.startsWith("https://")) {
    return c.json({ error: "유효한 https URL이 필요합니다." }, 400);
  }
  const boardSlug = String(body.boardSlug || "");
  if (!owner) {
    if (!boardSlug) return c.json({ error: "Unauthorized" }, 401);
    const repo = new BoardRepo(c.env.DB);
    const row = await repo.getBoardBySlug(boardSlug);
    if (!row) return c.json({ error: "Not found" }, 404);
    const access = await assertBoardWritable(c, row);
    if (access instanceof Response) return access;
  }
  if (!c.env.MEDIA) {
    return c.json({ error: "Media storage (R2) is not configured", code: "media_unavailable" }, 503);
  }
  try {
    const res = await fetch(src, {
      headers: { Accept: "image/*,*/*", "User-Agent": "TBoard/1.0" },
      redirect: "follow",
    });
    if (!res.ok) return c.json({ error: "이미지를 가져오지 못했습니다." }, 502);
    const type = (res.headers.get("content-type") || "image/jpeg").split(";")[0] || "image/jpeg";
    if (!type.startsWith("image/")) return c.json({ error: "이미지 URL이 아닙니다." }, 400);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 25 * 1024 * 1024) return c.json({ error: "Max 25MB" }, 400);
    const ext = type.split("/")[1]?.split("+")[0] || "jpg";
    const name = `search.${ext}`;
    const key = `${Date.now()}-${crypto.randomUUID()}-${name}`;
    await c.env.MEDIA.put(key, buf, {
      httpMetadata: { contentType: type },
      customMetadata: { name },
    });
    return c.json({
      key,
      name,
      type,
      size: buf.byteLength,
      url: `/api/media/${encodeURIComponent(key)}`,
    });
  } catch {
    return c.json({ error: "이미지를 가져오지 못했습니다." }, 502);
  }
});

// Media upload / download
mediaRoutes.post("/media/upload", async (c) => {
  const owner = await isOwner(c);
  // Guests may upload if they have a board context cookie — allow authenticated-ish via form field
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ error: "No file" }, 400);
  if (file.size > 25 * 1024 * 1024) return c.json({ error: "Max 25MB" }, 400);
  // Guests must be able to write (view share and a frozen board cannot store media).
  const boardSlug = String(form.get("boardSlug") || "");
  if (!owner) {
    if (!boardSlug) return c.json({ error: "Unauthorized" }, 401);
    const repo = new BoardRepo(c.env.DB);
    const row = await repo.getBoardBySlug(boardSlug);
    if (!row) return c.json({ error: "Not found" }, 404);
    const access = await assertBoardWritable(c, row);
    if (access instanceof Response) return access;
  }

  const key = `${Date.now()}-${crypto.randomUUID()}-${file.name.replace(/[^\p{L}\p{N}._-]+/gu, "_")}`;
  if (!c.env.MEDIA) {
    return c.json({ error: "Media storage (R2) is not configured", code: "media_unavailable" }, 503);
  }
  await c.env.MEDIA.put(key, file.stream(), {
    httpMetadata: { contentType: file.type },
    customMetadata: { name: file.name },
  });
  return c.json({
    key,
    name: file.name,
    type: file.type,
    size: file.size,
    url: `/api/media/${encodeURIComponent(key)}`,
  });
});

mediaRoutes.get("/media/:key", async (c) => {
  const key = decodeURIComponent(c.req.param("key"));
  if (!hasMediaStore(c.env)) {
    return c.json({ error: "Media storage (R2) is not configured" }, 503);
  }
  const obj = await getMedia(c.env, key);
  if (!obj) return c.json({ error: "Not found" }, 404);
  const headers = new Headers();
  const type = (obj.contentType || "").split(";")[0].trim().toLowerCase();
  const inline = c.req.query("download") !== "1" && inlineMediaKind(type) !== null;
  headers.set("content-type", inline ? type : "application/octet-stream");
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-security-policy", "sandbox; default-src 'none'");
  headers.set("cache-control", "public, max-age=86400");
  const filename = obj.name || key.split("-").slice(2).join("-") || "file";
  const safeName = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encodedName = encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  headers.set(
    "content-disposition",
    `${inline ? "inline" : "attachment"}; filename="${safeName}"; filename*=UTF-8''${encodedName}`,
  );
  return new Response(obj.bytes, { headers });
});

