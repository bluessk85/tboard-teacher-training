import { normalizeDocBlocks, type DocBlock } from "@shared/docBlocks";
import {
  blocksToTipTapDoc,
  emptyTipTapDoc,
  normalizeTipTapDoc,
  tipTapDocToPlainText,
  type TipTapDoc,
} from "@shared/docYjs";
import { nowIso, uid } from "@shared/utils";

export type DocShareMode = "view" | "edit";

export type DocPageSummary = {
  id: string;
  title: string;
  parentId: string | null;
  trashed: boolean;
  updatedAt: string;
  position: number;
  icon: string | null;
};

export type DocPage = DocPageSummary & {
  /** Legacy blocks — present until TipTap migrate completes. */
  blocks: DocBlock[];
  content: TipTapDoc;
  yjsState: string | null;
  createdAt: string;
  shareToken: string | null;
  shareMode: DocShareMode | null;
  coverUrl: string | null;
  schemaVersion: number;
};

type Row = {
  id: string;
  title: string;
  blocks_json: string;
  content_json: string | null;
  yjs_state: string | null;
  schema_version: number | null;
  parent_id: string | null;
  share_token: string | null;
  share_mode: string | null;
  icon: string | null;
  cover_url: string | null;
  position: number | null;
  trashed: number;
  created_at: string;
  updated_at: string;
};

const COLS = `id, title, blocks_json, content_json, yjs_state, schema_version, parent_id,
  share_token, share_mode, icon, cover_url, position, trashed, created_at, updated_at`;

function shareModeOf(row: Row): DocShareMode | null {
  return row.share_mode === "view" || row.share_mode === "edit" ? row.share_mode : null;
}

function summary(row: Row): DocPageSummary {
  return {
    id: row.id,
    title: row.title,
    parentId: row.parent_id,
    trashed: row.trashed === 1,
    updatedAt: row.updated_at,
    position: row.position ?? 0,
    icon: row.icon,
  };
}

function contentFromRow(row: Row): { content: TipTapDoc; blocks: DocBlock[] } {
  let content: TipTapDoc | null = null;
  if (row.content_json) {
    try {
      content = normalizeTipTapDoc(JSON.parse(row.content_json));
    } catch {
      content = null;
    }
  }
  let blocks: DocBlock[] = [{ id: "legacy", type: "paragraph", text: "" }];
  try {
    blocks = normalizeDocBlocks(JSON.parse(row.blocks_json)) ?? blocks;
  } catch {
    /* ignore */
  }
  if (content) return { content, blocks };
  if (blocks.length) return { content: blocksToTipTapDoc(blocks), blocks };
  return { content: emptyTipTapDoc(), blocks };
}

function pageFromRow(row: Row): DocPage {
  const { content, blocks } = contentFromRow(row);
  const mode = shareModeOf(row);
  return {
    ...summary(row),
    blocks,
    content,
    yjsState: row.yjs_state,
    createdAt: row.created_at,
    shareToken: mode ? row.share_token : null,
    shareMode: mode,
    coverUrl: row.cover_url,
    schemaVersion: row.schema_version ?? 0,
  };
}

export class DocPageStore {
  constructor(private db: D1Database) {}

  async list(trashed: boolean): Promise<DocPageSummary[]> {
    const { results } = await this.db
      .prepare(
        `SELECT ${COLS} FROM doc_pages WHERE trashed = ? ORDER BY position ASC, updated_at DESC`,
      )
      .bind(trashed ? 1 : 0)
      .all<Row>();
    return (results ?? []).map(summary);
  }

  async search(q: string): Promise<DocPageSummary[]> {
    const like = `%${q.trim().slice(0, 80)}%`;
    if (!q.trim()) return this.list(false);
    const { results } = await this.db
      .prepare(
        `SELECT p.id, p.title, p.blocks_json, p.content_json, p.yjs_state, p.schema_version,
                p.parent_id, p.share_token, p.share_mode, p.icon, p.cover_url, p.position,
                p.trashed, p.created_at, p.updated_at
         FROM doc_pages p
         LEFT JOIN doc_search s ON s.page_id = p.id
         WHERE p.trashed = 0 AND (p.title LIKE ? OR s.body LIKE ? OR s.title LIKE ?)
         ORDER BY p.updated_at DESC
         LIMIT 50`,
      )
      .bind(like, like, like)
      .all<Row>();
    return (results ?? []).map(summary);
  }

