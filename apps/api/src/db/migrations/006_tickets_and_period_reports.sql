-- 006_tickets_and_period_reports.sql
-- Additive migration for:
-- 1. Discord Ticket Panel configuration (channel, message_id, custom_message)
-- 2. Weekly & Monthly report toggles + period_reports idempotent log table
-- Preserves all existing data intact.

CREATE TABLE IF NOT EXISTS ticket_panel_configs (
  server_id TEXT PRIMARY KEY,
  channel_id TEXT,
  message_id TEXT,
  custom_message TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE bot_configurations ADD COLUMN weekly_report_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bot_configurations ADD COLUMN monthly_report_enabled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS period_reports (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL,
  report_type TEXT NOT NULL,
  period_key TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  timezone TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  discord_channel_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'PENDING',
  delivery_error TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT,
  UNIQUE(server_id, report_type, period_key)
);

CREATE INDEX IF NOT EXISTS idx_period_reports_lookup
  ON period_reports(server_id, report_type, period_key);
