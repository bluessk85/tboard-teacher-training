import type {
  Attachment,
  Board,
  BoardSettings,
  Comment,
  Connection,
  Post,
  PostFields,
  PostPosition,
  PostStatus,
  ReactionSummary,
  Section,
  Shelf,
  BoardFormat,
  CanvasObject,
  CanvasObjectContent,
  CanvasObjectStyle,
  BoardPage,
} from "@shared/types";
import { asGuestRole, asVisibility } from "@shared/boardAccess";
import { parseJson } from "@shared/utils";

export interface BoardRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  format: string;
  wallpaper: string;
  settings_json: string;
  visibility: string;
  guest_password_hash: string | null;
  guest_role: string;
  position?: number;
  bookmarked?: number | null;
  bookmarked_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SectionRow {
  id: string;
  board_id: string;
  title: string;
  position: number;
  created_at: string;
}

export interface PostRow {
  id: string;
  board_id: string;
  section_id: string | null;
  author_name: string;
  author_key?: string | null;
  title: string;
  body: string;
  color: string;
  attachment_keys_json: string;
  position_json: string;
  status: string;
  /** Custom field values JSON; default '{}' after migration 0008 */
  fields_json?: string;
  created_at: string;
  updated_at: string;
}

export interface CommentRow {
  id: string;
  post_id: string;
  author_name: string;
  body: string;
  created_at: string;
}

export interface ReactionRow {
  id: string;
  post_id: string;
  emoji: string;
  author_key: string;
  created_at: string;
}

export interface ConnectionRow {
  id: string;
  board_id: string;
  from_post_id: string;
  to_post_id: string;
  created_at: string;
}

export interface BoardPageRow {
  id: string;
  board_id: string;
  title: string;
  position: number;
  created_at: string;
}

export interface CanvasObjectRow {
  id: string;
  board_id: string;
  page_id: string;
  type: string;
  x: number;
  y: number;
  w: number | null;
  h: number | null;
  z: number;
  style_json: string;
  content_json: string;
  created_at: string;
  updated_at: string;
}

export function mapBoard(row: BoardRow): Board {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    format: row.format as BoardFormat,
    wallpaper: row.wallpaper,
    settings: parseJson<BoardSettings>(row.settings_json, {}),
    visibility: asVisibility(row.visibility),
    guestRole: asGuestRole(row.guest_role),
    hasGuestPassword: Boolean(row.guest_password_hash),
    position: row.position ?? 0,
    bookmarked: Boolean(row.bookmarked),
    bookmarkedAt: row.bookmarked_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ShelfRow {
  id: string;
  title: string;
  position: number;
  created_at: string;
}

export function mapShelf(row: ShelfRow, boardIds: string[] = []): Shelf {
  return {
    id: row.id,
    title: row.title,
    position: row.position,
    createdAt: row.created_at,
    boardIds,
  };
}

export function mapSection(row: SectionRow): Section {
  return {
    id: row.id,
    boardId: row.board_id,
    title: row.title,
    position: row.position,
    createdAt: row.created_at,
  };
}

export function mapPost(row: PostRow, mediaBase = "/api/media"): Post {
  const attachments = parseJson<Attachment[]>(row.attachment_keys_json, []).map((a) => {
    if (a.type === "application/x-link-preview") {
      return {
        ...a,
        url: a.url || a.preview?.url || "",
      };
    }
    if (a.type === "application/x-poll") {
      return { ...a, url: undefined };
    }
    return {
      ...a,
      url: a.url || `${mediaBase}/${encodeURIComponent(a.key)}`,
    };
  });
  const fields = parseJson<PostFields>(row.fields_json ?? "{}", {});
  return {
    id: row.id,
    boardId: row.board_id,
    sectionId: row.section_id,
    authorName: row.author_name,
    authorKey: row.author_key ?? null,
    title: row.title,
    body: row.body,
    color: row.color,
    attachments,
    position: parseJson<PostPosition>(row.position_json, {}),
    status: row.status as PostStatus,
    fields,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapComment(row: CommentRow): Comment {
  return {
    id: row.id,
    postId: row.post_id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
  };
}

export function mapConnection(row: ConnectionRow): Connection {
  return {
    id: row.id,
    boardId: row.board_id,
    fromPostId: row.from_post_id,
    toPostId: row.to_post_id,
    createdAt: row.created_at,
  };
}

export function mapBoardPage(row: BoardPageRow): BoardPage {
  return {
    id: row.id,
    boardId: row.board_id,
    title: row.title,
    position: row.position,
    createdAt: row.created_at,
  };
}

export function mapCanvasObject(row: CanvasObjectRow): CanvasObject {
  return {
    id: row.id,
    boardId: row.board_id,
    pageId: row.page_id,
    type: row.type as CanvasObject["type"],
    x: row.x,
    y: row.y,
    w: row.w,
    h: row.h,
    z: row.z,
    style: parseJson<CanvasObjectStyle>(row.style_json, {}),
    content: parseJson<CanvasObjectContent>(row.content_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function summarizeReactions(
  rows: ReactionRow[],
  authorKey?: string,
): ReactionSummary[] {
  const map = new Map<string, ReactionSummary>();
  for (const row of rows) {
    const cur = map.get(row.emoji) || { emoji: row.emoji, count: 0, reacted: false };
    cur.count += 1;
    if (authorKey && row.author_key === authorKey) cur.reacted = true;
    map.set(row.emoji, cur);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
