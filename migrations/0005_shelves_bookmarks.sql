-- Dashboard favorites + named shelves (categories)
ALTER TABLE boards ADD COLUMN bookmarked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE boards ADD COLUMN bookmarked_at TEXT;

CREATE TABLE IF NOT EXISTS shelves (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  position REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shelves_position ON shelves(position);

CREATE TABLE IF NOT EXISTS shelf_boards (
  shelf_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  position REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (shelf_id, board_id),
  FOREIGN KEY (shelf_id) REFERENCES shelves(id) ON DELETE CASCADE,
  FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_shelf_boards_board ON shelf_boards(board_id);
CREATE INDEX IF NOT EXISTS idx_shelf_boards_shelf ON shelf_boards(shelf_id, position);
