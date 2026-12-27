-- Owner view-link for a doc page. NULL token = sharing off.
ALTER TABLE doc_pages ADD COLUMN share_token TEXT;
ALTER TABLE doc_pages ADD COLUMN share_mode TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_pages_share_token
  ON doc_pages(share_token)
  WHERE share_token IS NOT NULL;
