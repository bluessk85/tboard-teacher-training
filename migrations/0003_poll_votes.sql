-- Poll votes (one row per author per post; definition lives on post attachments)
CREATE TABLE IF NOT EXISTS poll_votes (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  author_key TEXT NOT NULL,
  option_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(post_id, author_key),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_poll_votes_post ON poll_votes(post_id);
