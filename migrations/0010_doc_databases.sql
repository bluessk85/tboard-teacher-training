-- Inline Notion-style databases embedded in doc pages.
CREATE TABLE IF NOT EXISTS doc_databases (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  properties_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS doc_db_rows (
  id TEXT PRIMARY KEY,
  database_id TEXT NOT NULL,
  cells_json TEXT NOT NULL DEFAULT '{}',
  position REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (database_id) REFERENCES doc_databases(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_doc_db_rows_db ON doc_db_rows(database_id, position, created_at);
