-- 005_settings_admin_notify_welcome_embed.sql
-- Additive migration for:
-- 1. Administrator punishment DM notification log & idempotency
-- 2. Welcome Embed customization fields (title, description, color, image, thumbnail)
-- Preserves all existing data intact.

CREATE TABLE IF NOT EXISTS admin_punishment_notifications (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL UNIQUE,
  server_id TEXT NOT NULL,
  target_discord_user_id TEXT NOT NULL,
  target_username TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CLAIMED',
  recipients_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  errors_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_notify_server
  ON admin_punishment_notifications(server_id, created_at DESC);

ALTER TABLE welcome_configurations ADD COLUMN embed_title TEXT NOT NULL DEFAULT 'Welcome to [server]!';
ALTER TABLE welcome_configurations ADD COLUMN embed_description TEXT NOT NULL DEFAULT 'مرحباً بك [user] في سيرفر **[server]**! نتمنى لك وقتاً ممتعاً.';
ALTER TABLE welcome_configurations ADD COLUMN embed_color TEXT NOT NULL DEFAULT '#3b82f6';
ALTER TABLE welcome_configurations ADD COLUMN image_url TEXT;
ALTER TABLE welcome_configurations ADD COLUMN thumbnail_url TEXT;
