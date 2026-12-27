import { registerOfficeBridgeRoutes } from "./officeBridgeRoutes";
import { Hono } from "hono";
import { hashPassword, slugify } from "@shared/utils";
import type { BoardFormat, BoardSettings, GuestRole, Visibility } from "@shared/types";
import { mergeBoardSettings } from "@shared/customFields";
import { getBoardStarter } from "@shared/board-starters";
import { BoardRepo } from "../db/repo";
import { requireOwner } from "../lib/auth";
import type { AppEnv } from "../types";
import { broadcastToBoard } from "../do/BoardDO";
import { boardSettingsFromRow } from "../lib/share";
import { createMcpToken, deleteMcpToken, listMcpTokens } from "../db/mcpTokens";
import { listMcpConnections } from "../mcp/connections";
import { registerDocRoutes } from "./docRoutes";

// Admin board routes
export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use("*", requireOwner);
registerDocRoutes(adminRoutes);
registerOfficeBridgeRoutes(adminRoutes);

adminRoutes.get("/boards", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  return c.json({ boards: await repo.listBoards() });
});

adminRoutes.patch("/boards/reorder", async (c) => {
  const body = await c.req.json<{ ids?: string[] }>();
  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string") : [];
  if (!ids.length) return c.json({ error: "ids required" }, 400);
  const repo = new BoardRepo(c.env.DB);
  const boards = await repo.reorderBoards(ids);
  return c.json({ boards });
});

adminRoutes.post("/boards/:id/sections/reorder", async (c) => {
  const body = await c.req.json<{ ids?: string[] }>();
  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string") : [];
  if (!ids.length) return c.json({ error: "ids required" }, 400);
  const repo = new BoardRepo(c.env.DB);
  const boardId = c.req.param("id");
  const board = await repo.getBoardById(boardId);
  if (!board) return c.json({ error: "Not found" }, 404);
  const sections = await repo.reorderSections(boardId, ids);
  for (const section of sections) {
    await broadcastToBoard(c.env, boardId, { type: "section.updated", section });
  }
  return c.json({ sections });
});

adminRoutes.post("/boards", async (c) => {
  const body = await c.req.json<{
    title?: string;
    description?: string;
    format?: BoardFormat;
    visibility?: Visibility;
    guestRole?: GuestRole;
    guestPassword?: string | null;
    starterId?: string;
    nativeWhiteboard?: boolean;
  }>();
  const starterId =
    typeof body.starterId === "string" && body.starterId.trim()
      ? body.starterId.trim()
      : undefined;
  if (starterId && !getBoardStarter(starterId)) {
    return c.json({ error: "Unknown starter", code: "unknown_starter" }, 400);
  }
  const title = (body.title || "").trim() || "Untitled";
  const standalone = body.nativeWhiteboard === true;
  if(standalone && starterId) return c.json({error:"화이트보드는 독립 보드로 생성하세요."},400);
  const visibility = standalone ? "private" : body.visibility ?? "public";
  let guestPasswordHash: string | null = null;
  if (visibility === "password") {
    if (typeof body.guestPassword !== "string" || !body.guestPassword.trim()) {
      return c.json(
        { error: "비밀번호를 입력하세요.", code: "password_required" },
        400,
      );
    }
    guestPasswordHash = await hashPassword(body.guestPassword);
  }
  const repo = new BoardRepo(c.env.DB);
  let slug = standalone ? "wb-"+crypto.randomUUID() : slugify(title);
  const existing = await repo.getBoardBySlug(slug);
  if (existing) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  const board = await repo.createBoard({
    title,
    description: body.description,
    format: standalone ? "sandbox" : body.format,
    nativeWhiteboard: standalone,
    visibility,
    guestRole: standalone ? "writer" : body.guestRole,
    guestPasswordHash,
    slug,
    starterId,
  });
  return c.json({ board }, 201);
});

