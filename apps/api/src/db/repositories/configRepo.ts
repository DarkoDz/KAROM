import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AiConfiguration,
  AiProvider,
  BotConfiguration,
  BotConnectionState,
  DiscordChannelInfo,
  DiscordRoleInfo,
  EmbedTemplate,
  EmbedTemplateField,
  EmbedTemplateKey,
  SystemLanguage,
} from '@league-mod/shared';
import { resolveBotConnectionStatus } from '../../utils/botHeartbeat.js';

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class ConfigRepository {
  constructor(private readonly db: DatabaseSync) {}

  public getPrimaryServerId(fallback = 'default-league'): string {
    const row = this.db
      .prepare('SELECT id FROM discord_servers WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1')
      .get() as { id: string } | undefined;
    return row?.id ?? fallback;
  }

  public switchActiveServerId(oldServerId: string, newServerId: string, guildName?: string | null): void {
    const existingNew = this.db
      .prepare('SELECT id FROM discord_servers WHERE id = ?')
      .get(newServerId);
    if (!existingNew) {
      this.db
        .prepare('INSERT INTO discord_servers (id, name, is_active) VALUES (?, ?, 1)')
        .run(newServerId, guildName ?? 'Roblox League Server');
      this.db.prepare('INSERT OR IGNORE INTO bot_configurations (server_id) VALUES (?)').run(newServerId);
      this.db.prepare('INSERT OR IGNORE INTO ai_configurations (server_id) VALUES (?)').run(newServerId);
    }
    this.db.prepare('UPDATE discord_servers SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END').run(newServerId);
  }

  public getBotConfig(serverId: string): BotConfiguration | null {
    const row = this.db
      .prepare('SELECT * FROM bot_configurations WHERE server_id = ?')
      .get(serverId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const resolved = resolveBotConnectionStatus({
      botOnline: Boolean(row.bot_online),
      connectionState: (row.connection_state as BotConnectionState | null) ?? null,
      lastHeartbeatAt: (row.last_heartbeat_at as string | null) ?? null,
      disconnectReason: (row.disconnect_reason as string | null) ?? null,
    });

    return {
      serverId: String(row.server_id),
      guildName: (row.guild_name as string | null) ?? null,
      monitoringEnabled: Boolean(row.monitoring_enabled),
      monitorAllChannelsExceptExcluded: Boolean(row.monitor_all_channels_except_excluded),
      monitoredChannelIds: parseJson<string[]>(row.monitored_channel_ids_json as string, []),
      excludedChannelIds: parseJson<string[]>(row.excluded_channel_ids_json as string, []),
      modLogChannelId: (row.mod_log_channel_id as string | null) ?? null,
      dailyReportChannelId: (row.daily_report_channel_id as string | null) ?? null,
      immuneRoleIds: parseJson<string[]>(row.immune_role_ids_json as string, []),
      sendDmOnPunishment: Boolean(row.send_dm_on_punishment),
      logPendingReviewsToModChannel: Boolean(row.log_pending_reviews_to_mod_channel),
      spamProtectionEnabled: Boolean(row.spam_protection_enabled),
      spamBurstThreshold: Number(row.spam_burst_threshold),
      spamWindowSeconds: Number(row.spam_window_seconds),
      spamDuplicateThreshold: Number(row.spam_duplicate_threshold),
      autoModMode: row.auto_mod_mode as BotConfiguration['autoModMode'],
      dailyReportEnabled: Boolean(row.daily_report_enabled),
      weeklyReportEnabled: Boolean(row.weekly_report_enabled),
      monthlyReportEnabled: Boolean(row.monthly_report_enabled),
      dailyReportTime: String(row.daily_report_time),
      dailyReportTimezone: String(row.daily_report_timezone),
      messageRetentionDays: Number(row.message_retention_days),
      botOnline: resolved.online,
      connectionState: resolved.state,
      disconnectReason: resolved.disconnectReason,
      botLatencyMs: row.bot_latency_ms === null ? null : Number(row.bot_latency_ms),
      botUsername: (row.bot_username as string | null) ?? null,
      lastHeartbeatAt: (row.last_heartbeat_at as string | null) ?? null,
      lastActivityAt: (row.last_activity_at as string | null) ?? null,
      systemLanguage: ((row.system_language as string | null) === 'en' ? 'en' : 'ar') as SystemLanguage,
      resultGifEnabled: Boolean(row.result_gif_enabled),
      resultGifUrl: (row.result_gif_url as string | null) ?? null,
      guildChannels: parseJson<DiscordChannelInfo[]>(row.guild_channels_json as string, []),
      guildRoles: parseJson<DiscordRoleInfo[]>(row.guild_roles_json as string, []),
      updatedAt: String(row.updated_at),
    };
  }

  public updateBotConfig(serverId: string, patch: Partial<BotConfiguration>): BotConfiguration {
    const current = this.getBotConfig(serverId);
    if (!current) {
      throw new Error(`Server configuration not found for ${serverId}`);
    }

    const next: BotConfiguration = {
      ...current,
      ...patch,
      serverId,
    };

    this.db
      .prepare(
        `UPDATE bot_configurations SET
          guild_name = ?,
          monitoring_enabled = ?,
          monitor_all_channels_except_excluded = ?,
          monitored_channel_ids_json = ?,
          excluded_channel_ids_json = ?,
          mod_log_channel_id = ?,
          daily_report_channel_id = ?,
          immune_role_ids_json = ?,
          send_dm_on_punishment = ?,
          log_pending_reviews_to_mod_channel = ?,
          spam_protection_enabled = ?,
          spam_burst_threshold = ?,
          spam_window_seconds = ?,
          spam_duplicate_threshold = ?,
          auto_mod_mode = ?,
          daily_report_enabled = ?,
          weekly_report_enabled = ?,
          monthly_report_enabled = ?,
          daily_report_time = ?,
          daily_report_timezone = ?,
          message_retention_days = ?,
          system_language = ?,
          result_gif_enabled = ?,
          result_gif_url = ?,
          updated_at = datetime('now')
        WHERE server_id = ?`
      )
      .run(
        next.guildName,
        next.monitoringEnabled ? 1 : 0,
        next.monitorAllChannelsExceptExcluded ? 1 : 0,
        JSON.stringify(next.monitoredChannelIds),
        JSON.stringify(next.excludedChannelIds),
        next.modLogChannelId,
        next.dailyReportChannelId,
        JSON.stringify(next.immuneRoleIds),
        next.sendDmOnPunishment ? 1 : 0,
        next.logPendingReviewsToModChannel ? 1 : 0,
        next.spamProtectionEnabled ? 1 : 0,
        next.spamBurstThreshold,
        next.spamWindowSeconds,
        next.spamDuplicateThreshold,
        next.autoModMode,
        next.dailyReportEnabled ? 1 : 0,
        next.weeklyReportEnabled ? 1 : 0,
        next.monthlyReportEnabled ? 1 : 0,
        next.dailyReportTime,
        next.dailyReportTimezone,
        next.messageRetentionDays,
        next.systemLanguage,
        next.resultGifEnabled ? 1 : 0,
        next.resultGifUrl,
        serverId
      );

    // Keep ai_configurations.auto_mod_mode synchronized when changed from Discord Config
    if (patch.autoModMode) {
      this.db
        .prepare(`UPDATE ai_configurations SET auto_mod_mode = ?, updated_at = datetime('now') WHERE server_id = ?`)
        .run(patch.autoModMode, serverId);
    }

    return this.getBotConfig(serverId)!;
  }

  public updateBotRuntimeStatus(
    serverId: string,
    status: {
      botOnline?: boolean;
      connectionState?: BotConnectionState;
      disconnectReason?: string | null;
      botLatencyMs?: number | null;
      botUsername?: string | null;
      guildName?: string | null;
      guildChannels?: DiscordChannelInfo[];
      guildRoles?: DiscordRoleInfo[];
    },
    recordHeartbeat = false
  ): void {
    const current = this.getBotConfig(serverId);
    if (!current) return;

    const nextState: BotConnectionState | null =
      status.connectionState ??
      (status.botOnline === undefined
        ? null
        : status.botOnline
        ? 'online'
        : 'offline');

    this.db
      .prepare(
        `UPDATE bot_configurations SET
          bot_online = COALESCE(?, bot_online),
          connection_state = COALESCE(?, connection_state),
          disconnect_reason = CASE
            WHEN ? = 'online' THEN NULL
            WHEN ? IS NOT NULL THEN ?
            ELSE disconnect_reason
          END,
          bot_latency_ms = ?,
          bot_username = COALESCE(?, bot_username),
          guild_name = COALESCE(?, guild_name),
          guild_channels_json = COALESCE(?, guild_channels_json),
          guild_roles_json = COALESCE(?, guild_roles_json),
          last_heartbeat_at = CASE WHEN ? THEN datetime('now') ELSE last_heartbeat_at END
        WHERE server_id = ?`
      )
      .run(
        status.botOnline === undefined ? null : status.botOnline ? 1 : 0,
        nextState,
        nextState,
        status.disconnectReason ?? null,
        status.disconnectReason ?? null,
        status.botLatencyMs ?? null,
        status.botUsername ?? null,
        status.guildName ?? null,
        status.guildChannels ? JSON.stringify(status.guildChannels) : null,
        status.guildRoles ? JSON.stringify(status.guildRoles) : null,
        recordHeartbeat ? 1 : 0,
        serverId
      );

    if (status.guildName) {
      this.db
        .prepare(`UPDATE discord_servers SET name = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(status.guildName, serverId);
    }
  }

  public touchBotActivity(serverId: string): void {
    this.db
      .prepare(`UPDATE bot_configurations SET last_activity_at = datetime('now') WHERE server_id = ?`)
      .run(serverId);
  }

  public markStaleBotsOffline(staleAfterSeconds = 45): void {
    this.db
      .prepare(
        `UPDATE bot_configurations
         SET bot_online = 0,
             connection_state = 'offline',
             disconnect_reason = COALESCE(disconnect_reason, 'Heartbeat timeout (>45s)')
         WHERE (bot_online = 1 OR connection_state IN ('online', 'reconnecting'))
           AND (last_heartbeat_at IS NULL OR datetime(last_heartbeat_at) < datetime('now', ?))`
      )
      .run(`-${staleAfterSeconds} seconds`);
  }

  public getAiConfig(
    serverId: string,
    providerKeyAvailability: Record<AiProvider, boolean>
  ): AiConfiguration | null {
    const row = this.db
      .prepare('SELECT * FROM ai_configurations WHERE server_id = ?')
      .get(serverId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const provider = row.provider as AiProvider;
    return {
      serverId: String(row.server_id),
      provider,
      model: String(row.model),
      customBaseUrl: (row.custom_base_url as string | null) ?? null,
      autoActionMinConfidence: Number(row.auto_action_min_confidence),
      reviewMinConfidence: Number(row.review_min_confidence),
      autoModMode: row.auto_mod_mode as AiConfiguration['autoModMode'],
      contextWindowSize: Number(row.context_window_size),
      detectionLanguage: row.detection_language as AiConfiguration['detectionLanguage'],
      evaluationScope: row.evaluation_scope as AiConfiguration['evaluationScope'],
      requireReviewForFirstOffense: Boolean(row.require_review_for_first_offense),
      requireReviewForHighSeverity: Boolean(row.require_review_for_high_severity),
      providerApiKeyConfigured: Boolean(providerKeyAvailability[provider]),
      providerStatusMap: providerKeyAvailability,
      updatedAt: String(row.updated_at),
    };
  }

  public updateAiConfig(
    serverId: string,
    patch: Partial<AiConfiguration>,
    providerKeyAvailability: Record<AiProvider, boolean>
  ): AiConfiguration {
    const current = this.getAiConfig(serverId, providerKeyAvailability);
    if (!current) {
      throw new Error(`AI configuration not found for ${serverId}`);
    }
    const next = { ...current, ...patch };

    this.db
      .prepare(
        `UPDATE ai_configurations SET
          provider = ?,
          model = ?,
          custom_base_url = ?,
          auto_action_min_confidence = ?,
          review_min_confidence = ?,
          auto_mod_mode = ?,
          context_window_size = ?,
          detection_language = ?,
          evaluation_scope = ?,
          require_review_for_first_offense = ?,
          require_review_for_high_severity = ?,
          updated_at = datetime('now')
        WHERE server_id = ?`
      )
      .run(
        next.provider,
        next.model,
        next.customBaseUrl,
        next.autoActionMinConfidence,
        next.reviewMinConfidence,
        next.autoModMode,
        next.contextWindowSize,
        next.detectionLanguage,
        next.evaluationScope,
        next.requireReviewForFirstOffense ? 1 : 0,
        next.requireReviewForHighSeverity ? 1 : 0,
        serverId
      );

    if (patch.autoModMode) {
      this.db
        .prepare(`UPDATE bot_configurations SET auto_mod_mode = ?, updated_at = datetime('now') WHERE server_id = ?`)
        .run(patch.autoModMode, serverId);
    }

    return this.getAiConfig(serverId, providerKeyAvailability)!;
  }

  public listAllServerIds(): string[] {
    const rows = this.db
      .prepare('SELECT id FROM discord_servers WHERE is_active = 1')
      .all() as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }

  public listEmbedTemplates(serverId: string): EmbedTemplate[] {
    const rows = this.db
      .prepare('SELECT * FROM embed_templates WHERE server_id = ?')
      .all(serverId) as Array<Record<string, unknown>>;
    const byKey = new Map<EmbedTemplateKey, EmbedTemplate>();
    for (const row of rows) {
      const key = String(row.template_key) as EmbedTemplateKey;
      byKey.set(key, {
        id: String(row.id),
        serverId: String(row.server_id),
        templateKey: key,
        enabled: Boolean(row.enabled),
        colorHex: String(row.color_hex),
        contentText: String(row.content_text ?? ''),
        title: String(row.title ?? ''),
        description: String(row.description ?? ''),
        footerText: String(row.footer_text ?? ''),
        botName: String(row.bot_name ?? ''),
        botAvatarUrl: (row.bot_avatar_url as string | null) ?? null,
        imageUrl: (row.image_url as string | null) ?? null,
        thumbnailUrl: (row.thumbnail_url as string | null) ?? null,
        fields: parseJson<EmbedTemplateField[]>(String(row.fields_json ?? '[]'), []),
        updatedAt: String(row.updated_at),
      });
    }
    const defaults: Record<EmbedTemplateKey, Omit<EmbedTemplate, 'id' | 'serverId' | 'updatedAt'>> = {
      WARNING: {
        templateKey: 'WARNING',
        enabled: true,
        colorHex: '#f59e0b',
        contentText: '⚠️ [user]',
        title: '🛡️ إشعار تحذير إداري · [case_number]',
        description: 'تم توجيه تحذير للعضو [user] بسبب: [reason]',
        footerText: '[server] · بإشراف [admin]',
        botName: 'League Sentinel',
        botAvatarUrl: null,
        imageUrl: null,
        thumbnailUrl: null,
        fields: [
          { name: 'القضية', value: '[case_number]', inline: true },
          { name: 'المشرف', value: '[admin]', inline: true },
        ],
      },
      TIMEOUT: {
        templateKey: 'TIMEOUT',
        enabled: true,
        colorHex: '#ef4444',
        contentText: '⏳ [user]',
        title: '🛡️ إجراء كتم مؤقت (Timeout) · [case_number]',
        description: 'تم تطبيق كتم مؤقت على [user] لمدة [duration].\nالسبب: [reason]',
        footerText: '[server] · بإشراف [admin]',
        botName: 'League Sentinel',
        botAvatarUrl: null,
        imageUrl: null,
        thumbnailUrl: null,
        fields: [
          { name: 'المدة', value: '[duration]', inline: true },
          { name: 'القضية', value: '[case_number]', inline: true },
          { name: 'المشرف', value: '[admin]', inline: true },
        ],
      },
    };
    return (['WARNING', 'TIMEOUT'] as EmbedTemplateKey[]).map((key) => {
      return (
        byKey.get(key) ?? {
          id: `default-${serverId}-${key}`,
          serverId,
          ...defaults[key],
          updatedAt: new Date(0).toISOString(),
        }
      );
    });
  }

  public upsertEmbedTemplate(
    serverId: string,
    templateKey: EmbedTemplateKey,
    data: {
      enabled: boolean;
      colorHex: string;
      contentText: string;
      title: string;
      description: string;
      footerText: string;
      botName: string;
      botAvatarUrl?: string | null;
      imageUrl?: string | null;
      thumbnailUrl?: string | null;
      fields: EmbedTemplateField[];
    }
  ): EmbedTemplate {
    const existing = this.db
      .prepare('SELECT id FROM embed_templates WHERE server_id = ? AND template_key = ?')
      .get(serverId, templateKey) as { id: string } | undefined;
    const id = existing?.id ?? randomUUID();

    this.db
      .prepare(
        `INSERT INTO embed_templates (
          id, server_id, template_key, enabled, color_hex, content_text, title,
          description, footer_text, bot_name, bot_avatar_url, image_url,
          thumbnail_url, fields_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(server_id, template_key) DO UPDATE SET
          enabled = excluded.enabled,
          color_hex = excluded.color_hex,
          content_text = excluded.content_text,
          title = excluded.title,
          description = excluded.description,
          footer_text = excluded.footer_text,
          bot_name = excluded.bot_name,
          bot_avatar_url = excluded.bot_avatar_url,
          image_url = excluded.image_url,
          thumbnail_url = excluded.thumbnail_url,
          fields_json = excluded.fields_json,
          updated_at = datetime('now')`
      )
      .run(
        id,
        serverId,
        templateKey,
        data.enabled ? 1 : 0,
        data.colorHex,
        data.contentText,
        data.title,
        data.description,
        data.footerText,
        data.botName,
        data.botAvatarUrl ?? null,
        data.imageUrl ?? null,
        data.thumbnailUrl ?? null,
        JSON.stringify(data.fields ?? [])
      );

    return this.listEmbedTemplates(serverId).find((t) => t.templateKey === templateKey)!;
  }
}
