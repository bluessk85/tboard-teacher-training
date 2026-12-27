import { Hono } from "hono";
import { normalizeDocBlocks } from "@shared/docBlocks";
import {
  normalizeDocCells,
  normalizeDocProperties,
  normalizeDocViews,
} from "@shared/docDatabase";
import { normalizeTipTapDoc, tipTapDocToPlainText } from "@shared/docYjs";
import { DocCommentStore } from "../db/docComments";
import { DocDatabaseStore } from "../db/docDatabases";
import { DocPageStore } from "../db/docPages";
import { DocTemplateStore } from "../db/docTemplates";
import { getDocStub } from "../do/DocDO";
import { isOwner } from "../lib/auth";
import { setDocShareMode } from "../lib/share";
import type { AppEnv } from "../types";

export function registerPublicDocRoutes(app: Hono<AppEnv>): void {
  app.get("/docs/shared/:token", async (c) => {
    const pages = new DocPageStore(c.env.DB);
    const page = await pages.getByShareToken(c.req.param("token"));
    if (!page) return c.json({ error: "Not found" }, 404);
    setDocShareMode(c, page.id, page.shareMode ?? "view");
    const databases = [];
    const children = [];
    const dbStore = new DocDatabaseStore(c.env.DB);
    const childIds = new Set<string>();
    for (const block of page.blocks) {
      if (block.type === "database" && block.databaseId) {
        const database = await dbStore.get(block.databaseId);
        if (database) databases.push(database);
      }
      if (block.type === "page" && block.pageId) childIds.add(block.pageId);
    }
    await walkContentForRefs(page.content, childIds, databases, dbStore);
    for (const childId of childIds) {
      const child = await pages.get(childId);
      if (child && !child.trashed) children.push({ id: child.id, title: child.title, icon: child.icon });
    }
    const comments = await new DocCommentStore(c.env.DB).list(page.id);
    return c.json({
      page: {
        id: page.id,
        title: page.title,
        content: page.content,
        yjsState: page.yjsState,
        blocks: page.blocks,
        icon: page.icon,
        coverUrl: page.coverUrl,
        shareMode: page.shareMode,
      },
      databases,
      children,
      comments,
      canEdit: page.shareMode === "edit",
    });
  });

  app.get("/docs/shared/:token/ws", async (c) => {
    if (c.req.header("Upgrade") !== "websocket") return c.text("Expected WebSocket", 426);
    const pages = new DocPageStore(c.env.DB);
    const page = await pages.getByShareToken(c.req.param("token"));
    if (!page) return c.text("Not found", 404);
    const write = page.shareMode === "edit" ? "1" : "0";
    const name = encodeURIComponent(c.req.query("name") || "손님");
    const stub = await getDocStub(c.env, page.id);
    return stub.fetch(
      new Request(`https://do/doc?pageId=${encodeURIComponent(page.id)}&write=${write}&name=${name}`, {
        headers: { Upgrade: "websocket" },
      }),
    );
  });

  app.post("/docs/shared/:token/comments", async (c) => {
    const pages = new DocPageStore(c.env.DB);
    const page = await pages.getByShareToken(c.req.param("token"));
    if (!page) return c.json({ error: "Not found" }, 404);
    const body = await c.req
      .json<{ body?: string; authorName?: string; anchor?: string }>()
      .catch(() => null);
    if (!body?.body?.trim()) return c.json({ error: "body required" }, 400);
    const comment = await new DocCommentStore(c.env.DB).add(
      page.id,
      body.body,
      body.authorName || "손님",
      body.anchor || "",
    );
    return c.json({ comment }, 201);
  });
}

