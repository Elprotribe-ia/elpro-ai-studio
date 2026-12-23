PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS assistant_workspace_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, path)
);
CREATE INDEX IF NOT EXISTS idx_assistant_workspace_user_path
  ON assistant_workspace_files(user_id, path);