  async get(id: string): Promise<DocPage | null> {
    const row = await this.db
      .prepare(`SELECT ${COLS} FROM doc_pages WHERE id = ?`)
      .bind(id)
      .first<Row>();
    return row ? pageFromRow(row) : null;
  }

  async getByShareToken(token: string): Promise<DocPage | null> {
    const row = await this.db
      .prepare(
        `SELECT ${COLS} FROM doc_pages WHERE share_token = ? AND share_mode IN ('view','edit') AND trashed = 0`,
      )
      .bind(token)
      .first<Row>();
    return row ? pageFromRow(row) : null;
  }

  private async wouldCycle(id: string, parentId: string): Promise<boolean> {
    let cur: string | null = parentId;
    const seen = new Set<string>();
    while (cur) {
      if (cur === id) return true;
      if (seen.has(cur)) return true;
      seen.add(cur);
      const parentRow: { parent_id: string | null } | null = await this.db
        .prepare("SELECT parent_id FROM doc_pages WHERE id = ?")
        .bind(cur)
        .first<{ parent_id: string | null }>();
      cur = parentRow?.parent_id ?? null;
    }
    return false;
  }

  async create(title = "", parentId: string | null = null): Promise<DocPage | null> {
    if (parentId) {
      const parent = await this.get(parentId);
      if (!parent || parent.trashed) return null;
    }
    const now = nowIso();
    const content = emptyTipTapDoc();
    const blocks: DocBlock[] = [{ id: uid("blk"), type: "paragraph", text: "" }];
    const page: DocPage = {
      id: uid("doc"),
      title: title.slice(0, 200),
      parentId,
      trashed: false,
      blocks,
      content,
      yjsState: null,
      createdAt: now,
      updatedAt: now,
      shareToken: null,
      shareMode: null,
      coverUrl: null,
      icon: null,
      position: Date.now(),
      schemaVersion: 1,
    };
    await this.db
      .prepare(
        `INSERT INTO doc_pages
         (id, title, blocks_json, content_json, schema_version, parent_id, position, trashed, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, 0, ?, ?)`,
      )
      .bind(
        page.id,
        page.title,
        JSON.stringify(blocks),
        JSON.stringify(content),
        parentId,
        page.position,
        now,
        now,
      )
      .run();
    await this.upsertSearch(page.id, page.title, tipTapDocToPlainText(content));
    return page;
  }

  async updateMeta(
    id: string,
    patch: {
      title?: string;
      parentId?: string | null;
      icon?: string | null;
      coverUrl?: string | null;
      position?: number;
      content?: TipTapDoc;
    },
  ): Promise<DocPage | null> {
    const existing = await this.get(id);
    if (!existing || existing.trashed) return null;
    if (patch.parentId) {
      if (await this.wouldCycle(id, patch.parentId)) return null;
      const parent = await this.get(patch.parentId);
      if (!parent || parent.trashed) return null;
    }
    const now = nowIso();
    const title = patch.title !== undefined ? patch.title.slice(0, 200) : existing.title;
    const parentId = patch.parentId !== undefined ? patch.parentId : existing.parentId;
    const icon = patch.icon !== undefined ? patch.icon : existing.icon;
    const coverUrl = patch.coverUrl !== undefined ? patch.coverUrl : existing.coverUrl;
    const position = patch.position !== undefined ? patch.position : existing.position;
    const content = patch.content ?? existing.content;
    await this.db
      .prepare(
        `UPDATE doc_pages SET title = ?, parent_id = ?, icon = ?, cover_url = ?, position = ?,
         content_json = ?, schema_version = 1, updated_at = ? WHERE id = ?`,
      )
      .bind(
        title,
        parentId,
        icon,
        coverUrl,
        position,
        JSON.stringify(content),
        now,
        id,
      )
      .run();
    await this.upsertSearch(id, title, tipTapDocToPlainText(content));
    return {
      ...existing,
      title,
      parentId,
      icon,
      coverUrl,
      position,
      content,
      updatedAt: now,
      schemaVersion: 1,
    };
  }

  /** @deprecated Prefer updateMeta + Yjs. Kept for old clients. */
  async update(id: string, title: string, blocks: DocBlock[]): Promise<DocPage | null> {
    const content = blocksToTipTapDoc(blocks);
    const page = await this.updateMeta(id, { title, content });
    if (!page) return null;
    await this.db
      .prepare("UPDATE doc_pages SET blocks_json = ? WHERE id = ?")
      .bind(JSON.stringify(blocks), id)
      .run();
    return { ...page, blocks };
  }

