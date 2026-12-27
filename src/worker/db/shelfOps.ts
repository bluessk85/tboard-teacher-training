/**
 * Dashboard shelves / shelf_boards D1 ops (extracted from BoardRepo).
 */

import type { Shelf } from "@shared/types";
import { nowIso, uid } from "@shared/utils";
import { mapShelf, type ShelfRow } from "./mappers";

export async function listShelves(db: D1Database): Promise<Shelf[]> {
  const { results } = await db
    .prepare("SELECT * FROM shelves ORDER BY position ASC, created_at ASC")
    .all<ShelfRow>();
  const shelves = results || [];
  if (!shelves.length) return [];

  const { results: links } = await db
    .prepare(
      "SELECT shelf_id, board_id FROM shelf_boards ORDER BY position ASC, board_id ASC",
    )
    .all<{ shelf_id: string; board_id: string }>();

  const byShelf = new Map<string, string[]>();
  for (const link of links || []) {
    const list = byShelf.get(link.shelf_id) || [];
    list.push(link.board_id);
    byShelf.set(link.shelf_id, list);
  }

  return shelves.map((row) => mapShelf(row, byShelf.get(row.id) || []));
}

export async function createShelf(db: D1Database, title: string): Promise<Shelf> {
  const id = uid("sh");
  const ts = nowIso();
  const maxPos =
    (
      await db
        .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM shelves")
        .first<{ p: number }>()
    )?.p ?? 0;
  await db
    .prepare(`INSERT INTO shelves (id, title, position, created_at) VALUES (?, ?, ?, ?)`)
    .bind(id, title.trim() || "새 선반", maxPos, ts)
    .run();
  return mapShelf(
    (await db.prepare("SELECT * FROM shelves WHERE id = ?").bind(id).first<ShelfRow>())!,
    [],
  );
}

export async function updateShelf(
  db: D1Database,
  id: string,
  patch: { title?: string; position?: number },
): Promise<Shelf | null> {
  const row = await db.prepare("SELECT * FROM shelves WHERE id = ?").bind(id).first<ShelfRow>();
  if (!row) return null;

  const title =
    typeof patch.title === "string" ? patch.title.trim() || row.title : row.title;
  const position =
    typeof patch.position === "number" && Number.isFinite(patch.position)
      ? patch.position
      : row.position;

  await db
    .prepare("UPDATE shelves SET title = ?, position = ? WHERE id = ?")
    .bind(title, position, id)
    .run();

  const shelves = await listShelves(db);
  return shelves.find((s) => s.id === id) || null;
}

export async function deleteShelf(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM shelves WHERE id = ?").bind(id).run();
  return (result.meta.changes || 0) > 0;
}

export async function reorderShelves(
  db: D1Database,
  ids: string[],
  applyBatch: (stmts: D1PreparedStatement[]) => Promise<void>,
): Promise<Shelf[]> {
  const stmts = ids.map((id, index) =>
    db.prepare("UPDATE shelves SET position = ? WHERE id = ?").bind(index, id),
  );
  await applyBatch(stmts);
  return listShelves(db);
}

export async function addBoardToShelf(
  db: D1Database,
  shelfId: string,
  boardId: string,
  boardExists: boolean,
): Promise<Shelf | null> {
  const shelf = await db
    .prepare("SELECT * FROM shelves WHERE id = ?")
    .bind(shelfId)
    .first<ShelfRow>();
  if (!shelf || !boardExists) return null;

  const maxPos =
    (
      await db
        .prepare(
          "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM shelf_boards WHERE shelf_id = ?",
        )
        .bind(shelfId)
        .first<{ p: number }>()
    )?.p ?? 0;

  await db
    .prepare(
      `INSERT INTO shelf_boards (shelf_id, board_id, position)
       VALUES (?, ?, ?)
       ON CONFLICT(shelf_id, board_id) DO NOTHING`,
    )
    .bind(shelfId, boardId, maxPos)
    .run();

  const shelves = await listShelves(db);
  return shelves.find((s) => s.id === shelfId) || null;
}

export async function removeBoardFromShelf(
  db: D1Database,
  shelfId: string,
  boardId: string,
): Promise<Shelf | null> {
  const shelf = await db
    .prepare("SELECT * FROM shelves WHERE id = ?")
    .bind(shelfId)
    .first<ShelfRow>();
  if (!shelf) return null;

  await db
    .prepare("DELETE FROM shelf_boards WHERE shelf_id = ? AND board_id = ?")
    .bind(shelfId, boardId)
    .run();

  const shelves = await listShelves(db);
  return shelves.find((s) => s.id === shelfId) || null;
}
