import { Hono } from "hono";
import { broadcastToBoard } from "../do/BoardDO";
import { BoardRepo } from "../db/repo";
import type { AppEnv } from "../types";
import { assertBoardReadable, assertBoardWritable } from "./boardGate";
import { getBreakoutSectionId } from "../lib/share";
import { WHITEBOARD_MAX_BYTES, WHITEBOARD_MIME, WHITEBOARD_STORAGE_PREFIX, isWhiteboardArchiveShape } from "@shared/whiteboardArchive";

export const whiteboardRoutes = new Hono<AppEnv>();
const route = "/boards/:slug/whiteboard";
const keyFor = (id: string) => WHITEBOARD_STORAGE_PREFIX + id + ".whiteboard";
const noCache = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

whiteboardRoutes.use(route, async (c, next) => {
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "Forbidden origin" }, 403, noCache);
  await next();
});
whiteboardRoutes.get(route, async (c) => {
  const row = await new BoardRepo(c.env.DB).getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404, noCache);
  const access = await assertBoardReadable(c, row);
  if (access instanceof Response) return access;
  // Whole-board document would expose cross-section or blind-submit content.
  if (!access.owner && (access.shareMode === "submit" || getBreakoutSectionId(c, row.id))) {
    return c.json({ error: "이 수업 공유 방식에서는 화이트보드를 열 수 없습니다." }, 403, noCache);
  }
  if (!c.env.MEDIA) return c.json({ error: "Media storage unavailable" }, 503, noCache);
  const known=c.req.header("x-whiteboard-if-revision");
  const item = known && /^[a-zA-Z0-9_-]{1,128}$/.test(known)
    ? await c.env.MEDIA.get(keyFor(row.id),{onlyIf:{etagDoesNotMatch:known}})
    : await c.env.MEDIA.get(keyFor(row.id));
  if (!item) return new Response(null, { status: 204, headers: noCache });
  if (!("body" in item)) return new Response(null,{status:304,headers:{...noCache,"x-whiteboard-revision":item.etag}});
  if (item.size > WHITEBOARD_MAX_BYTES) return c.json({ error: "보드 파일이 너무 큽니다." }, 413, noCache);
  return new Response((item as R2ObjectBody).body, {
    headers: { ...noCache, "content-type": WHITEBOARD_MIME, "x-whiteboard-revision": item.etag,
      "content-security-policy": "sandbox; default-src 'none'", "content-disposition": "attachment; filename=board.whiteboard" },
  });
});

whiteboardRoutes.put(route, async (c) => {
  const row = await new BoardRepo(c.env.DB).getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404, noCache);
  const readable = await assertBoardReadable(c, row);
  if (readable instanceof Response) return readable;
  if (!readable.owner && (readable.shareMode === "submit" || getBreakoutSectionId(c, row.id)))
    return c.json({ error: "이 수업 공유 방식에서는 화이트보드를 저장할 수 없습니다." }, 403, noCache);
  const access = await assertBoardWritable(c, row);
  if (access instanceof Response) return access;
  if (!c.env.MEDIA) return c.json({ error: "Media storage unavailable" }, 503, noCache);
  const type = c.req.header("content-type")?.split(";")[0];
  if (type !== WHITEBOARD_MIME) return c.json({ error: "잘못된 파일 형식" }, 415, noCache);
  const revision = c.req.header("x-whiteboard-revision");
  if (!revision || revision.length > 128 || !/^(?:new|[a-zA-Z0-9_-]+)$/.test(revision))
    return c.json({ error: "기존 파일의 변경 여부를 먼저 확인하세요." }, 428, noCache);
  if (Number(c.req.header("content-length")) > WHITEBOARD_MAX_BYTES)
    return c.json({ error: "화이트보드 파일 8MB 제한" }, 413, noCache);
  const reader = c.req.raw.body?.getReader();
  if (!reader) return c.json({ error: "파일이 없습니다." }, 400, noCache);
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const next = await reader.read(); if (next.done) break;
      length += next.value.byteLength;
      if (length > WHITEBOARD_MAX_BYTES) { await reader.cancel(); return c.json({ error: "화이트보드 파일 8MB 제한" }, 413, noCache); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  if (!isWhiteboardArchiveShape(bytes)) return c.json({ error: "유효한 .whiteboard ZIP 형식이 아닙니다." }, 400, noCache);
  const key = keyFor(row.id);
  // Existing board-specific Durable Object coalesces write bursts; no new binding
  // or paid service. In-memory rate gate is best effort across DO eviction.
  const limiter=await c.env.BOARD_DO.get(c.env.BOARD_DO.idFromName(row.id)).fetch("https://do/whiteboard-write-slot",{method:"POST"});
  if(limiter.status===429)return c.json({error:"화이트보드 쓰기 요청이 많습니다. 잠시 후 자동으로 다시 시도합니다."},429,{...noCache,"retry-after":limiter.headers.get("retry-after")||"2"});
  if(limiter.status!==204)return c.json({error:"화이트보드 저장 준비 실패"},503,noCache);
  // Atomic R2 compare-and-set: editing the same snapshot simultaneously is reported, never silently clobbered.
  const put = await c.env.MEDIA.put(key, bytes, {
    onlyIf: revision === "new" ? { etagDoesNotMatch: "*" } : { etagMatches: revision },
    httpMetadata: { contentType: WHITEBOARD_MIME, cacheControl: "private, no-store" },
  });
  if (!put) return c.json({ error: "다른 사용자가 저장한 새 버전이 있습니다. 현재 파일을 다운로드 후 다시 열어 주세요.", code: "whiteboard_conflict" }, 409, noCache);
  await broadcastToBoard(c.env, row.id, { type: "whiteboard.changed", revision: put.etag });
  return c.json({ revision: put.etag }, 200, noCache);
});
