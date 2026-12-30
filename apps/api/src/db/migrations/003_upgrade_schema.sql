-- 003_upgrade_schema.sql
-- Additive schema upgrade for bot connection diagnostics, bilingual 14 official rules,
-- configurable punishment result GIF, and unified system language.
-- Preserves all existing moderation_cases, moderation_actions, and rules rows intact.

ALTER TABLE bot_configurations ADD COLUMN connection_state TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE bot_configurations ADD COLUMN disconnect_reason TEXT;
ALTER TABLE bot_configurations ADD COLUMN last_activity_at TEXT;
ALTER TABLE bot_configurations ADD COLUMN system_language TEXT NOT NULL DEFAULT 'ar';
ALTER TABLE bot_configurations ADD COLUMN result_gif_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bot_configurations ADD COLUMN result_gif_url TEXT;

ALTER TABLE rules ADD COLUMN name_ar TEXT NOT NULL DEFAULT '';
ALTER TABLE rules ADD COLUMN description_ar TEXT NOT NULL DEFAULT '';
ALTER TABLE rules ADD COLUMN reference_punishments_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE rules ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rules ADD COLUMN is_official_default INTEGER NOT NULL DEFAULT 0;
