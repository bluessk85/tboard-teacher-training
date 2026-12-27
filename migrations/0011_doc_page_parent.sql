-- One level of nested doc pages (slash "페이지" blocks).
ALTER TABLE doc_pages ADD COLUMN parent_id TEXT;

CREATE INDEX IF NOT EXISTS idx_doc_pages_parent ON doc_pages(parent_id, updated_at);
