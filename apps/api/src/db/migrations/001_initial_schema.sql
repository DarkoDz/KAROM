-- 001_initial_schema.sql
-- Relational schema for AI Discord League Moderation System

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discord_servers (
  id TEXT PRIMARY KEY,
  name TEXT,
  icon_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bot_configurations (
  server_id TEXT PRIMARY KEY REFERENCES discord_servers(id) ON DELETE CASCADE,
  guild_name TEXT,
  monitoring_enabled INTEGER NOT NULL DEFAULT 1,
  monitor_all_channels_except_excluded INTEGER NOT NULL DEFAULT 0,
  monitored_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  excluded_channel_ids_json TEXT NOT NULL DEFAULT '[]',
  mod_log_channel_id TEXT,
  daily_report_channel_id TEXT,
  immune_role_ids_json TEXT NOT NULL DEFAULT '[]',
  send_dm_on_punishment INTEGER NOT NULL DEFAULT 1,
  log_pending_reviews_to_mod_channel INTEGER NOT NULL DEFAULT 1,
  spam_protection_enabled INTEGER NOT NULL DEFAULT 1,
  spam_burst_threshold INTEGER NOT NULL DEFAULT 5,
  spam_window_seconds INTEGER NOT NULL DEFAULT 8,
  spam_duplicate_threshold INTEGER NOT NULL DEFAULT 3,
  auto_mod_mode TEXT NOT NULL DEFAULT 'review_required',
  daily_report_enabled INTEGER NOT NULL DEFAULT 1,
  daily_report_time TEXT NOT NULL DEFAULT '23:55',
  daily_report_timezone TEXT NOT NULL DEFAULT 'UTC',
  message_retention_days INTEGER NOT NULL DEFAULT 30,
  bot_online INTEGER NOT NULL DEFAULT 0,
  bot_latency_ms INTEGER,
  bot_username TEXT,
  last_heartbeat_at TEXT,
  guild_channels_json TEXT NOT NULL DEFAULT '[]',
  guild_roles_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_configurations (
  server_id TEXT PRIMARY KEY REFERENCES discord_servers(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'openai',
  model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
  custom_base_url TEXT,
  auto_action_min_confidence REAL NOT NULL DEFAULT 0.88,
  review_min_confidence REAL NOT NULL DEFAULT 0.55,
  auto_mod_mode TEXT NOT NULL DEFAULT 'review_required',
  context_window_size INTEGER NOT NULL DEFAULT 10,
  detection_language TEXT NOT NULL DEFAULT 'bilingual_ar_en',
  evaluation_scope TEXT NOT NULL DEFAULT 'all_messages',
  require_review_for_first_offense INTEGER NOT NULL DEFAULT 0,
  require_review_for_high_severity INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS punishment_policies (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_action_type TEXT NOT NULL,
  duration_minutes INTEGER,
  delete_message INTEGER NOT NULL DEFAULT 0,
  notify_user_dm INTEGER NOT NULL DEFAULT 1,
  auto_execute_eligible INTEGER NOT NULL DEFAULT 0,
  escalation_enabled INTEGER NOT NULL DEFAULT 0,
  escalation_window_hours INTEGER NOT NULL DEFAULT 168,
  escalation_steps_json TEXT NOT NULL DEFAULT '[]',
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_policies_server ON punishment_policies(server_id, archived_at);

CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  rule_code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  examples_violation_json TEXT NOT NULL DEFAULT '[]',
  examples_non_violation_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  severity TEXT NOT NULL DEFAULT 'MEDIUM',
  punishment_policy_id TEXT NOT NULL REFERENCES punishment_policies(id) ON DELETE RESTRICT,
  ai_instructions TEXT NOT NULL DEFAULT '',
  require_human_review INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(server_id, rule_code)
);

CREATE INDEX IF NOT EXISTS idx_rules_server_enabled ON rules(server_id, enabled, archived_at);

CREATE TABLE IF NOT EXISTS rule_versions (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  rule_code TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  edited_by_admin_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rule_versions_rule ON rule_versions(rule_id, version);

CREATE TABLE IF NOT EXISTS discord_users (
  id TEXT PRIMARY KEY, -- `${serverId}:${discordUserId}`
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  total_messages INTEGER NOT NULL DEFAULT 0,
  total_violations INTEGER NOT NULL DEFAULT 0,
  total_timeouts INTEGER NOT NULL DEFAULT 0,
  active_timeout_until TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(server_id, discord_user_id)
);

CREATE INDEX IF NOT EXISTS idx_discord_users_lookup ON discord_users(server_id, discord_user_id);

CREATE TABLE IF NOT EXISTS server_daily_metrics (
  id TEXT PRIMARY KEY, -- `${serverId}:${metricDate}`
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  metric_date TEXT NOT NULL, -- YYYY-MM-DD in server timezone
  messages_monitored INTEGER NOT NULL DEFAULT 0,
  violations_detected INTEGER NOT NULL DEFAULT 0,
  warnings_issued INTEGER NOT NULL DEFAULT 0,
  timeouts_issued INTEGER NOT NULL DEFAULT 0,
  reviews_queued INTEGER NOT NULL DEFAULT 0,
  false_positives INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(server_id, metric_date)
);

CREATE TABLE IF NOT EXISTS message_records (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  discord_message_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  content_excerpt TEXT NOT NULL,
  was_flagged INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_message_records_retention ON message_records(server_id, created_at);

CREATE TABLE IF NOT EXISTS administrators (
  id TEXT PRIMARY KEY,
  discord_user_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'MODERATOR',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  admin_id TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS moderation_cases (
  id TEXT PRIMARY KEY,
  case_number TEXT NOT NULL UNIQUE,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  discord_username TEXT NOT NULL,
  discord_display_name TEXT,
  channel_id TEXT NOT NULL,
  channel_name TEXT NOT NULL,
  message_id TEXT NOT NULL,
  original_message TEXT NOT NULL,
  context_snapshot_json TEXT NOT NULL DEFAULT '[]',
  evasion_signals_json TEXT,
  spam_signals_json TEXT,
  rule_id TEXT REFERENCES rules(id) ON DELETE SET NULL,
  rule_code_snapshot TEXT NOT NULL,
  rule_name_snapshot TEXT NOT NULL,
  rule_snapshot_json TEXT NOT NULL,
  punishment_policy_id TEXT REFERENCES punishment_policies(id) ON DELETE SET NULL,
  configured_punishment_snapshot_json TEXT NOT NULL,
  escalation_level INTEGER NOT NULL DEFAULT 1,
  recommended_action TEXT NOT NULL,
  recommended_duration_minutes INTEGER,
  action_taken TEXT NOT NULL,
  status TEXT NOT NULL,
  confidence_score REAL NOT NULL,
  ai_explanation TEXT NOT NULL,
  ai_provider TEXT NOT NULL,
  ai_model TEXT NOT NULL,
  detected_language TEXT NOT NULL DEFAULT 'unknown',
  requires_admin_approval INTEGER NOT NULL DEFAULT 0,
  reviewed_by_admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_note TEXT,
  retention_anonymized_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cases_server_created ON moderation_cases(server_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cases_status ON moderation_cases(server_id, status);
CREATE INDEX IF NOT EXISTS idx_cases_user ON moderation_cases(server_id, discord_user_id);
CREATE INDEX IF NOT EXISTS idx_cases_rule ON moderation_cases(server_id, rule_id);
CREATE INDEX IF NOT EXISTS idx_cases_channel ON moderation_cases(server_id, channel_id);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  duration_minutes INTEGER,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  discord_reference_id TEXT,
  executed_by_type TEXT NOT NULL,
  executed_by_admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  reversed_at TEXT,
  reversed_by_admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  reversal_reason TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_actions_case ON moderation_actions(case_id, created_at);
CREATE INDEX IF NOT EXISTS idx_actions_user ON moderation_actions(server_id, discord_user_id);

CREATE TABLE IF NOT EXISTS case_notes (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  admin_id TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  admin_username TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_case_notes_case ON case_notes(case_id, created_at);

CREATE TABLE IF NOT EXISTS daily_reports (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  report_date TEXT NOT NULL,
  timezone TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  discord_channel_id TEXT,
  discord_message_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'PENDING',
  delivery_error TEXT,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT,
  UNIQUE(server_id, report_date)
);

CREATE INDEX IF NOT EXISTS idx_reports_server_date ON daily_reports(server_id, report_date DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  server_id TEXT,
  admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  actor_username TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS bot_commands (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  command_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  result_json TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bot_commands_status ON bot_commands(server_id, status, created_at);
