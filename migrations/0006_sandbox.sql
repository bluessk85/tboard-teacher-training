-- Sandbox / whiteboard: pages + canvas objects
CREATE TABLE IF NOT EXISTS board_pages (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  position REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_board_pages_board ON board_pages(board_id, position);

CREATE TABLE IF NOT EXISTS canvas_objects (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  type TEXT NOT NULL,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  w REAL,
  h REAL,
  z REAL NOT NULL DEFAULT 0,
  style_json TEXT NOT NULL DEFAULT '{}',
  content_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE,
  FOREIGN KEY (page_id) REFERENCES board_pages(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_canvas_objects_board_page ON canvas_objects(board_id, page_id, z);
