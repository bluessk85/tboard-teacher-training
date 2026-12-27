/**
 * Single source of truth for posts INSERT SQL + binds.
 * Used by createPost, cloneBoard, and gallery seed.
 */

import type { Attachment, PostFields, PostPosition, PostStatus } from "@shared/types";

export const POST_INSERT_SQL = `INSERT INTO posts (
  id, board_id, section_id, author_name, author_key, title, body, color,
  attachment_keys_json, position_json, status, fields_json, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

export type PostInsertRow = {
  id: string;
  boardId: string;
  sectionId?: string | null;
  authorName: string;
  authorKey?: string | null;
  title?: string;
  body?: string;
  color?: string;
  attachments?: Attachment[] | string;
  position?: PostPosition | string;
  status?: PostStatus | string;
  fields?: PostFields | string;
  createdAt: string;
  updatedAt?: string;
};

/** Bind values for POST_INSERT_SQL (order must match columns). */
function postInsertBinds(row: PostInsertRow): unknown[] {
  const attachmentsJson =
    typeof row.attachments === "string"
      ? row.attachments
      : JSON.stringify(row.attachments || []);
  const positionJson =
    typeof row.position === "string"
      ? row.position
      : JSON.stringify(row.position || {});
  const fieldsJson =
    typeof row.fields === "string" ? row.fields : JSON.stringify(row.fields || {});
  const updatedAt = row.updatedAt ?? row.createdAt;

  return [
    row.id,
    row.boardId,
    row.sectionId ?? null,
    row.authorName,
    row.authorKey ?? null,
    row.title || "",
    row.body || "",
    row.color || "#fff8e7",
    attachmentsJson,
    positionJson,
    row.status || "published",
    fieldsJson,
    row.createdAt,
    updatedAt,
  ];
}

export function preparePostInsert(
  db: D1Database,
  row: PostInsertRow,
): D1PreparedStatement {
  return db.prepare(POST_INSERT_SQL).bind(...postInsertBinds(row));
}
