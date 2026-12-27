-- Board dashboard ordering (owner-only)
ALTER TABLE boards ADD COLUMN position REAL NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_boards_position ON boards(position ASC);
