CREATE TABLE IF NOT EXISTS routines (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'My Routine',
  payload TEXT NOT NULL DEFAULT '{"days":[]}',
  updated_at TEXT
);