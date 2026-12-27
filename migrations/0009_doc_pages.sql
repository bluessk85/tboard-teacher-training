-- Owner document pages (Notion-style pages observed on the home screen).
CREATE TABLE IF NOT EXISTS doc_pages (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  blocks_json TEXT NOT NULL DEFAULT '[]',
  trashed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_pages_updated ON doc_pages(trashed, updated_at DESC);
