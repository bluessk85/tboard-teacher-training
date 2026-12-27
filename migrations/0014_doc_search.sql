CREATE TABLE IF NOT EXISTS doc_search (
  page_id TEXT PRIMARY KEY REFERENCES doc_pages(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_search_title ON doc_search(title);