export function registerDocRoutes(app: Hono<AppEnv>): void {
  app.get("/docs", async (c) => {
    const store = new DocPageStore(c.env.DB);
    const trashed = c.req.query("trash") === "1";
    const q = c.req.query("q")?.trim();
    if (q && !trashed) return c.json({ pages: await store.search(q) });
    return c.json({ pages: await store.list(trashed) });
  });

  app.get("/docs/templates", async (c) => {
    const templates = await new DocTemplateStore(c.env.DB).list();
    return c.json({ templates });
  });

  app.post("/docs", async (c) => {
    const body = await c.req
      .json<{ title?: string; parentId?: string; templateId?: string }>()
      .catch(() => ({} as { title?: string; parentId?: string; templateId?: string }));
    const store = new DocPageStore(c.env.DB);
    const parentId = typeof body.parentId === "string" && body.parentId ? body.parentId : null;
    const page = await store.create(typeof body.title === "string" ? body.title : "", parentId);
    if (!page) return c.json({ error: "parent invalid" }, 400);
    if (body.templateId) {
      const tpl = await new DocTemplateStore(c.env.DB).get(body.templateId);
      if (tpl) {
        await store.updateMeta(page.id, {
          title: page.title || tpl.title,
          content: tpl.content,
          icon: tpl.icon,
        });
        const next = await store.get(page.id);
        if (next) return c.json({ page: next }, 201);
      }
    }
    return c.json({ page }, 201);
  });

  app.post("/docs/databases", async (c) => {
    const body = await c.req.json<{ title?: string }>().catch(() => ({ title: "" }));
    const database = await new DocDatabaseStore(c.env.DB).create(
      typeof body.title === "string" ? body.title : "",
    );
    return c.json({ database }, 201);
  });

  app.get("/docs/databases/:id", async (c) => {
    const database = await new DocDatabaseStore(c.env.DB).get(c.req.param("id"));
    if (!database) return c.json({ error: "Not found" }, 404);
    return c.json({ database });
  });

  app.patch("/docs/databases/:id", async (c) => {
    const body = await c.req
      .json<{ title?: string; properties?: unknown; views?: unknown }>()
      .catch(() => null);
    if (!body) return c.json({ error: "body required" }, 400);
    const properties =
      body.properties === undefined ? undefined : normalizeDocProperties(body.properties);
    if (body.properties !== undefined && !properties) {
      return c.json({ error: "properties invalid" }, 400);
    }
    const views = body.views === undefined ? undefined : normalizeDocViews(body.views);
    if (body.views !== undefined && !views) return c.json({ error: "views invalid" }, 400);
    const database = await new DocDatabaseStore(c.env.DB).updateMeta(c.req.param("id"), {
      title: typeof body.title === "string" ? body.title : undefined,
      properties: properties ?? undefined,
      views: views ?? undefined,
    });
    if (!database) return c.json({ error: "Not found" }, 404);
    return c.json({ database });
  });

  app.post("/docs/databases/:id/rows", async (c) => {
    const row = await new DocDatabaseStore(c.env.DB).addRow(c.req.param("id"));
    if (!row) return c.json({ error: "Not found" }, 404);
    return c.json({ row }, 201);
  });

  app.patch("/docs/databases/:id/rows/:rowId", async (c) => {
    const body = await c.req.json<{ cells?: unknown }>().catch(() => null);
    if (!body) return c.json({ error: "body required" }, 400);
    const store = new DocDatabaseStore(c.env.DB);
    const database = await store.get(c.req.param("id"));
    if (!database) return c.json({ error: "Not found" }, 404);
    const cells = normalizeDocCells(database.properties, body.cells);
    if (!cells) return c.json({ error: "cells invalid" }, 400);
    const row = await store.updateRow(c.req.param("id"), c.req.param("rowId"), cells);
    if (!row) return c.json({ error: "Not found" }, 404);
    return c.json({ row });
  });

  app.delete("/docs/databases/:id/rows/:rowId", async (c) => {
    const ok = await new DocDatabaseStore(c.env.DB).deleteRow(
      c.req.param("id"),
      c.req.param("rowId"),
    );
    if (!ok) return c.json({ error: "Not found" }, 404);
    return c.json({ ok: true });
  });

  app.get("/docs/:id/ws", async (c) => {
    if (c.req.header("Upgrade") !== "websocket") return c.text("Expected WebSocket", 426);
    if (!(await isOwner(c))) return c.text("Unauthorized", 401);
    const page = await new DocPageStore(c.env.DB).get(c.req.param("id"));
    if (!page || page.trashed) return c.text("Not found", 404);
    const name = encodeURIComponent(c.req.query("name") || "오너");
    const stub = await getDocStub(c.env, page.id);
    return stub.fetch(
      new Request(
        `https://do/doc?pageId=${encodeURIComponent(page.id)}&write=1&name=${name}`,
        { headers: { Upgrade: "websocket" } },
      ),
    );
  });

  app.get("/docs/:id", async (c) => {
    const page = await new DocPageStore(c.env.DB).get(c.req.param("id"));
    if (!page) return c.json({ error: "Not found" }, 404);
    const comments = await new DocCommentStore(c.env.DB).list(page.id);
    const history = await new DocPageStore(c.env.DB).listHistory(page.id);
    return c.json({ page, comments, history });
  });

  app.patch("/docs/:id", async (c) => {
    const body = await c.req
      .json<{
        title?: string;
        blocks?: unknown;
        content?: unknown;
        parentId?: string | null;
        icon?: string | null;
        coverUrl?: string | null;
        position?: number;
      }>()
      .catch(() => null);
    if (!body) return c.json({ error: "body required" }, 400);
    const store = new DocPageStore(c.env.DB);

    // Legacy textarea client
    if (body.blocks !== undefined && typeof body.title === "string") {
      const blocks = normalizeDocBlocks(body.blocks);
      if (!blocks) return c.json({ error: "blocks invalid" }, 400);
      const page = await store.update(c.req.param("id"), body.title, blocks);
      if (!page) return c.json({ error: "Not found" }, 404);
      return c.json({ page });
    }

    const parsedContent =
      body.content === undefined ? undefined : normalizeTipTapDoc(body.content);
    if (body.content !== undefined && !parsedContent) {
      return c.json({ error: "content invalid" }, 400);
    }
    const content = parsedContent ?? undefined;

    const page = await store.updateMeta(c.req.param("id"), {
      title: typeof body.title === "string" ? body.title : undefined,
      parentId: body.parentId,
      icon: body.icon,
      coverUrl: body.coverUrl,
      position: typeof body.position === "number" ? body.position : undefined,
      content,
    });
    if (!page) return c.json({ error: "Not found" }, 404);

    if (content) {
      await store.saveHistory(page.id, page.title, content);
      try {
        const stub = await getDocStub(c.env, page.id);
        await stub.fetch(`https://do/doc/snapshot?pageId=${encodeURIComponent(page.id)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contentJson: JSON.stringify(content) }),
        });
      } catch (err) {
        console.error("doc snapshot push failed", err);
      }
    }
    return c.json({ page });
  });

  app.get("/docs/:id/export", async (c) => {
    const page = await new DocPageStore(c.env.DB).get(c.req.param("id"));
    if (!page) return c.json({ error: "Not found" }, 404);
    const format = c.req.query("format") || "md";
    if (format === "json") {
      return c.json({ title: page.title, content: page.content });
    }
    const md = `# ${page.title || "제목 없음"}\n\n${tipTapDocToPlainText(page.content)}\n`;
    return c.text(md, 200, {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${page.id}.md"`,
    });
  });

  app.post("/docs/:id/history/:historyId/restore", async (c) => {
    const page = await new DocPageStore(c.env.DB).restoreHistory(
      c.req.param("id"),
      c.req.param("historyId"),
    );
    if (!page) return c.json({ error: "Not found" }, 404);
    return c.json({ page });
  });

  app.get("/docs/:id/comments", async (c) => {
    const comments = await new DocCommentStore(c.env.DB).list(c.req.param("id"));
    return c.json({ comments });
  });

  app.post("/docs/:id/comments", async (c) => {
    const body = await c.req
      .json<{ body?: string; authorName?: string; anchor?: string }>()
      .catch(() => null);
    if (!body?.body?.trim()) return c.json({ error: "body required" }, 400);
    const page = await new DocPageStore(c.env.DB).get(c.req.param("id"));
    if (!page) return c.json({ error: "Not found" }, 404);
    const comment = await new DocCommentStore(c.env.DB).add(
      page.id,
      body.body,
      body.authorName || "오너",
      body.anchor || "",
    );
    return c.json({ comment }, 201);
  });

  app.post("/docs/:id/comments/:commentId/resolve", async (c) => {
    const ok = await new DocCommentStore(c.env.DB).resolve(c.req.param("commentId"));
    if (!ok) return c.json({ error: "Not found" }, 404);
    return c.json({ ok: true });
  });

  app.post("/docs/:id/trash", async (c) => {
    const page = await new DocPageStore(c.env.DB).setTrashed(c.req.param("id"), true);
    if (!page) return c.json({ error: "Not found" }, 404);
    return c.json({ page });
  });

  app.post("/docs/:id/restore", async (c) => {
    const page = await new DocPageStore(c.env.DB).setTrashed(c.req.param("id"), false);
    if (!page) return c.json({ error: "Not found" }, 404);
    return c.json({ page });
  });

  app.post("/docs/:id/share", async (c) => {
    const body = await c.req.json<{ mode?: string }>().catch(() => ({ mode: "view" }));
    const mode = body.mode === "edit" ? "edit" : "view";
    const share = await new DocPageStore(c.env.DB).setShare(c.req.param("id"), true, mode);
    if (!share?.token) return c.json({ error: "Not found" }, 404);
    return c.json({ token: share.token, mode: share.mode });
  });

  app.delete("/docs/:id/share", async (c) => {
    const share = await new DocPageStore(c.env.DB).setShare(c.req.param("id"), false);
    if (!share) return c.json({ error: "Not found" }, 404);
    return c.json({ ok: true });
  });

  app.delete("/docs/:id", async (c) => {
    const ok = await new DocPageStore(c.env.DB).remove(c.req.param("id"));
    if (!ok) return c.json({ error: "Not found" }, 404);
    return c.json({ ok: true });
  });
}

async function walkContentForRefs(
  content: { content?: unknown[] } | null,
  childIds: Set<string>,
  databases: unknown[],
  dbStore: DocDatabaseStore,
) {
  const seenDb = new Set(databases.map((d) => (d as { id: string }).id));
  const walk = async (nodes: unknown[] | undefined) => {
    if (!nodes) return;
    for (const raw of nodes) {
      if (!raw || typeof raw !== "object") continue;
      const node = raw as { type?: string; attrs?: Record<string, string>; content?: unknown[] };
      if (node.type === "pageLink" && node.attrs?.pageId) childIds.add(node.attrs.pageId);
      if (node.type === "databaseBlock" && node.attrs?.databaseId && !seenDb.has(node.attrs.databaseId)) {
        const database = await dbStore.get(node.attrs.databaseId);
        if (database) {
          databases.push(database);
          seenDb.add(database.id);
        }
      }
      await walk(node.content);
    }
  };
  await walk(content?.content as unknown[] | undefined);
}
