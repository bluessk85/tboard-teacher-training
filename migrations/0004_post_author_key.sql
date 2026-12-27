-- Persist who created each post (cookie author key) for edit/move permissions.
ALTER TABLE posts ADD COLUMN author_key TEXT;
CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(board_id, author_key);
