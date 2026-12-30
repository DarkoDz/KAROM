-- 002_phase2_schema.sql
-- Phase 2: AI Administrator Brain, Learning/Feedback, Multi-Server RBAC,
-- Welcome System, FAQ Assistant, Raid Detection, Support Tickets, Member Intelligence

-- Track prompt version and prompt-injection detections on moderation cases
ALTER TABLE moderation_cases ADD COLUMN prompt_version TEXT NOT NULL DEFAULT '1.0.0';
ALTER TABLE moderation_cases ADD COLUMN prompt_injection_detected INTEGER NOT NULL DEFAULT 0;

-- Multi-server administrator role memberships (strict per-server isolation)
CREATE TABLE IF NOT EXISTS admin_server_memberships (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(admin_id, server_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_memberships_server ON admin_server_memberships(server_id, admin_id);

-- Backfill memberships for existing admins on existing active servers
INSERT OR IGNORE INTO admin_server_memberships (id, admin_id, server_id, role)
SELECT lower(hex(randomblob(16))), a.id, s.id, a.role
FROM administrators a
CROSS JOIN discord_servers s;

-- AI Feedback & Learning Records (linked to original moderation case & prompt/model version)
CREATE TABLE IF NOT EXISTS ai_feedback (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  rule_id TEXT REFERENCES rules(id) ON DELETE SET NULL,
  rule_code_snapshot TEXT NOT NULL,
  admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  feedback_type TEXT NOT NULL, -- APPROVED | REJECTED | OVERRIDDEN | FALSE_POSITIVE | CONFIRMED_VIOLATION
  original_action TEXT NOT NULL,
  final_action TEXT NOT NULL,
  original_confidence REAL NOT NULL,
  ai_provider TEXT NOT NULL,
  ai_model TEXT NOT NULL,
  prompt_version TEXT NOT NULL DEFAULT '2.0.0',
  notes TEXT NOT NULL DEFAULT '',
  use_as_guidance INTEGER NOT NULL DEFAULT 1,
  message_excerpt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ai_feedback_server ON ai_feedback(server_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_feedback_rule ON ai_feedback(server_id, rule_id, use_as_guidance);

-- AI Administrator Chat Sessions & Messages
CREATE TABLE IF NOT EXISTS ai_chat_sessions (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  admin_id TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_owner ON ai_chat_sessions(server_id, admin_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  role TEXT NOT NULL, -- user | assistant
  content TEXT NOT NULL,
  tool_calls_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON ai_chat_messages(session_id, created_at ASC);

-- Welcome & Member Onboarding Configuration
CREATE TABLE IF NOT EXISTS welcome_configurations (
  server_id TEXT PRIMARY KEY REFERENCES discord_servers(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  channel_id TEXT,
  message_en TEXT NOT NULL DEFAULT 'Welcome {user} to {server}! Please read the server rules before jumping into matches.',
  message_ar TEXT NOT NULL DEFAULT 'مرحباً {user} في {server}! يرجى قراءة قوانين السيرفر قبل بدء المباريات.',
  send_dm INTEGER NOT NULL DEFAULT 0,
  auto_role_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Approved FAQ Entries for Automatic FAQ Assistant
CREATE TABLE IF NOT EXISTS faq_entries (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer_en TEXT NOT NULL,
  answer_ar TEXT NOT NULL DEFAULT '',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by_admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_faq_server_enabled ON faq_entries(server_id, enabled);

-- Raid Detection Configuration & Events
CREATE TABLE IF NOT EXISTS raid_configurations (
  server_id TEXT PRIMARY KEY REFERENCES discord_servers(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  join_threshold INTEGER NOT NULL DEFAULT 8,
  join_window_seconds INTEGER NOT NULL DEFAULT 30,
  activity_burst_threshold INTEGER NOT NULL DEFAULT 40,
  alert_channel_id TEXT,
  auto_alert_enabled INTEGER NOT NULL DEFAULT 1,
  lockdown_active INTEGER NOT NULL DEFAULT 0,
  lockdown_reason TEXT,
  lockdown_started_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS raid_events (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL, -- JOIN_BURST | ACTIVITY_BURST | LOCKDOWN_ENABLED | LOCKDOWN_DISABLED
  severity TEXT NOT NULL DEFAULT 'HIGH',
  member_count INTEGER NOT NULL DEFAULT 0,
  window_seconds INTEGER NOT NULL DEFAULT 30,
  details_json TEXT NOT NULL DEFAULT '{}',
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_raid_events_server ON raid_events(server_id, created_at DESC);

-- Support Tickets & Messages
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  discord_username TEXT NOT NULL,
  channel_id TEXT,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | IN_PROGRESS | WAITING_USER | CLOSED
  priority TEXT NOT NULL DEFAULT 'NORMAL', -- LOW | NORMAL | HIGH | URGENT
  summary TEXT NOT NULL DEFAULT '',
  suggested_reply TEXT NOT NULL DEFAULT '',
  claimed_by_admin_id TEXT REFERENCES administrators(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tickets_server ON support_tickets(server_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL, -- USER | ADMIN | AI
  author_id TEXT NOT NULL,
  author_username TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages(ticket_id, created_at ASC);

-- Member Intelligence: Username History & Admin Notes
CREATE TABLE IF NOT EXISTS member_username_history (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT,
  observed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_username_history_member ON member_username_history(server_id, discord_user_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS member_admin_notes (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES discord_servers(id) ON DELETE CASCADE,
  discord_user_id TEXT NOT NULL,
  admin_id TEXT NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
  admin_username TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_member_notes_member ON member_admin_notes(server_id, discord_user_id, created_at DESC);
