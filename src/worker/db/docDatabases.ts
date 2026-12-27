import {
  defaultDocProperties,
  defaultDocViews,
  emptyDocRowCells,
  normalizeDocCells,
  normalizeDocProperties,
  normalizeDocViews,
  type DocCellValue,
  type DocDatabase,
  type DocDbRow,
  type DocDbView,
  type DocPropDef,
} from "@shared/docDatabase";
import { nowIso, uid } from "@shared/utils";

type DbRow = {
  id: string;
  title: string;
  properties_json: string;
  views_json?: string | null;
  created_at: string;
  updated_at: string;
};

type ItemRow = {
  id: string;
  database_id: string;
  cells_json: string;
  position: number;
  created_at: string;
  updated_at: string;
};

function propsFrom(row: DbRow): DocPropDef[] | null {
  try {
    return normalizeDocProperties(JSON.parse(row.properties_json));
  } catch {
    return null;
  }
}

export class DocDatabaseStore {
  constructor(private db: D1Database) {}

  async get(id: string): Promise<DocDatabase | null> {
    const row = await this.db
      .prepare(
        "SELECT id, title, properties_json, views_json, created_at, updated_at FROM doc_databases WHERE id = ?",
      )
      .bind(id)
      .first<DbRow>();
    if (!row) return null;
    const properties = propsFrom(row);
    if (!properties) return null;
    let views: DocDbView[] = defaultDocViews();
    if (row.views_json) {
      try {
        views = normalizeDocViews(JSON.parse(row.views_json)) ?? defaultDocViews();
      } catch {
        views = defaultDocViews();
      }
    }
    const { results } = await this.db
      .prepare(
        "SELECT id, database_id, cells_json, position, created_at, updated_at FROM doc_db_rows WHERE database_id = ? ORDER BY position ASC, created_at ASC",
      )
      .bind(id)
      .all<ItemRow>();
    const rows: DocDbRow[] = [];
    for (const item of results ?? []) {
      let cells: Record<string, DocCellValue>;
      try {
        const parsed = normalizeDocCells(properties, JSON.parse(item.cells_json));
        if (!parsed) continue;
        cells = parsed;
      } catch {
        continue;
      }
      rows.push({ id: item.id, cells, position: item.position });
    }
    return {
      id: row.id,
      title: row.title,
      properties,
      rows,
      views,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async create(title = ""): Promise<DocDatabase> {
    const now = nowIso();
    const properties = defaultDocProperties();
    const id = uid("ddb");
    await this.db
      .prepare(
        "INSERT INTO doc_databases (id, title, properties_json, views_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        id,
        title.slice(0, 200) || "데이터베이스",
        JSON.stringify(properties),
        JSON.stringify(defaultDocViews()),
        now,
        now,
      )
      .run();
    const first = await this.addRow(id);
    const database = await this.get(id);
    if (!database || !first) throw new Error("database create failed");
    return database;
  }

  async updateMeta(
    id: string,
    patch: { title?: string; properties?: DocPropDef[]; views?: DocDbView[] },
  ): Promise<DocDatabase | null> {
    const existing = await this.get(id);
    if (!existing) return null;
    const title = patch.title !== undefined ? patch.title.slice(0, 200) : existing.title;
    const properties = patch.properties ?? existing.properties;
    const views = patch.views ?? existing.views;
    const now = nowIso();
    await this.db
      .prepare(
        "UPDATE doc_databases SET title = ?, properties_json = ?, views_json = ?, updated_at = ? WHERE id = ?",
      )
      .bind(title, JSON.stringify(properties), JSON.stringify(views), now, id)
      .run();
    return this.get(id);
  }

  async addRow(databaseId: string): Promise<DocDbRow | null> {
    const existing = await this.get(databaseId);
    if (!existing) return null;
    const now = nowIso();
    const position =
      existing.rows.reduce((max, row) => Math.max(max, row.position), -1) + 1;
    const row: DocDbRow = {
      id: uid("ddr"),
      cells: emptyDocRowCells(existing.properties),
      position,
    };
    await this.db
      .prepare(
        "INSERT INTO doc_db_rows (id, database_id, cells_json, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(row.id, databaseId, JSON.stringify(row.cells), position, now, now)
      .run();
    await this.db
      .prepare("UPDATE doc_databases SET updated_at = ? WHERE id = ?")
      .bind(now, databaseId)
      .run();
    return row;
  }

  async updateRow(
    databaseId: string,
    rowId: string,
    cells: Record<string, DocCellValue>,
  ): Promise<DocDbRow | null> {
    const existing = await this.get(databaseId);
    if (!existing) return null;
    const row = existing.rows.find((item) => item.id === rowId);
    if (!row) return null;
    const normalized = normalizeDocCells(existing.properties, cells);
    if (!normalized) return null;
    const now = nowIso();
    await this.db
      .prepare("UPDATE doc_db_rows SET cells_json = ?, updated_at = ? WHERE id = ? AND database_id = ?")
      .bind(JSON.stringify(normalized), now, rowId, databaseId)
      .run();
    await this.db
      .prepare("UPDATE doc_databases SET updated_at = ? WHERE id = ?")
      .bind(now, databaseId)
      .run();
    return { ...row, cells: normalized };
  }

  async deleteRow(databaseId: string, rowId: string): Promise<boolean> {
    const existing = await this.get(databaseId);
    if (!existing || existing.rows.length <= 1) return false;
    if (!existing.rows.some((row) => row.id === rowId)) return false;
    await this.db
      .prepare("DELETE FROM doc_db_rows WHERE id = ? AND database_id = ?")
      .bind(rowId, databaseId)
      .run();
    await this.db
      .prepare("UPDATE doc_databases SET updated_at = ? WHERE id = ?")
      .bind(nowIso(), databaseId)
      .run();
    return true;
  }
}