adminRoutes.post("/boards/:id/clone", async (c) => {
  const id = c.req.param("id");
  const repo = new BoardRepo(c.env.DB);
  const source = await repo.getBoardById(id);
  if (!source) return c.json({ error: "Not found" }, 404);
  let slug = slugify(`${source.title}-copy`);
  if (await repo.getBoardBySlug(slug)) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }
  const board = await repo.cloneBoard(id, slug);
  if (!board) return c.json({ error: "Not found" }, 404);
  return c.json({ board }, 201);
});

adminRoutes.patch("/boards/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json<{
    title?: string;
    description?: string;
    format?: BoardFormat;
    wallpaper?: string;
    settings?: Record<string, unknown>;
    visibility?: Visibility;
    guestRole?: GuestRole;
    guestPassword?: string | null;
    slug?: string;
  }>();
  const repo = new BoardRepo(c.env.DB);
  const currentRow = await repo.getBoardById(id);
  if (!currentRow) return c.json({ error: "Not found" }, 404);

  let guestPasswordHash: string | null | undefined = undefined;
  if (body.guestPassword === null || body.guestPassword === "") {
    guestPasswordHash = null;
  } else if (typeof body.guestPassword === "string") {
    if (!body.guestPassword.trim()) {
      return c.json(
        { error: "비밀번호를 입력하세요.", code: "password_required" },
        400,
      );
    }
    guestPasswordHash = await hashPassword(body.guestPassword);
  }

  const nextVisibility = body.visibility ?? currentRow.visibility;
  const nextPasswordHash =
    guestPasswordHash !== undefined ? guestPasswordHash : currentRow.guest_password_hash;
  if (nextVisibility === "password" && !nextPasswordHash) {
    return c.json(
      { error: "비밀번호를 입력하세요.", code: "password_required" },
      400,
    );
  }

  let settings: BoardSettings | undefined;
  if (body.settings !== undefined) {
    const current = boardSettingsFromRow(currentRow.settings_json);
    const merged = mergeBoardSettings(current, body.settings);
    if (!merged.ok) {
      return c.json({ error: merged.error, code: merged.code }, 400);
    }
    settings = merged.settings;
  }

  const board = await repo.updateBoard(id, {
    title: body.title,
    description: body.description,
    format: body.format,
    wallpaper: body.wallpaper,
    settings,
    visibility: body.visibility,
    guestRole: body.guestRole,
    guestPasswordHash,
    slug: body.slug ? slugify(body.slug) : undefined,
  });
  if (!board) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, board.id, { type: "board.updated", board });
  return c.json({ board });
});

adminRoutes.delete("/boards/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  await repo.deleteBoard(c.req.param("id"));
  return c.json({ ok: true });
});

adminRoutes.patch("/boards/:id/bookmark", async (c) => {
  const body = await c.req.json<{ bookmarked?: boolean }>();
  if (typeof body.bookmarked !== "boolean") {
    return c.json({ error: "bookmarked boolean required" }, 400);
  }
  const repo = new BoardRepo(c.env.DB);
  const board = await repo.setBoardBookmark(c.req.param("id"), body.bookmarked);
  if (!board) return c.json({ error: "Not found" }, 404);
  return c.json({ board });
});

adminRoutes.patch("/boards/:id/dashboard-hidden", async (c) => {
  const body = await c.req.json<{ hidden?: boolean }>().catch(() => ({}));
  if (typeof body !== "object" || body === null || !("hidden" in body) || typeof body.hidden !== "boolean") {
    return c.json({ error: "hidden boolean required" }, 400);
  }
  const repo = new BoardRepo(c.env.DB);
  const id = c.req.param("id");
  if (!(await repo.setDashboardHidden(id, body.hidden))) return c.json({ error: "Not found" }, 404);
  return c.json({ boardId: id, hidden: body.hidden });
});

adminRoutes.get("/dashboard", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  return c.json(await repo.getDashboard());
});

adminRoutes.get("/shelves", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  return c.json({ shelves: await repo.listShelves() });
});

adminRoutes.post("/shelves", async (c) => {
  const body = await c.req.json<{ title?: string }>();
  const title = (body.title || "").trim() || "새 선반";
  const repo = new BoardRepo(c.env.DB);
  const shelf = await repo.createShelf(title);
  return c.json({ shelf }, 201);
});

