-- TipTap/Yjs body snapshot alongside legacy blocks_json (migration source).
ALTER TABLE doc_pages ADD COLUMN yjs_state TEXT;
ALTER TABLE doc_pages ADD COLUMN content_json TEXT;
ALTER TABLE doc_pages ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE doc_pages ADD COLUMN icon TEXT;
ALTER TABLE doc_pages ADD COLUMN cover_url TEXT;
ALTER TABLE doc_pages ADD COLUMN position REAL NOT NULL DEFAULT 0;