  async setTrashed(id: string, trashed: boolean): Promise<DocPageSummary | null> {
    const existing = await this.get(id);
    if (!existing) return null;
    const now = nowIso();
    const ids = await this.collectDescendants(id);
    const placeholders = ids.map(() => "?").join(",");
    await this.db
      .prepare(`UPDATE doc_pages SET trashed = ?, updated_at = ? WHERE id IN (${placeholders})`)
      .bind(trashed ? 1 : 0, now, ...ids)
      .run();
    return { ...existing, trashed, updatedAt: now };
  }

  async setShare(
    id: string,
    on: boolean,
    mode: DocShareMode = "view",
  ): Promise<{ token: string | null; mode: DocShareMode | null } | null> {
    const existing = await this.get(id);
    if (!existing || existing.trashed) return null;
    const now = nowIso();
    if (!on) {
      await this.db
        .prepare(
          "UPDATE doc_pages SET share_token = NULL, share_mode = NULL, updated_at = ? WHERE id = ?",
        )
        .bind(now, id)
        .run();
      return { token: null, mode: null };
    }
    const token = existing.shareToken ?? uid("dsh");
    await this.db
      .prepare(
        "UPDATE doc_pages SET share_token = ?, share_mode = ?, updated_at = ? WHERE id = ?",
      )
      .bind(token, mode, now, id)
      .run();
    return { token, mode };
  }

  async remove(id: string): Promise<boolean> {
    const existing = await this.get(id);
    if (!existing?.trashed) return false;
    const ids = await this.collectDescendants(id);
    const placeholders = ids.map(() => "?").join(",");
    await this.db.prepare(`DELETE FROM doc_pages WHERE id IN (${placeholders})`).bind(...ids).run();
    return true;
  }

  async saveHistory(pageId: string, title: string, content: TipTapDoc): Promise<void> {
    const now = nowIso();
    await this.db
      .prepare(
        "INSERT INTO doc_history (id, page_id, title, content_json, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(uid("dh"), pageId, title.slice(0, 200), JSON.stringify(content), now)
      .run();
    // Keep last 20
    await this.db
      .prepare(
        `DELETE FROM doc_history WHERE page_id = ? AND id NOT IN (
           SELECT id FROM doc_history WHERE page_id = ? ORDER BY created_at DESC LIMIT 20
         )`,
      )
      .bind(pageId, pageId)
      .run();
  }

  async listHistory(pageId: string) {
    const { results } = await this.db
      .prepare(
        "SELECT id, title, content_json, created_at FROM doc_history WHERE page_id = ? ORDER BY created_at DESC LIMIT 20",
      )
      .bind(pageId)
      .all<{ id: string; title: string; content_json: string; created_at: string }>();
    return (results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      content: normalizeTipTapDoc(JSON.parse(row.content_json)) ?? emptyTipTapDoc(),
      createdAt: row.created_at,
    }));
  }

  async restoreHistory(pageId: string, historyId: string): Promise<DocPage | null> {
    const row = await this.db
      .prepare("SELECT title, content_json FROM doc_history WHERE id = ? AND page_id = ?")
      .bind(historyId, pageId)
      .first<{ title: string; content_json: string }>();
    if (!row) return null;
    const content = normalizeTipTapDoc(JSON.parse(row.content_json));
    if (!content) return null;
    return this.updateMeta(pageId, { title: row.title, content });
  }

  private async upsertSearch(pageId: string, title: string, body: string) {
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO doc_search (page_id, title, body, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(page_id) DO UPDATE SET title = excluded.title, body = excluded.body, updated_at = excluded.updated_at`,
      )
      .bind(pageId, title, body.slice(0, 20000), now)
      .run();
  }

  private async collectDescendants(rootId: string): Promise<string[]> {
    const all = await this.list(false);
    const trashed = await this.list(true);
    const map = new Map<string, string | null>();
    for (const p of [...all, ...trashed]) map.set(p.id, p.parentId);
    const out = [rootId];
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, parent] of map) {
        if (parent && out.includes(parent) && !out.includes(id)) {
          out.push(id);
          changed = true;
        }
      }
    }
    return out;
  }

  private async row(id: string): Promise<Row | null> {
    return this.db.prepare(`SELECT ${COLS} FROM doc_pages WHERE id = ?`).bind(id).first<Row>();
  }
}
