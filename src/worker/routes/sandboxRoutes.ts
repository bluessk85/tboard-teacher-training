import { Hono } from "hono";
import { BoardRepo } from "../db/repo";
import type { AppEnv } from "../types";
import { broadcastToBoard } from "../do/BoardDO";
import {
  parseCanvasCreateInput,
  parseCanvasObjectContent,
  parseCanvasObjectStyle,
} from "@shared/canvasParse";
import { assertBoardWritable } from "./boardGate";

export const sandboxRoutes = new Hono<AppEnv>();

sandboxRoutes.post("/boards/:slug/pages", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, row);
  if (access instanceof Response) return access;
  const body = await c.req.json<{ title?: string }>();
  const title = (body.title || "새 페이지").slice(0, 64);
  const page = await repo.createBoardPage(row.id, title);
  await broadcastToBoard(c.env, row.id, { type: "board_page.created", page });
  return c.json({ page }, 201);
});

sandboxRoutes.patch("/pages/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const body = await c.req.json<{ title?: string; position?: number }>();
  const page = await repo.updateBoardPage(c.req.param("id"), body);
  if (!page) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, page.boardId, { type: "board_page.updated", page });
  return c.json({ page });
});

sandboxRoutes.delete("/pages/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const result = await repo.deleteBoardPage(c.req.param("id"));
  if (!result) return c.json({ error: "Not found or last page" }, 404);
  for (const post of result.movedPosts) {
    await broadcastToBoard(c.env, result.boardId, { type: "post.updated", post });
  }
  await broadcastToBoard(c.env, result.boardId, {
    type: "board_page.deleted",
    pageId: result.pageId,
  });
  return c.json({ ok: true, moved: result.movedPosts.length });
});

sandboxRoutes.post("/boards/:slug/canvas-objects", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, row);
  if (access instanceof Response) return access;
  const body = await c.req.json<{
    pageId?: string;
    type?: string;
    x?: number;
    y?: number;
    w?: number | null;
    h?: number | null;
    z?: number;
    style?: Record<string, unknown>;
    content?: Record<string, unknown>;
  }>();
  if (!body.pageId || !body.type) return c.json({ error: "Missing pageId or type" }, 400);
  const parsed = parseCanvasCreateInput(body);
  if (!parsed.ok) return c.json({ error: parsed.error, code: "invalid_canvas" }, 400);
  const object = await repo.createCanvasObject({
    boardId: row.id,
    pageId: body.pageId,
    type: parsed.value.type,
    x: body.x,
    y: body.y,
    w: body.w,
    h: body.h,
    z: body.z,
    style: parsed.value.style,
    content: parsed.value.content,
  });
  await broadcastToBoard(c.env, row.id, { type: "canvas_object.created", object });
  return c.json({ object }, 201);
});

sandboxRoutes.post("/boards/:slug/canvas-objects/batch", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, row);
  if (access instanceof Response) return access;
  const body = await c.req.json<{
    pageId?: string;
    objects?: {
      type: string;
      x?: number;
      y?: number;
      w?: number | null;
      h?: number | null;
      z?: number;
      style?: Record<string, unknown>;
      content?: Record<string, unknown>;
    }[];
  }>();
  if (!body.pageId || !body.objects?.length) {
    return c.json({ error: "Missing pageId or objects" }, 400);
  }
  const items: Parameters<BoardRepo["batchCreateCanvasObjects"]>[2] = [];
  for (const o of body.objects) {
    const parsed = parseCanvasCreateInput(o);
    if (!parsed.ok) return c.json({ error: parsed.error, code: "invalid_canvas" }, 400);
    items.push({
      type: parsed.value.type,
      x: o.x,
      y: o.y,
      w: o.w,
      h: o.h,
      z: o.z,
      style: parsed.value.style,
      content: parsed.value.content,
    });
  }
  const objects = await repo.batchCreateCanvasObjects(row.id, body.pageId, items);
  await broadcastToBoard(c.env, row.id, { type: "canvas_object.batch_created", objects });
  return c.json({ objects }, 201);
});

sandboxRoutes.patch("/canvas-objects/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getCanvasObject(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.boardId);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, board);
  if (access instanceof Response) return access;
  const body = await c.req.json<{
    x?: number;
    y?: number;
    w?: number | null;
    h?: number | null;
    z?: number;
    style?: Record<string, unknown>;
    content?: Record<string, unknown>;
  }>();
  let style = undefined as undefined | import("@shared/types").CanvasObjectStyle;
  let content = undefined as undefined | import("@shared/types").CanvasObjectContent;
  if ("style" in body) {
    const s = parseCanvasObjectStyle(body.style);
    if (!s.ok) return c.json({ error: s.error, code: "invalid_canvas" }, 400);
    style = s.value ?? {};
  }
  if ("content" in body) {
    const ct = parseCanvasObjectContent(body.content);
    if (!ct.ok) return c.json({ error: ct.error, code: "invalid_canvas" }, 400);
    content = ct.value ?? {};
  }
  const object = await repo.updateCanvasObject(c.req.param("id"), {
    x: body.x,
    y: body.y,
    w: body.w,
    h: body.h,
    z: body.z,
    ...(style !== undefined ? { style } : {}),
    ...(content !== undefined ? { content } : {}),
  });
  if (!object) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, object.boardId, { type: "canvas_object.updated", object });
  return c.json({ object });
});

sandboxRoutes.delete("/canvas-objects/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getCanvasObject(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.boardId);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, board);
  if (access instanceof Response) return access;
  const result = await repo.deleteCanvasObject(c.req.param("id"));
  if (!result) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, result.boardId, {
    type: "canvas_object.deleted",
    objectId: c.req.param("id"),
    pageId: result.pageId,
  });
  return c.json({ ok: true });
});

