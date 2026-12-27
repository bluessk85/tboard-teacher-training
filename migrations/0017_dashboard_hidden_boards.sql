-- Owner dashboard display preference only. Never changes the board's visibility,
-- guest access, URL, posts, bookmark, or shelf membership.
CREATE TABLE IF NOT EXISTS dashboard_hidden_boards (
  board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE
);
