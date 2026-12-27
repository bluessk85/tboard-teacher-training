CREATE TABLE IF NOT EXISTS doc_comments (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES doc_pages(id) ON DELETE CASCADE,
  anchor TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  author_name TEXT NOT NULL DEFAULT '',
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_comments_page ON doc_comments(page_id, created_at);

CREATE TABLE IF NOT EXISTS doc_history (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES doc_pages(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_history_page ON doc_history(page_id, created_at DESC);

CREATE TABLE IF NOT EXISTS doc_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  icon TEXT,
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
