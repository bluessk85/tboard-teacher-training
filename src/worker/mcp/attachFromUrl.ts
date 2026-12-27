import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Attachment } from "@shared/types";
import type { BoardRepo } from "../db/repo";
import { mapPost } from "../db/mappers";
import { broadcastToBoard } from "../do/BoardDO";
import { fetchLinkPreviewSafe, isHttpUrl } from "../lib/og";
import { hasMediaStore, putMedia } from "../lib/mediaStore";
import { formatPost, sectionTitleFor } from "./format";
import {
  readResponseBytesCapped,
  ResponseTooLargeError,
} from "../lib/httpBody";

const MAX_BYTES = 25 * 1024 * 1024;
function text(s: string): { type: "text"; text: string } {
  return { type: "text", text: s };
}

function safeFilename(raw: string): string {
  const cleaned = raw.replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^_+|_+$/g, "");
  return cleaned.slice(0, 180) || "download";
}

function filenameFromSource(
  url: string,
  contentDisposition: string | null,
  override: string | undefined,
): string {
  if (override?.trim()) return safeFilename(override.trim());
  const disp = contentDisposition || "";
  const star = /filename\*=(?:UTF-8''|utf-8'')([^;]+)/i.exec(disp);
  if (star?.[1]) {
    try {
      return safeFilename(decodeURIComponent(star[1].trim()));
    } catch {
      return safeFilename(star[1].trim());
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disp);
  if (plain?.[1]) return safeFilename(plain[1].trim());
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    if (last) return safeFilename(last);
  } catch {
    return "download";
  }
  return "download";
}

type Stored = {
  readonly attachment: Attachment;
  readonly mode: "r2" | "kv" | "link";
  readonly note: string;
};

async function linkAttachment(url: string): Promise<Attachment> {
  const { preview } = await fetchLinkPreviewSafe(url);
  return {
    key: `link:${Date.now().toString(36)}`,
    name: preview.title || preview.siteName || "링크",
    type: "application/x-link-preview",
    size: 0,
    url,
    preview,
  };
}

type DownloadResult =
  | {
      ok: true;
      bytes: ArrayBuffer;
      contentType: string;
      contentDisposition: string | null;
    }
  | { ok: false; kind: "http"; status: number }
  | { ok: false; kind: "too_large"; bytes: number };

async function downloadUrl(url: string, signal: AbortSignal): Promise<DownloadResult> {
  const fetched = await fetch(url, {
    signal,
    redirect: "follow",
    headers: {
      "user-agent": "TBoard-MCP/1.0",
      accept: "*/*",
    },
  });
  if (!fetched.ok) return { ok: false, kind: "http", status: fetched.status };
  try {
    const bytes = await readResponseBytesCapped(fetched, MAX_BYTES);
    return {
      ok: true,
      bytes,
      contentType: fetched.headers.get("content-type") || "application/octet-stream",
      contentDisposition: fetched.headers.get("content-disposition"),
    };
  } catch (err) {
    if (err instanceof ResponseTooLargeError) {
      return { ok: false, kind: "too_large", bytes: err.bytes };
    }
    throw err;
  }
}

async function storeFromUrl(
  env: Env,
  url: string,
  filename: string | undefined,
): Promise<Stored | { error: string }> {
  if (!hasMediaStore(env)) {
    return {
      attachment: await linkAttachment(url),
      mode: "link",
      note: "Media storage is not configured; attached as link card.",
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  let downloaded: DownloadResult;
  try {
    downloaded = await downloadUrl(url, ctrl.signal);
  } catch (err) {
    return {
      attachment: await linkAttachment(url),
      mode: "link",
      note: `Download failed (${err instanceof Error ? err.message : "fetch error"}); attached as link card.`,
    };
  } finally {
    clearTimeout(timer);
  }

  if (!downloaded.ok) {
    if (downloaded.kind === "too_large") {
      return { error: `File too large (${downloaded.bytes} bytes). Max 25MB.` };
    }
    return {
      attachment: await linkAttachment(url),
      mode: "link",
      note: `Download failed (HTTP ${downloaded.status}); attached as link card.`,
    };
  }

  const { bytes, contentType, contentDisposition } = downloaded;
  const type = contentType.split(";")[0]?.trim() || "application/octet-stream";
  const name = filenameFromSource(url, contentDisposition, filename);
  const key = `${Date.now()}-${crypto.randomUUID()}-${name}`;
  const backend = await putMedia(env, {
    key,
    bytes,
    contentType: type,
    name,
  });
  return {
    attachment: {
      key,
      name,
      type,
      size: bytes.byteLength,
      url: `/api/media/${encodeURIComponent(key)}`,
    },
    mode: backend,
    note:
      backend === "r2"
        ? "Stored in TBoard media (R2)."
        : "Stored in TBoard media (KV).",
  };
}

export function registerAttachFromUrlTool(
  server: McpServer,
  env: Env,
  origin: string,
  repo: BoardRepo,
): void {
  server.registerTool(
    "attach_from_url",
    {
      description:
        "Download a URL and attach it to a post. Stores bytes in R2 or MEDIA_KV. Falls back to a link card if download fails. Owner-level via MCP key.",
      inputSchema: {
        post_id: z.string().describe("Post id"),
        url: z.string().url().describe("http(s) URL to download or link"),
        filename: z.string().optional().describe("Override stored filename"),
      },
    },
    async ({ post_id, url, filename }) => {
      if (!isHttpUrl(url)) {
        return { content: [text("url must be http(s)")], isError: true };
      }
      const row = await repo.getPost(post_id);
      if (!row) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }

      const stored = await storeFromUrl(env, url, filename);
      if ("error" in stored) {
        return { content: [text(stored.error)], isError: true };
      }

      const current = mapPost(row);
      const attachments = [...(current.attachments || []), stored.attachment];
      const post = await repo.updatePost(post_id, { attachments });
      if (!post) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }
      const board = await repo.getBoardById(row.board_id);
      post.comments = current.comments || [];
      post.reactions = current.reactions || [];
      await broadcastToBoard(env, row.board_id, { type: "post.updated", post });
      return {
        content: [
          text(
            [
              `Attached to post ${post_id} (${stored.mode})`,
              stored.note,
              "",
              formatPost(origin, post, {
                sectionTitle: sectionTitleFor(
                  await repo.listSections(row.board_id),
                  post.sectionId,
                ),
              }),
              board ? `board: ${board.slug}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          ),
        ],
      };
    },
  );
}
