-- 004_theme_and_templates.sql
-- Per-admin UI appearance preferences (tied to Discord admin account)
-- and server-wide shared Discord Embed templates (WARNING, TIMEOUT).
-- Additive only: preserves all existing data intact.

ALTER TABLE administrators ADD COLUMN ui_preferences_json TEXT NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS embed_templates (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL,
  template_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  color_hex TEXT NOT NULL DEFAULT '#f59e0b',
  content_text TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  footer_text TEXT NOT NULL DEFAULT '',
  bot_name TEXT NOT NULL DEFAULT '',
  bot_avatar_url TEXT,
  image_url TEXT,
  thumbnail_url TEXT,
  fields_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(server_id, template_key)
);

CREATE INDEX IF NOT EXISTS idx_embed_templates_server
  ON embed_templates(server_id, template_key);
