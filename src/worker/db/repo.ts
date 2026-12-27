import type {
  Board,
  BoardSnapshot,
  Comment,
  Connection,
  DashboardPayload,
  GuestRole,
  Post,
  ReactionSummary,
  Section,
  Shelf,
  Visibility,
  BoardFormat,
  BoardSettings,
  Attachment,
  PostPosition,
  PostStatus,
  PollDefinition,
  PollView,
  BoardPage,
  CanvasObject,
  CanvasObjectContent,
  CanvasObjectStyle,
  CanvasObjectType,
} from "@shared/types";
import { BOARD_FORMATS, POLL_ATTACHMENT_TYPE } from "@shared/types";
import { getBoardStarter } from "@shared/board-starters";
import { stripUnknownPostFields } from "@shared/customFields";
import { nowIso, parseJson, uid } from "@shared/utils";
import { asGuestRole, asVisibility, sectionsEnabledForFormat } from "@shared/boardAccess";
import { preparePostInsert } from "./postInsert";
import { seedBoardFromStarter as seedBoardFromStarterOp } from "./boardSeed";
import * as shelfOps from "./shelfOps";
import {
  buildPollView,
  extractPollDefinition,
  talliesFromVotes,
  validateVoteOptions,
} from "@shared/poll";
import {
  mapBoard,
  mapComment,
  mapConnection,
  mapPost,
  mapSection,
  mapBoardPage,
  mapCanvasObject,
  summarizeReactions,
  type BoardRow,
  type CommentRow,
  type ConnectionRow,
  type PostRow,
  type ReactionRow,
  type SectionRow,
  type BoardPageRow,
  type CanvasObjectRow,
} from "./mappers";

type PollVoteRow = {
  id: string;
  post_id: string;
  author_key: string;
  option_ids_json: string;
  created_at: string;
  updated_at: string;
};

type PollVoteRecord = {
  authorKey: string;
  optionIds: string[];
};

type PollMutationResult = {
  poll: PollView;
  tallies: Record<string, number>;
  voterCount: number;
};

function voteRecordsFromRows(rows: readonly PollVoteRow[]): PollVoteRecord[] {
  return rows.map((row) => ({
    authorKey: row.author_key,
    optionIds: parseJson<string[]>(row.option_ids_json, []),
  }));
}

/** Board authors only; skip empty keys/names. Guests never receive this map. */
function nameByAuthorKeyFromPosts(posts: readonly Post[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const post of posts) {
    const key = post.authorKey?.trim() ?? "";
    const name = post.authorName.trim();
    if (!key || !name) continue;
    if (!map.has(key)) map.set(key, name);
  }
  return map;
}

/** Merge a position patch. An empty `scheduledAt` removes the stored instant instead of leaving it. */
function mergePostPosition(current: PostPosition, patch: PostPosition): PostPosition {
  const merged: PostPosition = { ...current, ...patch };
  if ("scheduledAt" in patch && !patch.scheduledAt) delete merged.scheduledAt;
  return merged;
}

function viewerIsPollStaff(
  isOwner: boolean,
  viewerAuthorKey: string,
  postAuthorKey?: string | null,
): boolean {
  return isOwner || (Boolean(postAuthorKey) && postAuthorKey === viewerAuthorKey);
}

/** D1 rejects large `IN (?)` lists (`too many SQL variables`). */
const D1_IN_CHUNK = 80;

export class BoardRepo {
  constructor(private db: D1Database) {}

