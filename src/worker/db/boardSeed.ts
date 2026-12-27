/**
 * Gallery starter seed (extracted from BoardRepo).
 */

import type { BoardStarter } from "@shared/board-starters";
import type { PostPosition } from "@shared/types";
import { nowIso, uid } from "@shared/utils";
import { preparePostInsert } from "./postInsert";

export async function seedBoardFromStarter(
  db: D1Database,
  boardId: string,
  starter: BoardStarter,
  touchBoard: (boardId: string) => Promise<void>,
): Promise<void> {
  const ts = nowIso();
  const stmts: D1PreparedStatement[] = [];
  const sectionIds: string[] = [];

  const sectionTitles = starter.sections?.length
    ? starter.sections
    : starter.format === "columns"
      ? ["Section 1"]
      : [];

  for (let i = 0; i < sectionTitles.length; i++) {
    const sid = uid("s");
    sectionIds.push(sid);
    stmts.push(
      db
        .prepare(
          "INSERT INTO sections (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(sid, boardId, sectionTitles[i]!, i, ts),
    );
  }

  let pageId: string | undefined;
  if (starter.format === "sandbox") {
    pageId = uid("pg");
    stmts.push(
      db
        .prepare(
          "INSERT INTO board_pages (id, board_id, title, position, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(pageId, boardId, "01", 0, ts),
    );
  }

  const posts = starter.posts ?? [];
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i]!;
    let sectionId: string | null = null;
    if (sectionIds.length) {
      const idx =
        typeof p.sectionIndex === "number" &&
        p.sectionIndex >= 0 &&
        p.sectionIndex < sectionIds.length
          ? p.sectionIndex
          : 0;
      sectionId = sectionIds[idx] ?? null;
    }
    const position: PostPosition = {
      order: i,
      ...(p.position ?? {}),
      ...(pageId ? { pageId } : {}),
    };
    stmts.push(
      preparePostInsert(db, {
        id: uid("p"),
        boardId,
        sectionId,
        authorName: p.authorName || "예시",
        title: p.title,
        body: p.body || "",
        color: p.color,
        position,
        createdAt: ts,
      }),
    );
  }

  if (stmts.length) await db.batch(stmts);
  await touchBoard(boardId);
}