adminRoutes.patch("/shelves/reorder", async (c) => {
  const body = await c.req.json<{ ids?: string[] }>();
  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === "string") : [];
  if (!ids.length) return c.json({ error: "ids required" }, 400);
  const repo = new BoardRepo(c.env.DB);
  const shelves = await repo.reorderShelves(ids);
  return c.json({ shelves });
});

adminRoutes.patch("/shelves/:id", async (c) => {
  const body = await c.req.json<{ title?: string; position?: number }>();
  const repo = new BoardRepo(c.env.DB);
  const shelf = await repo.updateShelf(c.req.param("id"), body);
  if (!shelf) return c.json({ error: "Not found" }, 404);
  return c.json({ shelf });
});

adminRoutes.delete("/shelves/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const ok = await repo.deleteShelf(c.req.param("id"));
  if (!ok) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

adminRoutes.post("/shelves/:id/boards", async (c) => {
  const body = await c.req.json<{ boardId?: string }>();
  const boardId = typeof body.boardId === "string" ? body.boardId : "";
  if (!boardId) return c.json({ error: "boardId required" }, 400);
  const repo = new BoardRepo(c.env.DB);
  const shelf = await repo.addBoardToShelf(c.req.param("id"), boardId);
  if (!shelf) return c.json({ error: "Not found" }, 404);
  return c.json({ shelf });
});

adminRoutes.delete("/shelves/:id/boards/:boardId", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const shelf = await repo.removeBoardFromShelf(c.req.param("id"), c.req.param("boardId"));
  if (!shelf) return c.json({ error: "Not found" }, 404);
  return c.json({ shelf });
});

adminRoutes.post("/boards/:id/sections", async (c) => {
  const body = await c.req.json<{ title?: string }>();
  const repo = new BoardRepo(c.env.DB);
  const section = await repo.createSection(
    c.req.param("id"),
    (body.title || "").trim() || "New section",
  );
  await broadcastToBoard(c.env, section.boardId, { type: "section.created", section });
  return c.json({ section }, 201);
});

adminRoutes.patch("/sections/:id", async (c) => {
  const body = await c.req.json<{ title?: string; position?: number }>();
  const repo = new BoardRepo(c.env.DB);
  const section = await repo.updateSection(c.req.param("id"), body);
  if (!section) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, section.boardId, { type: "section.updated", section });
  return c.json({ section });
});

adminRoutes.delete("/sections/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const boardId = await repo.deleteSection(c.req.param("id"));
  if (!boardId) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, boardId, {
    type: "section.deleted",
    sectionId: c.req.param("id"),
  });
  return c.json({ ok: true });
});

adminRoutes.post("/posts/:id/approve", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const post = await repo.updatePost(c.req.param("id"), { status: "published" });
  if (!post) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, post.boardId, { type: "post.updated", post });
  return c.json({ post });
});

adminRoutes.get("/mcp", async (c) => {
  const origin = new URL(c.req.url).origin;
  const legacyKey = c.env.MCP_API_KEY?.trim() || null;
  c.header("cache-control", "no-store");
  return c.json({
    url: `${origin}/mcp`,
    origin,
    tokens: await listMcpTokens(c.env.DB),
    hasLegacyKey: Boolean(legacyKey),
    legacyKey,
  });
});

adminRoutes.get("/mcp/connections", async (c) => {
  c.header("cache-control", "no-store");
  return c.json({
    connections: await listMcpConnections(c.env),
    checkedAt: new Date().toISOString(),
  });
});

adminRoutes.post("/mcp/tokens", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { name?: string };
  const { token, record } = await createMcpToken(c.env.DB, body.name || "");
  return c.json({ token, record }, 201);
});

adminRoutes.delete("/mcp/tokens/:id", async (c) => {
  const ok = await deleteMcpToken(c.env.DB, c.req.param("id"));
  if (!ok) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

