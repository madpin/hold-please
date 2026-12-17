-- Initial SQLite schema.
CREATE TABLE scenes (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  schema_v INTEGER NOT NULL,
  scene_json TEXT NOT NULL CHECK (length(scene_json) <= 8192),
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE llm_usage (day TEXT PRIMARY KEY, fallback_calls INTEGER NOT NULL DEFAULT 0);
CREATE TABLE migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL);
