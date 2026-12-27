import { nowIso, uid } from "@shared/utils";

export type DocComment = {
  id: string;
  pageId: string;
  anchor: string;
  body: string;
  authorName: string;
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
};

type Row = {
  id: string;
  page_id: string;
  anchor: string;
  body: string;
  author_name: string;
  resolved: number;
  created_at: string;
  updated_at: string;
};

function map(row: Row): DocComment {
  return {
    id: row.id,
    pageId: row.page_id,
    anchor: row.anchor,
    body: row.body,
    authorName: row.author_name,
    resolved: row.resolved === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class DocCommentStore {
  constructor(private db: D1Database) {}

  async list(pageId: string): Promise<DocComment[]> {
    const { results } = await this.db
      .prepare(
        "SELECT * FROM doc_comments WHERE page_id = ? AND resolved = 0 ORDER BY created_at ASC",
      )
      .bind(pageId)
      .all<Row>();
    return (results ?? []).map(map);
  }

  async add(
    pageId: string,
    body: string,
    authorName: string,
    anchor = "",
  ): Promise<DocComment> {
    const now = nowIso();
    const row: DocComment = {
      id: uid("dcm"),
      pageId,
      anchor: anchor.slice(0, 200),
      body: body.slice(0, 4000),
      authorName: authorName.slice(0, 80) || "손님",
      resolved: false,
      createdAt: now,
      updatedAt: now,
    };
    await this.db
      .prepare(
        `INSERT INTO doc_comments (id, page_id, anchor, body, author_name, resolved, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(row.id, pageId, row.anchor, row.body, row.authorName, now, now)
      .run();
    return row;
  }

  async resolve(id: string): Promise<boolean> {
    const now = nowIso();
    const res = await this.db
      .prepare("UPDATE doc_comments SET resolved = 1, updated_at = ? WHERE id = ?")
      .bind(now, id)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }
}