  private async queryByIds<T>(
    sqlWithIn: (placeholders: string) => string,
    ids: string[],
  ): Promise<T[]> {
    if (ids.length === 0) return [];
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += D1_IN_CHUNK) {
      const chunk = ids.slice(i, i + D1_IN_CHUNK);
      const placeholders = chunk.map(() => "?").join(",");
      const { results } = await this.db
        .prepare(sqlWithIn(placeholders))
        .bind(...chunk)
        .all<T>();
      if (results?.length) out.push(...results);
    }
    return out;
  }

  private async applyPositionBatch(stmts: D1PreparedStatement[]): Promise<void> {
    if (stmts.length) await this.db.batch(stmts);
  }

  async listBoards(): Promise<Board[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM boards ORDER BY position ASC, updated_at DESC")
      .all<BoardRow>();
    return (results || []).map(mapBoard);
  }

  async reorderBoards(ids: string[]): Promise<Board[]> {
    const ts = nowIso();
    const stmts = ids.map((id, index) =>
      this.db
        .prepare("UPDATE boards SET position = ?, updated_at = ? WHERE id = ?")
        .bind(index, ts, id),
    );
    if (stmts.length) await this.applyPositionBatch(stmts);
    return this.listBoards();
  }

  async reorderSections(boardId: string, ids: string[]): Promise<Section[]> {
    const stmts = ids.map((id, index) =>
      this.db.prepare("UPDATE sections SET position = ? WHERE id = ? AND board_id = ?").bind(index, id, boardId),
    );
    await this.applyPositionBatch(stmts);
    await this.touchBoard(boardId);
    return this.listSections(boardId);
  }

  async getBoardBySlug(slug: string): Promise<BoardRow | null> {
    return (
      (await this.db.prepare("SELECT * FROM boards WHERE slug = ?").bind(slug).first<BoardRow>()) ||
      null
    );
  }

  async getBoardById(id: string): Promise<BoardRow | null> {
    return (
      (await this.db.prepare("SELECT * FROM boards WHERE id = ?").bind(id).first<BoardRow>()) ||
      null
    );
  }

  async createBoard(input: {
    title: string;
    description?: string;
    format?: BoardFormat;
    visibility?: Visibility;
    guestRole?: GuestRole;
    guestPasswordHash?: string | null;
    slug: string;
    /** When set, format/settings/sections/posts come from the catalog (caller must validate id). */
    starterId?: string;
    nativeWhiteboard?: boolean;
  }): Promise<Board> {
    const starter = input.starterId ? getBoardStarter(input.starterId) : undefined;
    const id = uid("b");
    const ts = nowIso();
    const format = starter?.format || input.format || "wall";
    const maxPos =
      (
        await this.db
          .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM boards")
          .first<{ p: number }>()
      )?.p ?? 0;
    const settingsObj: BoardSettings = {
      sortBy: "manual",
      ...(starter?.settings ?? {}),
      ...(input.nativeWhiteboard ? {nativeWhiteboard:true} : {}),
    };
    const settings = JSON.stringify(settingsObj);
    const wallpaper = starter?.wallpaper || "";
    await this.db
      .prepare(
        `INSERT INTO boards (id, slug, title, description, format, wallpaper, settings_json, visibility, guest_password_hash, guest_role, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.slug,
        input.title,
        input.description || "",
        format,
        wallpaper,
        settings,
        asVisibility(input.visibility || "public"),
        input.guestPasswordHash ?? null,
        asGuestRole(input.guestRole || "writer"),
        maxPos,
        ts,
        ts,
      )
      .run();

    try {
      if (starter) {
        await seedBoardFromStarterOp(this.db, id, starter, (bid) => this.touchBoard(bid));
      } else {
        if (format === "columns") {
          await this.createSection(id, "Section 1", 0);
        }
        if (format === "rows") {
          await this.createSection(id, "행 1", 0);
        }
        if (format === "sandbox") {
          await this.createBoardPage(id, "01", 0);
        }
      }
    } catch (err) {
      // Best-effort rollback so a failed seed does not leave a partial public board.
      await this.deleteBoard(id).catch(() => {});
      throw err;
    }

    const row = await this.getBoardById(id);
    return mapBoard(row!);
  }

  async updateBoard(
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      format: BoardFormat;
      wallpaper: string;
      settings: BoardSettings;
      visibility: Visibility;
      guestRole: GuestRole;
      guestPasswordHash: string | null;
      slug: string;
    }>,
  ): Promise<Board | null> {
    const current = await this.getBoardById(id);
    if (!current) return null;
    const ts = nowIso();
    const title = patch.title ?? current.title;
    const description = patch.description ?? current.description;
    const format = patch.format ?? current.format;
    const wallpaper = patch.wallpaper ?? current.wallpaper;
    const settings =
      patch.settings !== undefined
        ? JSON.stringify(patch.settings)
        : current.settings_json;
    const visibility = asVisibility(patch.visibility ?? current.visibility);
    const guestRole = asGuestRole(patch.guestRole ?? current.guest_role);
    const guestPasswordHash =
      patch.guestPasswordHash !== undefined
        ? patch.guestPasswordHash
        : current.guest_password_hash;
    const slug = patch.slug ?? current.slug;

    await this.db
      .prepare(
        `UPDATE boards SET slug=?, title=?, description=?, format=?, wallpaper=?, settings_json=?,
         visibility=?, guest_password_hash=?, guest_role=?, updated_at=? WHERE id=?`,
      )
      .bind(
        slug,
        title,
        description,
        format,
        wallpaper,
        settings,
        visibility,
        guestPasswordHash,
        guestRole,
        ts,
        id,
      )
      .run();

    if (format === "columns") {
      const sections = await this.listSections(id);
      if (sections.length === 0) await this.createSection(id, "Section 1", 0);
    }
    if (format === "sandbox") {
      const pages = await this.listBoardPages(id);
      if (pages.length === 0) await this.createBoardPage(id, "01", 0);
    }

    // Keep posts visible after format / sections toggles:
    // assign orphan or dangling section_id posts to the first section when sections are on.
    const nextSettings =
      patch.settings !== undefined
        ? patch.settings
        : (JSON.parse(current.settings_json || "{}") as BoardSettings);
    const knownFormat = BOARD_FORMATS.find((f) => f.id === format)?.id;
    const sectionsOn = knownFormat
      ? sectionsEnabledForFormat(knownFormat, nextSettings.sectionsEnabled)
      : false;
    if (sectionsOn) {
      let sections = await this.listSections(id);
      if (sections.length === 0) {
        await this.createSection(id, format === "rows" ? "행 1" : "섹션 1", 0);
        sections = await this.listSections(id);
      }
      const first = sections[0];
      if (first) {
        await this.db
          .prepare(
            `UPDATE posts SET section_id = ?
             WHERE board_id = ?
               AND (
                 section_id IS NULL
                 OR section_id NOT IN (SELECT id FROM sections WHERE board_id = ?)
               )`,
          )
          .bind(first.id, id, id)
          .run();
      }
    }

    return mapBoard((await this.getBoardById(id))!);
  }

  async deleteBoard(id: string): Promise<void> {
    await this.db.prepare("DELETE FROM boards WHERE id = ?").bind(id).run();
  }

  async setBoardBookmark(id: string, bookmarked: boolean): Promise<Board | null> {
    const board = await this.getBoardById(id);
    if (!board) return null;
    const ts = nowIso();
    await this.db
      .prepare(
        `UPDATE boards SET bookmarked = ?, bookmarked_at = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(bookmarked ? 1 : 0, bookmarked ? ts : null, ts, id)
      .run();
    return mapBoard((await this.getBoardById(id))!);
  }

  async setDashboardHidden(id: string, hidden: boolean): Promise<boolean> {
    if (!(await this.getBoardById(id))) return false;
    if (hidden) {
      await this.db.prepare("INSERT OR IGNORE INTO dashboard_hidden_boards (board_id) SELECT id FROM boards WHERE id = ?").bind(id).run();
    } else {
      await this.db.prepare("DELETE FROM dashboard_hidden_boards WHERE board_id = ?").bind(id).run();
    }
    return true;
  }

  async getDashboard(): Promise<DashboardPayload> {
    const [boards, shelves, hidden] = await Promise.all([
      this.listBoards(), this.listShelves(),
      this.db.prepare("SELECT board_id FROM dashboard_hidden_boards").all<{ board_id: string }>(),
    ]);
    return { boards, shelves, hiddenBoardIds: hidden.results.map((row) => row.board_id) };
  }

  async listShelves(): Promise<Shelf[]> {
    return shelfOps.listShelves(this.db);
  }

  async createShelf(title: string): Promise<Shelf> {
    return shelfOps.createShelf(this.db, title);
  }

  async updateShelf(
    id: string,
    patch: { title?: string; position?: number },
  ): Promise<Shelf | null> {
    return shelfOps.updateShelf(this.db, id, patch);
  }

  async deleteShelf(id: string): Promise<boolean> {
    return shelfOps.deleteShelf(this.db, id);
  }

  async reorderShelves(ids: string[]): Promise<Shelf[]> {
    return shelfOps.reorderShelves(this.db, ids, (stmts) => this.applyPositionBatch(stmts));
  }

  async addBoardToShelf(shelfId: string, boardId: string): Promise<Shelf | null> {
    const board = await this.getBoardById(boardId);
    return shelfOps.addBoardToShelf(this.db, shelfId, boardId, Boolean(board));
  }

  async removeBoardFromShelf(shelfId: string, boardId: string): Promise<Shelf | null> {
    return shelfOps.removeBoardFromShelf(this.db, shelfId, boardId);
  }

  /** Remake: copy board + sections + posts + connections. Shares media keys; skips comments/reactions. */
  async cloneBoard(sourceId: string, slug: string): Promise<Board | null> {
    const source = await this.getBoardById(sourceId);
    if (!source) return null;

    const newId = uid("b");
    const ts = nowIso();
    const maxPos =
      (
        await this.db
          .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM boards")
          .first<{ p: number }>()
      )?.p ?? 0;
    const title = `${source.title} (복제)`;

    await this.db
      .prepare(
        `INSERT INTO boards (id, slug, title, description, format, wallpaper, settings_json, visibility, guest_password_hash, guest_role, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        newId,
        slug,
        title,
        source.description,
        source.format,
        source.wallpaper,
        source.settings_json,
        asVisibility(source.visibility),
        source.guest_password_hash,
        asGuestRole(source.guest_role),
        maxPos,
        ts,
        ts,
      )
      .run();

    const sections = await this.listSections(sourceId);
    const sectionMap = new Map<string, string>();
    const sectionStmts = sections.map((s) => {
      const sid = uid("s");
      sectionMap.set(s.id, sid);
      return this.db
        .prepare(
          "INSERT INTO sections (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(sid, newId, s.title, s.position, ts);
    });
    if (sectionStmts.length) await this.db.batch(sectionStmts);

    // Sandbox pages first so post.position.pageId and canvas page_id can remap.
    // Skips comments / reactions / poll votes (fresh board). Attachment media keys are shared (no R2 copy).
    const pages = await this.listBoardPages(sourceId);
    const pageMap = new Map<string, string>();
    const pageStmts = pages.map((pg) => {
      const pageId = uid("pg");
      pageMap.set(pg.id, pageId);
      return this.db
        .prepare(
          "INSERT INTO board_pages (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(pageId, newId, pg.title, pg.position, ts);
    });
    if (pageStmts.length) await this.db.batch(pageStmts);

    const posts = (await this.listPosts(sourceId, true)).filter((p) => p.status !== "draft");
    const postMap = new Map<string, string>();
    const postStmts = posts.map((p) => {
      const pid = uid("p");
      postMap.set(p.id, pid);
      const sectionId = p.sectionId ? sectionMap.get(p.sectionId) || null : null;
      const position: PostPosition = { ...(p.position || {}) };
      if (position.pageId) {
        const mapped = pageMap.get(position.pageId);
        if (mapped) position.pageId = mapped;
        else delete position.pageId;
      }
      return preparePostInsert(this.db, {
        id: pid,
        boardId: newId,
        sectionId,
        authorName: p.authorName,
        authorKey: p.authorKey || null,
        title: p.title,
        body: p.body,
        color: p.color,
        attachments: p.attachments || [],
        position,
        status: p.status === "draft" ? "draft" : p.status === "pending" ? "published" : p.status,
        fields: p.fields || {},
        createdAt: ts,
      });
    });
    if (postStmts.length) await this.db.batch(postStmts);

    const connections = await this.listConnections(sourceId);
    const connStmts = connections.flatMap((c) => {
      const from = postMap.get(c.fromPostId);
      const to = postMap.get(c.toPostId);
      if (!from || !to) return [];
      return [
        this.db
          .prepare(
            "INSERT INTO connections (id, board_id, from_post_id, to_post_id, created_at) VALUES (?, ?, ?, ?, ?)",
          )
          .bind(uid("n"), newId, from, to, ts),
      ];
    });
    if (connStmts.length) await this.db.batch(connStmts);

    const canvasObjects = await this.listCanvasObjects(sourceId);
    const objectMap = new Map<string, string>();
    for (const obj of canvasObjects) {
      objectMap.set(obj.id, uid("co"));
    }
    const canvasStmts = canvasObjects.flatMap((obj) => {
      const newPageId = pageMap.get(obj.pageId);
      const newObjId = objectMap.get(obj.id);
      if (!newPageId || !newObjId) return [];
      const content: CanvasObjectContent = { ...(obj.content || {}) };
      if (content.fromId) {
        const mapped = objectMap.get(content.fromId);
        if (mapped) content.fromId = mapped;
        else delete content.fromId;
      }
      if (content.toId) {
        const mapped = objectMap.get(content.toId);
        if (mapped) content.toId = mapped;
        else delete content.toId;
      }
      return [
        this.db
          .prepare(
            `INSERT INTO canvas_objects
             (id, board_id, page_id, type, x, y, w, h, z, style_json, content_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            newObjId,
            newId,
            newPageId,
            obj.type,
            obj.x,
            obj.y,
            obj.w,
            obj.h,
            obj.z,
            JSON.stringify(obj.style || {}),
            JSON.stringify(content),
            ts,
            ts,
          ),
      ];
    });
    if (canvasStmts.length) await this.db.batch(canvasStmts);

    return mapBoard((await this.getBoardById(newId))!);
  }

  async listSections(boardId: string): Promise<Section[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM sections WHERE board_id = ? ORDER BY position ASC")
      .bind(boardId)
      .all<SectionRow>();
    return (results || []).map(mapSection);
  }

  async createSection(boardId: string, title: string, position?: number): Promise<Section> {
    const id = uid("s");
    const ts = nowIso();
    const pos =
      position ??
      ((
        await this.db
          .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM sections WHERE board_id = ?")
          .bind(boardId)
          .first<{ p: number }>()
      )?.p ?? 0);
    await this.db
      .prepare(
        "INSERT INTO sections (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(id, boardId, title, pos, ts)
      .run();
    await this.touchBoard(boardId);
    return {
      id,
      boardId,
      title,
      position: pos,
      createdAt: ts,
    };
  }

  async updateSection(id: string, patch: { title?: string; position?: number }): Promise<Section | null> {
    const row = await this.db
      .prepare("SELECT * FROM sections WHERE id = ?")
      .bind(id)
      .first<SectionRow>();
    if (!row) return null;
    const title = patch.title ?? row.title;
    const position = patch.position ?? row.position;
    await this.db
      .prepare("UPDATE sections SET title = ?, position = ? WHERE id = ?")
      .bind(title, position, id)
      .run();
    await this.touchBoard(row.board_id);
    return mapSection({ ...row, title, position });
  }

  async deleteSection(id: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT * FROM sections WHERE id = ?")
      .bind(id)
      .first<SectionRow>();
    if (!row) return null;
    await this.db.prepare("UPDATE posts SET section_id = NULL WHERE section_id = ?").bind(id).run();
    await this.db.prepare("DELETE FROM sections WHERE id = ?").bind(id).run();
    await this.touchBoard(row.board_id);
    return row.board_id;
  }

  async listPosts(
    boardId: string,
    includePending: boolean,
    authorKey?: string,
    published?: Post[],
  ): Promise<Post[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM posts WHERE board_id = ? ORDER BY created_at DESC")
      .bind(boardId)
      .all<PostRow>();
    const all = (results || []).map((r) => mapPost(r));
    const now = Date.now();
    const out: Post[] = [];
    for (const p of all) {
      const due =
        p.status === "draft" &&
        Boolean(p.position?.scheduledAt) &&
        Date.parse(p.position.scheduledAt || "") <= now;
      if (due) {
        // Callers that cannot broadcast omit `published`, so a read does not publish.
        if (!published) {
          if (includePending || (authorKey && p.authorKey === authorKey)) out.push(p);
          continue;
        }
        // Empty scheduledAt is cleared in mergePostPosition; deleting the key would keep the old value.
        const rest: PostPosition = { ...p.position, scheduledAt: "" };
        const updated = await this.updatePost(p.id, { status: "published", position: rest });
        if (updated) {
          published.push(updated);
          out.push(updated);
        }
        continue;
      }
      if (p.status === "draft") {
        if (includePending || (authorKey && p.authorKey === authorKey)) out.push(p);
        continue;
      }
      if (p.status === "pending") {
        if (includePending) out.push(p);
        continue;
      }
      if (p.position?.hidden && !includePending) continue;
      out.push(p);
    }
    return out;
  }

  async searchPosts(opts: {
    query: string;
    boardId?: string;
    limit?: number;
  }): Promise<{ post: Post; boardId: string; boardSlug: string; boardTitle: string }[]> {
    const q = opts.query.trim();
    if (!q) return [];
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
    const like = `%${q.replace(/[%_]/g, "")}%`;
    const sql = opts.boardId
      ? `SELECT p.*, b.slug AS board_slug, b.title AS board_title
         FROM posts p JOIN boards b ON b.id = p.board_id
         WHERE p.board_id = ?
           AND (p.title LIKE ? OR p.body LIKE ? OR p.author_name LIKE ?)
         ORDER BY p.updated_at DESC LIMIT ?`
      : `SELECT p.*, b.slug AS board_slug, b.title AS board_title
         FROM posts p JOIN boards b ON b.id = p.board_id
         WHERE p.title LIKE ? OR p.body LIKE ? OR p.author_name LIKE ?
         ORDER BY p.updated_at DESC LIMIT ?`;
    const binds = opts.boardId
      ? [opts.boardId, like, like, like, limit]
      : [like, like, like, limit];
    const { results } = await this.db
      .prepare(sql)
      .bind(...binds)
      .all<
        PostRow & {
          board_slug: string;
          board_title: string;
        }
      >();
    return (results || []).map((r) => ({
      post: mapPost(r),
      boardId: r.board_id,
      boardSlug: r.board_slug,
      boardTitle: r.board_title,
    }));
  }

  async getPost(id: string): Promise<PostRow | null> {
    return (
      (await this.db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first<PostRow>()) || null
    );
  }

  async createPost(input: {
    boardId: string;
    sectionId?: string | null;
    authorName: string;
    authorKey?: string | null;
    title?: string;
    body?: string;
    color?: string;
    attachments?: Attachment[];
    position?: PostPosition;
    status?: PostStatus;
    fields?: Record<string, string | number | null>;
  }): Promise<Post> {
    const id = uid("p");
    const ts = nowIso();
    const position = input.position || { order: Date.now() };
    await preparePostInsert(this.db, {
      id,
      boardId: input.boardId,
      sectionId: input.sectionId,
      authorName: input.authorName,
      authorKey: input.authorKey,
      title: input.title,
      body: input.body,
      color: input.color,
      attachments: input.attachments,
      position,
      status: input.status,
      fields: input.fields,
      createdAt: ts,
    }).run();
    await this.touchBoard(input.boardId);
    return mapPost((await this.getPost(id))!);
  }

  async updatePost(
    id: string,
    patch: Partial<{
      sectionId: string | null;
      authorName: string;
      title: string;
      body: string;
      color: string;
      attachments: Attachment[];
      position: PostPosition;
      status: PostStatus;
      fields: Record<string, string | number | null>;
    }>,
  ): Promise<Post | null> {
    const current = await this.getPost(id);
    if (!current) return null;
    const ts = nowIso();
    const sectionId = patch.sectionId !== undefined ? patch.sectionId : current.section_id;
    const authorName = patch.authorName ?? current.author_name;
    const title = patch.title ?? current.title;
    const body = patch.body ?? current.body;
    const color = patch.color ?? current.color;
    const attachments =
      patch.attachments !== undefined
        ? JSON.stringify(patch.attachments)
        : current.attachment_keys_json;
    const position =
      patch.position !== undefined
        ? JSON.stringify(mergePostPosition(parseJson<PostPosition>(current.position_json, {}), patch.position))
        : current.position_json;
    const status = patch.status ?? current.status;
    const fieldsJson =
      patch.fields !== undefined
        ? JSON.stringify(patch.fields)
        : (current.fields_json ?? "{}");

    await this.db
      .prepare(
        `UPDATE posts SET section_id=?, author_name=?, title=?, body=?, color=?, attachment_keys_json=?,
         position_json=?, status=?, fields_json=?, updated_at=? WHERE id=?`,
      )
      .bind(
        sectionId,
        authorName,
        title,
        body,
        color,
        attachments,
        position,
        status,
        fieldsJson,
        ts,
        id,
      )
      .run();
    await this.touchBoard(current.board_id);
    return mapPost((await this.getPost(id))!);
  }

  async deletePost(id: string): Promise<string | null> {
    const current = await this.getPost(id);
    if (!current) return null;
    await this.db.prepare("DELETE FROM comments WHERE post_id = ?").bind(id).run();
    await this.db.prepare("DELETE FROM reactions WHERE post_id = ?").bind(id).run();
    await this.db.prepare("DELETE FROM poll_votes WHERE post_id = ?").bind(id).run();
    await this.db
      .prepare("DELETE FROM connections WHERE from_post_id = ? OR to_post_id = ?")
      .bind(id, id)
      .run();
    await this.db.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
    await this.touchBoard(current.board_id);
    return current.board_id;
  }

  async listComments(postIds: string[]): Promise<Comment[]> {
    const results = await this.queryByIds<CommentRow>(
      (placeholders) =>
        `SELECT * FROM comments WHERE post_id IN (${placeholders}) ORDER BY created_at ASC`,
      postIds,
    );
    return results.map(mapComment);
  }

  async createComment(postId: string, authorName: string, body: string): Promise<Comment> {
    const id = uid("c");
    const ts = nowIso();
    await this.db
      .prepare(
        "INSERT INTO comments (id, post_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(id, postId, authorName, body, ts)
      .run();
    const post = await this.getPost(postId);
    if (post) await this.touchBoard(post.board_id);
    return { id, postId, authorName, body, createdAt: ts };
  }

  async deleteComment(
    id: string,
  ): Promise<{
    postId: string;
    boardId: string;
    sectionId: string | null;
    postAuthorKey: string | null;
  } | null> {
    const row = await this.db
      .prepare("SELECT * FROM comments WHERE id = ?")
      .bind(id)
      .first<CommentRow>();
    if (!row) return null;
    const post = await this.getPost(row.post_id);
    await this.db.prepare("DELETE FROM comments WHERE id = ?").bind(id).run();
    if (post) await this.touchBoard(post.board_id);
    return {
      postId: row.post_id,
      boardId: post?.board_id || "",
      sectionId: post?.section_id ?? null,
      postAuthorKey: post?.author_key ?? null,
    };
  }

  async listReactions(postIds: string[]): Promise<ReactionRow[]> {
    return this.queryByIds<ReactionRow>(
      (placeholders) => `SELECT * FROM reactions WHERE post_id IN (${placeholders})`,
      postIds,
    );
  }

  async toggleReaction(
    postId: string,
    emoji: string,
    authorKey: string,
  ): Promise<ReactionSummary[]> {
    const existing = await this.db
      .prepare(
        "SELECT * FROM reactions WHERE post_id = ? AND emoji = ? AND author_key = ?",
      )
      .bind(postId, emoji, authorKey)
      .first<ReactionRow>();
    if (existing) {
      await this.db.prepare("DELETE FROM reactions WHERE id = ?").bind(existing.id).run();
    } else {
      await this.db
        .prepare(
          "INSERT INTO reactions (id, post_id, emoji, author_key, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(uid("r"), postId, emoji, authorKey, nowIso())
        .run();
    }
    const post = await this.getPost(postId);
    if (post) await this.touchBoard(post.board_id);
    const rows = await this.listReactions([postId]);
    return summarizeReactions(rows, authorKey);
  }

  async listPollVotes(postIds: string[]): Promise<PollVoteRow[]> {
    return this.queryByIds<PollVoteRow>(
      (placeholders) => `SELECT * FROM poll_votes WHERE post_id IN (${placeholders})`,
      postIds,
    );
  }

  async upsertPollVote(
    postId: string,
    authorKey: string,
    optionIds: string[],
    isOwner: boolean,
  ): Promise<PollMutationResult> {
    const current = await this.getPost(postId);
    if (!current) throw new Error("NO_POLL");
    const post = mapPost(current);
    const def = extractPollDefinition(post.attachments);
    if (!def) throw new Error("NO_POLL");
    if (def.closed === true) throw new Error("POLL_CLOSED");
    const err = validateVoteOptions(def, optionIds);
    if (err) throw new Error(err);

    const unique = [...new Set(optionIds)];
    const ts = nowIso();
    const existing = await this.db
      .prepare("SELECT * FROM poll_votes WHERE post_id = ? AND author_key = ?")
      .bind(postId, authorKey)
      .first<PollVoteRow>();

    if (existing) {
      await this.db
        .prepare(
          "UPDATE poll_votes SET option_ids_json = ?, updated_at = ? WHERE id = ?",
        )
        .bind(JSON.stringify(unique), ts, existing.id)
        .run();
    } else {
      await this.db
        .prepare(
          `INSERT INTO poll_votes (id, post_id, author_key, option_ids_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(uid("pv"), postId, authorKey, JSON.stringify(unique), ts, ts)
        .run();
    }

    await this.touchBoard(post.boardId);
    return this.pollMutationView({
      post,
      def,
      viewerAuthorKey: authorKey,
      isOwner,
    });
  }

  async revealPollResults(
    postId: string,
    viewerAuthorKey: string,
    isOwner: boolean,
  ): Promise<PollMutationResult | null> {
    const current = await this.getPost(postId);
    if (!current) return null;
    const post = mapPost(current);
    const def = extractPollDefinition(post.attachments);
    if (!def) throw new Error("NO_POLL");
    if (def.resultVisibility !== "author_reveal") throw new Error("REVEAL_NOT_REQUIRED");

    const attachments = post.attachments.map((attachment) =>
      attachment.type === POLL_ATTACHMENT_TYPE && attachment.poll
        ? {
            ...attachment,
            poll: {
              ...attachment.poll,
              resultsVisible: true,
            },
          }
        : attachment,
    );
    const updated = await this.updatePost(postId, { attachments });
    if (!updated) return null;

    const nextDef = extractPollDefinition(updated.attachments);
    if (!nextDef) throw new Error("NO_POLL");
    return this.pollMutationView({
      post: updated,
      def: nextDef,
      viewerAuthorKey,
      isOwner,
    });
  }

  async closePoll(
    postId: string,
    viewerAuthorKey: string,
    isOwner: boolean,
  ): Promise<PollMutationResult | null> {
    const current = await this.getPost(postId);
    if (!current) return null;
    const post = mapPost(current);
    const def = extractPollDefinition(post.attachments);
    if (!def) throw new Error("NO_POLL");
    if (!viewerIsPollStaff(isOwner, viewerAuthorKey, post.authorKey)) {
      throw new Error("NOT_AUTHOR");
    }
    if (def.closed === true) {
      return this.pollMutationView({
        post,
        def,
        viewerAuthorKey,
        isOwner,
      });
    }

    const attachments = post.attachments.map((attachment) =>
      attachment.type === POLL_ATTACHMENT_TYPE && attachment.poll
        ? {
            ...attachment,
            poll: {
              ...attachment.poll,
              closed: true,
              resultsVisible: true,
            },
          }
        : attachment,
    );
    const updated = await this.updatePost(postId, { attachments });
    if (!updated) return null;

    const nextDef = extractPollDefinition(updated.attachments);
    if (!nextDef) throw new Error("NO_POLL");
    return this.pollMutationView({
      post: updated,
      def: nextDef,
      viewerAuthorKey,
      isOwner,
    });
  }

  private async pollMutationView(input: {
    post: Post;
    def: PollDefinition;
    viewerAuthorKey: string;
    isOwner: boolean;
  }): Promise<PollMutationResult> {
    const votes = voteRecordsFromRows(await this.listPollVotes([input.post.id]));
    const staff = viewerIsPollStaff(
      input.isOwner,
      input.viewerAuthorKey,
      input.post.authorKey,
    );
    const nameByAuthorKey = staff
      ? nameByAuthorKeyFromPosts(await this.listPosts(input.post.boardId, input.isOwner))
      : undefined;
    const poll = buildPollView({
      def: input.def,
      votes,
      viewerAuthorKey: input.viewerAuthorKey,
      postAuthorKey: input.post.authorKey,
      isOwner: input.isOwner,
      nameByAuthorKey,
    });
    const { tallies, voterCount } = talliesFromVotes(input.def, votes);
    return { poll, tallies, voterCount };
  }

  private pollViewsForPosts(
    posts: Post[],
    voteRows: PollVoteRow[],
    authorKey: string,
    isOwner: boolean,
  ): Map<string, PollView> {
    const byPost = new Map<string, PollVoteRow[]>();
    for (const row of voteRows) {
      const list = byPost.get(row.post_id) || [];
      list.push(row);
      byPost.set(row.post_id, list);
    }
    const roster = nameByAuthorKeyFromPosts(posts);
    const out = new Map<string, PollView>();
    for (const post of posts) {
      const def = extractPollDefinition(post.attachments);
      if (!def) continue;
      const staff = viewerIsPollStaff(isOwner, authorKey, post.authorKey);
      const votes = voteRecordsFromRows(byPost.get(post.id) || []);
      out.set(
        post.id,
        buildPollView({
          def,
          votes,
          viewerAuthorKey: authorKey,
          postAuthorKey: post.authorKey,
          isOwner,
          nameByAuthorKey: staff ? roster : undefined,
        }),
      );
    }
    return out;
  }

  async listConnections(boardId: string): Promise<Connection[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM connections WHERE board_id = ?")
      .bind(boardId)
      .all<ConnectionRow>();
    return (results || []).map(mapConnection);
  }

  async createConnection(
    boardId: string,
    fromPostId: string,
    toPostId: string,
  ): Promise<Connection> {
    const id = uid("n");
    const ts = nowIso();
    await this.db
      .prepare(
        "INSERT INTO connections (id, board_id, from_post_id, to_post_id, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(id, boardId, fromPostId, toPostId, ts)
      .run();
    await this.touchBoard(boardId);
    return { id, boardId, fromPostId, toPostId, createdAt: ts };
  }

  async getConnection(id: string): Promise<ConnectionRow | null> {
    return (
      (await this.db.prepare("SELECT * FROM connections WHERE id = ?").bind(id).first<ConnectionRow>()) ||
      null
    );
  }

  async deleteConnection(id: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT * FROM connections WHERE id = ?")
      .bind(id)
      .first<ConnectionRow>();
    if (!row) return null;
    await this.db.prepare("DELETE FROM connections WHERE id = ?").bind(id).run();
    await this.touchBoard(row.board_id);
    return row.board_id;
  }

  async listBoardPages(boardId: string): Promise<BoardPage[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM board_pages WHERE board_id = ? ORDER BY position ASC, created_at ASC")
      .bind(boardId)
      .all<BoardPageRow>();
    return (results || []).map(mapBoardPage);
  }

  async createBoardPage(boardId: string, title: string, position?: number): Promise<BoardPage> {
    const id = uid("pg");
    const ts = nowIso();
    const pos =
      position ??
      (
        await this.db
          .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM board_pages WHERE board_id = ?")
          .bind(boardId)
          .first<{ p: number }>()
      )?.p ??
      0;
    await this.db
      .prepare(
        "INSERT INTO board_pages (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(id, boardId, title, pos, ts)
      .run();
    await this.touchBoard(boardId);
    return { id, boardId, title, position: pos, createdAt: ts };
  }

  async updateBoardPage(
    id: string,
    patch: Partial<{ title: string; position: number }>,
  ): Promise<BoardPage | null> {
    const row = await this.db
      .prepare("SELECT * FROM board_pages WHERE id = ?")
      .bind(id)
      .first<BoardPageRow>();
    if (!row) return null;
    const title = patch.title ?? row.title;
    const position = patch.position ?? row.position;
    await this.db
      .prepare("UPDATE board_pages SET title = ?, position = ? WHERE id = ?")
      .bind(title, position, id)
      .run();
    await this.touchBoard(row.board_id);
    return mapBoardPage({ ...row, title, position });
  }

  async deleteBoardPage(
    id: string,
  ): Promise<{ boardId: string; pageId: string; movedPosts: Post[] } | null> {
    const row = await this.db
      .prepare("SELECT * FROM board_pages WHERE id = ?")
      .bind(id)
      .first<BoardPageRow>();
    if (!row) return null;

    const pages = await this.listBoardPages(row.board_id);
    if (pages.length <= 1) return null; // keep at least one page
    const fallback = pages.find((p) => p.id !== id)?.id;
    if (!fallback) return null;

    // Reassign posts that lived on this page (avoid invisible orphans)
    const { results: postRows } = await this.db
      .prepare("SELECT * FROM posts WHERE board_id = ?")
      .bind(row.board_id)
      .all<PostRow>();
    const movedPosts: Post[] = [];
    for (const pr of postRows || []) {
      const pos = parseJson<PostPosition>(pr.position_json, {});
      if (pos.pageId !== id) continue;
      const updated = await this.updatePost(pr.id, {
        position: { ...pos, pageId: fallback },
      });
      if (updated) movedPosts.push(updated);
    }

    await this.db.prepare("DELETE FROM canvas_objects WHERE page_id = ?").bind(id).run();
    await this.db.prepare("DELETE FROM board_pages WHERE id = ?").bind(id).run();
    await this.touchBoard(row.board_id);
    return { boardId: row.board_id, pageId: id, movedPosts };
  }

  async reorderBoardPages(boardId: string, ids: string[]): Promise<BoardPage[]> {
    const stmts = ids.map((pageId, index) =>
      this.db
        .prepare("UPDATE board_pages SET position = ? WHERE id = ? AND board_id = ?")
        .bind(index, pageId, boardId),
    );
    await this.applyPositionBatch(stmts);
    await this.touchBoard(boardId);
    return this.listBoardPages(boardId);
  }

  async listCanvasObjects(boardId: string): Promise<CanvasObject[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM canvas_objects WHERE board_id = ? ORDER BY z ASC, created_at ASC")
      .bind(boardId)
      .all<CanvasObjectRow>();
    return (results || []).map(mapCanvasObject);
  }

  async createCanvasObject(input: {
    boardId: string;
    pageId: string;
    type: CanvasObjectType;
    x?: number;
    y?: number;
    w?: number | null;
    h?: number | null;
    z?: number;
    style?: CanvasObjectStyle;
    content?: CanvasObjectContent;
  }): Promise<CanvasObject> {
    const id = uid("co");
    const ts = nowIso();
    const z =
      input.z ??
      (
        await this.db
          .prepare("SELECT COALESCE(MAX(z), 0) + 1 AS z FROM canvas_objects WHERE page_id = ?")
          .bind(input.pageId)
          .first<{ z: number }>()
      )?.z ??
      1;
    await this.db
      .prepare(
        `INSERT INTO canvas_objects
         (id, board_id, page_id, type, x, y, w, h, z, style_json, content_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.boardId,
        input.pageId,
        input.type,
        input.x ?? 0,
        input.y ?? 0,
        input.w ?? null,
        input.h ?? null,
        z,
        JSON.stringify(input.style || {}),
        JSON.stringify(input.content || {}),
        ts,
        ts,
      )
      .run();
    await this.touchBoard(input.boardId);
    return {
      id,
      boardId: input.boardId,
      pageId: input.pageId,
      type: input.type,
      x: input.x ?? 0,
      y: input.y ?? 0,
      w: input.w ?? null,
      h: input.h ?? null,
      z,
      style: input.style || {},
      content: input.content || {},
      createdAt: ts,
      updatedAt: ts,
    };
  }

  async batchCreateCanvasObjects(
    boardId: string,
    pageId: string,
    items: Omit<Parameters<BoardRepo["createCanvasObject"]>[0], "boardId" | "pageId">[],
  ): Promise<CanvasObject[]> {
    const ts = nowIso();
    let baseZ =
      (
        await this.db
          .prepare("SELECT COALESCE(MAX(z), 0) AS z FROM canvas_objects WHERE page_id = ?")
          .bind(pageId)
          .first<{ z: number }>()
      )?.z ?? 0;
    const created: CanvasObject[] = [];
    const stmts = items.map((item, index) => {
      const id = uid("co");
      const z = item.z ?? baseZ + index + 1;
      const obj: CanvasObject = {
        id,
        boardId,
        pageId,
        type: item.type,
        x: item.x ?? 0,
        y: item.y ?? 0,
        w: item.w ?? null,
        h: item.h ?? null,
        z,
        style: item.style || {},
        content: item.content || {},
        createdAt: ts,
        updatedAt: ts,
      };
      created.push(obj);
      return this.db
        .prepare(
          `INSERT INTO canvas_objects
           (id, board_id, page_id, type, x, y, w, h, z, style_json, content_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          boardId,
          pageId,
          item.type,
          item.x ?? 0,
          item.y ?? 0,
          item.w ?? null,
          item.h ?? null,
          z,
          JSON.stringify(item.style || {}),
          JSON.stringify(item.content || {}),
          ts,
          ts,
        );
    });
    if (stmts.length) await this.db.batch(stmts);
    await this.touchBoard(boardId);
    return created;
  }

  async getCanvasObject(id: string): Promise<CanvasObject | null> {
    const row = await this.db
      .prepare("SELECT * FROM canvas_objects WHERE id = ?")
      .bind(id)
      .first<CanvasObjectRow>();
    return row ? mapCanvasObject(row) : null;
  }

  async updateCanvasObject(
    id: string,
    patch: Partial<{
      x: number;
      y: number;
      w: number | null;
      h: number | null;
      z: number;
      style: CanvasObjectStyle;
      content: CanvasObjectContent;
    }>,
  ): Promise<CanvasObject | null> {
    const row = await this.db
      .prepare("SELECT * FROM canvas_objects WHERE id = ?")
      .bind(id)
      .first<CanvasObjectRow>();
    if (!row) return null;
    const ts = nowIso();
    const style = patch.style !== undefined ? JSON.stringify(patch.style) : row.style_json;
    const content = patch.content !== undefined ? JSON.stringify(patch.content) : row.content_json;
    await this.db
      .prepare(
        `UPDATE canvas_objects SET x=?, y=?, w=?, h=?, z=?, style_json=?, content_json=?, updated_at=? WHERE id=?`,
      )
      .bind(
        patch.x ?? row.x,
        patch.y ?? row.y,
        patch.w !== undefined ? patch.w : row.w,
        patch.h !== undefined ? patch.h : row.h,
        patch.z ?? row.z,
        style,
        content,
        ts,
        id,
      )
      .run();
    await this.touchBoard(row.board_id);
    return mapCanvasObject({
      ...row,
      x: patch.x ?? row.x,
      y: patch.y ?? row.y,
      w: patch.w !== undefined ? patch.w : row.w,
      h: patch.h !== undefined ? patch.h : row.h,
      z: patch.z ?? row.z,
      style_json: style,
      content_json: content,
      updated_at: ts,
    });
  }

  async deleteCanvasObject(id: string): Promise<{ boardId: string; pageId: string } | null> {
    const row = await this.db
      .prepare("SELECT board_id, page_id FROM canvas_objects WHERE id = ?")
      .bind(id)
      .first<{ board_id: string; page_id: string }>();
    if (!row) return null;
    await this.db.prepare("DELETE FROM canvas_objects WHERE id = ?").bind(id).run();
    await this.touchBoard(row.board_id);
    return { boardId: row.board_id, pageId: row.page_id };
  }

  async getSnapshot(
    boardId: string,
    opts: {
      isOwner: boolean;
      authorKey: string;
      canWrite: boolean;
      canComment?: boolean;
      frozen?: boolean;
      /** When set, due drafts are published and the enriched posts are pushed here. */
      published?: Post[];
    },
  ): Promise<BoardSnapshot | null> {
    const row = await this.getBoardById(boardId);
    if (!row) return null;
    const board = mapBoard(row);
    const sections = await this.listSections(boardId);
    const posts = await this.listPosts(boardId, opts.isOwner, opts.authorKey, opts.published);
    const postIds = posts.map((p) => p.id);
    const comments = await this.listComments(postIds);
    const reactions = await this.listReactions(postIds);
    const pollVotes = await this.listPollVotes(postIds);
    const connections = await this.listConnections(boardId);
    const pages =
      board.format === "sandbox" ? await this.listBoardPages(boardId) : [];
    const canvasObjects =
      board.format === "sandbox" ? await this.listCanvasObjects(boardId) : [];

    const commentsByPost = new Map<string, Comment[]>();
    for (const c of comments) {
      const list = commentsByPost.get(c.postId) || [];
      list.push(c);
      commentsByPost.set(c.postId, list);
    }
    const reactionsByPost = new Map<string, ReactionRow[]>();
    for (const r of reactions) {
      const list = reactionsByPost.get(r.post_id) || [];
      list.push(r);
      reactionsByPost.set(r.post_id, list);
    }
    const pollByPost = this.pollViewsForPosts(
      posts,
      pollVotes,
      opts.authorKey,
      opts.isOwner,
    );

    const fieldDefs = board.settings.customFields;
    for (const post of posts) {
      post.comments = commentsByPost.get(post.id) || [];
      post.reactions = summarizeReactions(reactionsByPost.get(post.id) || [], opts.authorKey);
      const poll = pollByPost.get(post.id);
      if (poll) post.poll = poll;
      // Drop keys for deleted custom field defs (lazy strip on read).
      post.fields = stripUnknownPostFields(fieldDefs, post.fields);
    }

    const frozen =
      typeof opts.frozen === "boolean"
        ? opts.frozen
        : board.settings.frozen === true;
    const canComment =
      typeof opts.canComment === "boolean" ? opts.canComment : opts.isOwner || opts.canWrite;

    return {
      board,
      sections,
      posts,
      connections,
      pages,
      canvasObjects,
      canWrite: opts.canWrite,
      canComment,
      frozen,
      isOwner: opts.isOwner,
      shareMode: null,
    };
  }

  private async touchBoard(boardId: string): Promise<void> {
    await this.db
      .prepare("UPDATE boards SET updated_at = ? WHERE id = ?")
      .bind(nowIso(), boardId)
      .run();
  }
}
