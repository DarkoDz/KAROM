import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  CaseNote,
  CaseStatus,
  ContextMessage,
  EvasionAnalysis,
  ModerationAction,
  ModerationCase,
  PunishmentActionType,
  SpamSignals,
} from '@league-mod/shared';
import { formatDateInTimezone } from '../../utils/timeUtils.js';

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCaseRow(row: Record<string, unknown>): ModerationCase {
  return {
    id: String(row.id),
    caseNumber: String(row.case_number),
    serverId: String(row.server_id),
    discordUserId: String(row.discord_user_id),
    discordUsername: String(row.discord_username),
    discordDisplayName: (row.discord_display_name as string | null) ?? null,
    channelId: String(row.channel_id),
    channelName: String(row.channel_name),
    messageId: String(row.message_id),
    originalMessage: String(row.original_message),
    contextSnapshot: parseJson<ContextMessage[]>(row.context_snapshot_json, []),
    evasionSignals: parseJson<EvasionAnalysis | null>(row.evasion_signals_json, null),
    spamSignals: parseJson<SpamSignals | null>(row.spam_signals_json, null),
    ruleId: (row.rule_id as string | null) ?? null,
    ruleCodeSnapshot: String(row.rule_code_snapshot),
    ruleNameSnapshot: String(row.rule_name_snapshot),
    ruleSnapshot: parseJson<Record<string, unknown>>(row.rule_snapshot_json, {}),
    punishmentPolicyId: (row.punishment_policy_id as string | null) ?? null,
    configuredPunishmentSnapshot: parseJson<Record<string, unknown>>(
      row.configured_punishment_snapshot_json,
      {}
    ),
    escalationLevel: Number(row.escalation_level),
    recommendedAction: row.recommended_action as PunishmentActionType,
    recommendedDurationMinutes:
      row.recommended_duration_minutes === null ? null : Number(row.recommended_duration_minutes),
    actionTaken: String(row.action_taken),
    status: row.status as CaseStatus,
    confidenceScore: Number(row.confidence_score),
    aiExplanation: String(row.ai_explanation),
    aiProvider: String(row.ai_provider),
    aiModel: String(row.ai_model),
    detectedLanguage: String(row.detected_language ?? 'unknown'),
    requiresAdminApproval: Boolean(row.requires_admin_approval),
    reviewedByAdminId: (row.reviewed_by_admin_id as string | null) ?? null,
    reviewedByUsername: (row.reviewed_by_username as string | null) ?? null,
    reviewedAt: (row.reviewed_at as string | null) ?? null,
    reviewNote: (row.review_note as string | null) ?? null,
    latestActionStatus:
      (row.latest_action_status as ModerationCase['latestActionStatus']) ?? null,
    latestActionError: (row.latest_action_error as string | null) ?? null,
    latestActionUpdatedAt: (row.latest_action_updated_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapActionRow(row: Record<string, unknown>): ModerationAction {
  return {
    id: String(row.id),
    caseId: String(row.case_id),
    serverId: String(row.server_id),
    discordUserId: String(row.discord_user_id),
    actionType: row.action_type as ModerationAction['actionType'],
    durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
    reason: String(row.reason),
    status: row.status as ModerationAction['status'],
    discordReferenceId: (row.discord_reference_id as string | null) ?? null,
    executedByType: row.executed_by_type as 'AI_BOT' | 'ADMIN',
    executedByAdminId: (row.executed_by_admin_id as string | null) ?? null,
    executedByUsername: (row.executed_by_username as string | null) ?? null,
    reversedAt: (row.reversed_at as string | null) ?? null,
    reversedByAdminId: (row.reversed_by_admin_id as string | null) ?? null,
    reversalReason: (row.reversal_reason as string | null) ?? null,
    errorMessage: (row.error_message as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export class CaseRepository {
  constructor(private readonly db: DatabaseSync) {}

  public recordObservedMessage(input: {
    serverId: string;
    channelId: string;
    messageId: string;
    discordUserId: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
    contentExcerpt: string;
    wasFlagged: boolean;
    timezone: string;
  }): void {
    const metricDate = formatDateInTimezone(new Date(), input.timezone);
    const userPk = `${input.serverId}:${input.discordUserId}`;
    const metricPk = `${input.serverId}:${metricDate}`;

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO discord_users (id, server_id, discord_user_id, username, display_name, avatar_url, total_messages, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))
           ON CONFLICT(server_id, discord_user_id) DO UPDATE SET
             username = excluded.username,
             display_name = COALESCE(excluded.display_name, discord_users.display_name),
             avatar_url = COALESCE(excluded.avatar_url, discord_users.avatar_url),
             total_messages = discord_users.total_messages + 1,
             last_seen_at = datetime('now')`
        )
        .run(
          userPk,
          input.serverId,
          input.discordUserId,
          input.username,
          input.displayName,
          input.avatarUrl
        );

      const latestName = this.db
        .prepare(
          `SELECT username, display_name FROM member_username_history
           WHERE server_id = ? AND discord_user_id = ?
           ORDER BY observed_at DESC LIMIT 1`
        )
        .get(input.serverId, input.discordUserId) as
        | { username: string; display_name: string | null }
        | undefined;

      if (
        !latestName ||
        latestName.username !== input.username ||
        (input.displayName && latestName.display_name !== input.displayName)
      ) {
        this.db
          .prepare(
            `INSERT INTO member_username_history (id, server_id, discord_user_id, username, display_name)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(randomUUID(), input.serverId, input.discordUserId, input.username, input.displayName);
      }

      this.db
        .prepare(
          `INSERT INTO server_daily_metrics (id, server_id, metric_date, messages_monitored, updated_at)
           VALUES (?, ?, ?, 1, datetime('now'))
           ON CONFLICT(server_id, metric_date) DO UPDATE SET
             messages_monitored = server_daily_metrics.messages_monitored + 1,
             updated_at = datetime('now')`
        )
        .run(metricPk, input.serverId, metricDate);

      this.db
        .prepare(
          `INSERT INTO message_records (id, server_id, channel_id, discord_message_id, discord_user_id, username, content_excerpt, was_flagged)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          randomUUID(),
          input.serverId,
          input.channelId,
          input.messageId,
          input.discordUserId,
          input.username,
          input.contentExcerpt.slice(0, 500),
          input.wasFlagged ? 1 : 0
        );

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public countRecentUserViolations(
    serverId: string,
    discordUserId: string,
    ruleId: string | null,
    windowHours: number
  ): number {
    const row = ruleId
      ? (this.db
          .prepare(
            `SELECT COUNT(*) AS count FROM moderation_cases
             WHERE server_id = ?
               AND discord_user_id = ?
               AND (rule_id = ? OR rule_id IS NULL)
               AND status IN ('AUTO_EXECUTED', 'APPROVED', 'PENDING_REVIEW')
               AND datetime(created_at) >= datetime('now', ?)`
          )
          .get(serverId, discordUserId, ruleId, `-${windowHours} hours`) as { count: number })
      : (this.db
          .prepare(
            `SELECT COUNT(*) AS count FROM moderation_cases
             WHERE server_id = ?
               AND discord_user_id = ?
               AND status IN ('AUTO_EXECUTED', 'APPROVED', 'PENDING_REVIEW')
               AND datetime(created_at) >= datetime('now', ?)`
          )
          .get(serverId, discordUserId, `-${windowHours} hours`) as { count: number });

    return row.count;
  }

  public generateNextCaseNumber(serverId: string): string {
    const year = new Date().getUTCFullYear();
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM moderation_cases WHERE server_id = ?')
      .get(serverId) as { count: number };
    const seq = String(row.count + 1).padStart(5, '0');
    return `CASE-${year}-${seq}`;
  }

  public createCaseWithOptionalAction(input: {
    serverId: string;
    discordUserId: string;
    discordUsername: string;
    discordDisplayName: string | null;
    channelId: string;
    channelName: string;
    messageId: string;
    originalMessage: string;
    contextSnapshot: ContextMessage[];
    evasionSignals: EvasionAnalysis | null;
    spamSignals: SpamSignals | null;
    ruleId: string | null;
    ruleCodeSnapshot: string;
    ruleNameSnapshot: string;
    ruleSnapshot: Record<string, unknown>;
    punishmentPolicyId: string | null;
    configuredPunishmentSnapshot: Record<string, unknown>;
    escalationLevel: number;
    recommendedAction: PunishmentActionType;
    recommendedDurationMinutes: number | null;
    actionTaken: string;
    status: CaseStatus;
    confidenceScore: number;
    aiExplanation: string;
    aiProvider: string;
    aiModel: string;
    promptVersion?: string;
    promptInjectionDetected?: boolean;
    detectedLanguage: string;
    requiresAdminApproval: boolean;
    timezone: string;
    pendingAction?: {
      actionType: PunishmentActionType;
      durationMinutes: number | null;
      reason: string;
      status: 'PENDING' | 'EXECUTED';
      executedByType: 'AI_BOT' | 'ADMIN';
    };
  }): { moderationCase: ModerationCase; action: ModerationAction | null } {
    const caseId = randomUUID();
    const caseNumber = this.generateNextCaseNumber(input.serverId);
    const metricDate = formatDateInTimezone(new Date(), input.timezone);
    const metricPk = `${input.serverId}:${metricDate}`;

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO moderation_cases (
            id, case_number, server_id, discord_user_id, discord_username, discord_display_name,
            channel_id, channel_name, message_id, original_message, context_snapshot_json,
            evasion_signals_json, spam_signals_json, rule_id, rule_code_snapshot,
            rule_name_snapshot, rule_snapshot_json, punishment_policy_id,
            configured_punishment_snapshot_json, escalation_level, recommended_action,
            recommended_duration_minutes, action_taken, status, confidence_score,
            ai_explanation, ai_provider, ai_model, prompt_version, prompt_injection_detected,
            detected_language, requires_admin_approval
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          caseId,
          caseNumber,
          input.serverId,
          input.discordUserId,
          input.discordUsername,
          input.discordDisplayName,
          input.channelId,
          input.channelName,
          input.messageId,
          input.originalMessage,
          JSON.stringify(input.contextSnapshot),
          input.evasionSignals ? JSON.stringify(input.evasionSignals) : null,
          input.spamSignals ? JSON.stringify(input.spamSignals) : null,
          input.ruleId,
          input.ruleCodeSnapshot,
          input.ruleNameSnapshot,
          JSON.stringify(input.ruleSnapshot),
          input.punishmentPolicyId,
          JSON.stringify(input.configuredPunishmentSnapshot),
          input.escalationLevel,
          input.recommendedAction,
          input.recommendedDurationMinutes,
          input.actionTaken,
          input.status,
          input.confidenceScore,
          input.aiExplanation,
          input.aiProvider,
          input.aiModel,
          input.promptVersion ?? '2.0.0',
          input.promptInjectionDetected ? 1 : 0,
          input.detectedLanguage,
          input.requiresAdminApproval ? 1 : 0
        );

      // Update user violation stats
      this.db
        .prepare(
          `UPDATE discord_users
           SET total_violations = total_violations + 1,
               last_seen_at = datetime('now')
           WHERE server_id = ? AND discord_user_id = ?`
        )
        .run(input.serverId, input.discordUserId);

      // Update daily metrics
      const isPending = input.status === 'PENDING_REVIEW' ? 1 : 0;
      const isWarning = input.status === 'AUTO_EXECUTED' && input.recommendedAction === 'WARNING' ? 1 : 0;
      const isTimeout = input.status === 'AUTO_EXECUTED' && input.recommendedAction === 'TIMEOUT' ? 1 : 0;

      this.db
        .prepare(
          `INSERT INTO server_daily_metrics (
            id, server_id, metric_date, violations_detected, warnings_issued, timeouts_issued, reviews_queued, updated_at
          ) VALUES (?, ?, ?, 1, ?, ?, ?, datetime('now'))
          ON CONFLICT(server_id, metric_date) DO UPDATE SET
            violations_detected = server_daily_metrics.violations_detected + 1,
            warnings_issued = server_daily_metrics.warnings_issued + excluded.warnings_issued,
            timeouts_issued = server_daily_metrics.timeouts_issued + excluded.timeouts_issued,
            reviews_queued = server_daily_metrics.reviews_queued + excluded.reviews_queued,
            updated_at = datetime('now')`
        )
        .run(metricPk, input.serverId, metricDate, isWarning, isTimeout, isPending);

      let createdAction: ModerationAction | null = null;
      if (input.pendingAction) {
        const actionId = randomUUID();
        this.db
          .prepare(
            `INSERT INTO moderation_actions (
              id, case_id, server_id, discord_user_id, action_type, duration_minutes,
              reason, status, executed_by_type
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            actionId,
            caseId,
            input.serverId,
            input.discordUserId,
            input.pendingAction.actionType,
            input.pendingAction.durationMinutes,
            input.pendingAction.reason,
            input.pendingAction.status,
            input.pendingAction.executedByType
          );

        createdAction = this.getActionById(actionId);
      }

      this.db.exec('COMMIT;');
      return { moderationCase: this.getById(caseId)!, action: createdAction };
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public getById(id: string): ModerationCase | null {
    const row = this.db
      .prepare(
        `SELECT c.*, a.username AS reviewed_by_username,
                (SELECT ma.status FROM moderation_actions ma WHERE ma.case_id = c.id ORDER BY ma.created_at DESC LIMIT 1) AS latest_action_status,
                (SELECT ma.error_message FROM moderation_actions ma WHERE ma.case_id = c.id ORDER BY ma.created_at DESC LIMIT 1) AS latest_action_error,
                (SELECT ma.updated_at FROM moderation_actions ma WHERE ma.case_id = c.id ORDER BY ma.created_at DESC LIMIT 1) AS latest_action_updated_at
         FROM moderation_cases c
         LEFT JOIN administrators a ON c.reviewed_by_admin_id = a.id
         WHERE c.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapCaseRow(row) : null;
  }

  public getActionById(id: string): ModerationAction | null {
    const row = this.db
      .prepare(
        `SELECT ma.*, a.username AS executed_by_username
         FROM moderation_actions ma
         LEFT JOIN administrators a ON ma.executed_by_admin_id = a.id
         WHERE ma.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapActionRow(row) : null;
  }

  public listActionsForCase(caseId: string): ModerationAction[] {
    const rows = this.db
      .prepare(
        `SELECT ma.*, a.username AS executed_by_username
         FROM moderation_actions ma
         LEFT JOIN administrators a ON ma.executed_by_admin_id = a.id
         WHERE ma.case_id = ?
         ORDER BY ma.created_at ASC`
      )
      .all(caseId) as Array<Record<string, unknown>>;
    return rows.map(mapActionRow);
  }

  public listNotesForCase(caseId: string): CaseNote[] {
    const rows = this.db
      .prepare('SELECT * FROM case_notes WHERE case_id = ? ORDER BY created_at ASC')
      .all(caseId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      caseId: String(r.case_id),
      adminId: String(r.admin_id),
      adminUsername: String(r.admin_username),
      note: String(r.note),
      createdAt: String(r.created_at),
    }));
  }

  public addNote(caseId: string, adminId: string, adminUsername: string, note: string): CaseNote {
    const id = randomUUID();
    this.db
      .prepare(
        'INSERT INTO case_notes (id, case_id, admin_id, admin_username, note) VALUES (?, ?, ?, ?, ?)'
      )
      .run(id, caseId, adminId, adminUsername, note);
    const row = this.db.prepare('SELECT * FROM case_notes WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    return {
      id: String(row.id),
      caseId: String(row.case_id),
      adminId: String(row.admin_id),
      adminUsername: String(row.admin_username),
      note: String(row.note),
      createdAt: String(row.created_at),
    };
  }

  public listCases(
    serverId: string,
    filters: {
      user?: string;
      ruleId?: string;
      action?: string;
      channelId?: string;
      status?: string;
      dateFrom?: string;
      dateTo?: string;
      limit?: number;
      offset?: number;
    }
  ): { cases: ModerationCase[]; total: number } {
    const clauses = ['c.server_id = ?'];
    const params: Array<string | number> = [serverId];

    if (filters.user) {
      clauses.push('(c.discord_username LIKE ? OR c.discord_user_id = ? OR c.case_number LIKE ?)');
      params.push(`%${filters.user}%`, filters.user, `%${filters.user}%`);
    }
    if (filters.ruleId) {
      clauses.push('(c.rule_id = ? OR c.rule_code_snapshot = ?)');
      params.push(filters.ruleId, filters.ruleId);
    }
    if (filters.action) {
      clauses.push('(c.recommended_action = ? OR c.action_taken LIKE ?)');
      params.push(filters.action, `%${filters.action}%`);
    }
    if (filters.channelId) {
      clauses.push('c.channel_id = ?');
      params.push(filters.channelId);
    }
    if (filters.status) {
      clauses.push('c.status = ?');
      params.push(filters.status);
    }
    if (filters.dateFrom) {
      clauses.push("date(c.created_at) >= date(?)");
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      clauses.push("date(c.created_at) <= date(?)");
      params.push(filters.dateTo);
    }

    const where = clauses.join(' AND ');
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS total FROM moderation_cases c WHERE ${where}`)
      .get(...params) as { total: number };

    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    const offset = Math.max(filters.offset ?? 0, 0);

    const rows = this.db
      .prepare(
        `SELECT c.*, a.username AS reviewed_by_username,
                (SELECT ma.status FROM moderation_actions ma WHERE ma.case_id = c.id ORDER BY ma.created_at DESC LIMIT 1) AS latest_action_status,
                (SELECT ma.error_message FROM moderation_actions ma WHERE ma.case_id = c.id ORDER BY ma.created_at DESC LIMIT 1) AS latest_action_error,
                (SELECT ma.updated_at FROM moderation_actions ma WHERE ma.case_id = c.id ORDER BY ma.created_at DESC LIMIT 1) AS latest_action_updated_at
         FROM moderation_cases c
         LEFT JOIN administrators a ON c.reviewed_by_admin_id = a.id
         WHERE ${where}
         ORDER BY c.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    return {
      cases: rows.map(mapCaseRow),
      total: countRow.total,
    };
  }

  public createAdminActionForCase(input: {
    caseId: string;
    serverId: string;
    discordUserId: string;
    actionType: PunishmentActionType;
    durationMinutes: number | null;
    reason: string;
    adminId: string;
    reviewNote: string;
  }): { moderationCase: ModerationCase; action: ModerationAction } {
    const actionId = randomUUID();
    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO moderation_actions (
            id, case_id, server_id, discord_user_id, action_type, duration_minutes,
            reason, status, executed_by_type, executed_by_admin_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 'ADMIN', ?)`
        )
        .run(
          actionId,
          input.caseId,
          input.serverId,
          input.discordUserId,
          input.actionType,
          input.durationMinutes,
          input.reason,
          input.adminId
        );

      this.db
        .prepare(
          `UPDATE moderation_cases SET
            status = 'APPROVED',
            action_taken = ?,
            requires_admin_approval = 0,
            reviewed_by_admin_id = ?,
            reviewed_at = datetime('now'),
            review_note = ?,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          `${input.actionType}_QUEUED`,
          input.adminId,
          input.reviewNote,
          input.caseId
        );

      this.db.exec('COMMIT;');
      return {
        moderationCase: this.getById(input.caseId)!,
        action: this.getActionById(actionId)!,
      };
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public rejectCaseAsFalsePositive(input: {
    caseId: string;
    serverId: string;
    adminId: string;
    reviewNote: string;
    timezone: string;
  }): ModerationCase {
    const metricDate = formatDateInTimezone(new Date(), input.timezone);
    const metricPk = `${input.serverId}:${metricDate}`;

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `UPDATE moderation_cases SET
            status = 'REJECTED',
            action_taken = 'REJECTED_FALSE_POSITIVE',
            requires_admin_approval = 0,
            reviewed_by_admin_id = ?,
            reviewed_at = datetime('now'),
            review_note = ?,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(input.adminId, input.reviewNote, input.caseId);

      this.db
        .prepare(
          `INSERT INTO server_daily_metrics (id, server_id, metric_date, false_positives, updated_at)
           VALUES (?, ?, ?, 1, datetime('now'))
           ON CONFLICT(server_id, metric_date) DO UPDATE SET
             false_positives = server_daily_metrics.false_positives + 1,
             updated_at = datetime('now')`
        )
        .run(metricPk, input.serverId, metricDate);

      this.db.exec('COMMIT;');
      return this.getById(input.caseId)!;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public markActionExecuted(input: {
    actionId: string;
    success: boolean;
    discordReferenceId?: string | null;
    errorMessage?: string | null;
    timezone: string;
  }): 'RECORDED' | 'DUPLICATE' | 'CONFLICT' | 'NOT_FOUND' {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const action = this.getActionById(input.actionId);
      if (!action) {
        this.db.exec('COMMIT;');
        return 'NOT_FOUND';
      }
      const requestedStatus = input.success ? 'EXECUTED' : 'FAILED';
      if (action.status !== 'PENDING') {
        const sameReference = input.discordReferenceId == null ||
          input.discordReferenceId === action.discordReferenceId;
        this.db.exec('COMMIT;');
        return action.status === requestedStatus && sameReference ? 'DUPLICATE' : 'CONFLICT';
      }
      const metricDate = formatDateInTimezone(new Date(), input.timezone);
      const metricPk = `${action.serverId}:${metricDate}`;
      this.db
        .prepare(
          `UPDATE moderation_actions SET
            status = ?,
            discord_reference_id = COALESCE(?, discord_reference_id),
            error_message = ?,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          input.success ? 'EXECUTED' : 'FAILED',
          input.discordReferenceId ?? null,
          input.errorMessage ?? null,
          input.actionId
        );

      if (input.success) {
        const label =
          action.actionType === 'TIMEOUT' && action.durationMinutes
            ? `TIMEOUT_${action.durationMinutes}M`
            : action.actionType;

        this.db
          .prepare(
            `UPDATE moderation_cases SET
              action_taken = ?,
              status = CASE WHEN status IN ('PENDING', 'PENDING_REVIEW', 'APPROVED') THEN 'EXECUTED' ELSE status END,
              updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(label, action.caseId);

        if (action.actionType === 'TIMEOUT') {
          const until = action.durationMinutes
            ? new Date(Date.now() + action.durationMinutes * 60_000).toISOString()
            : null;
          this.db
            .prepare(
              `UPDATE discord_users
               SET total_timeouts = total_timeouts + 1,
                   active_timeout_until = ?
               WHERE server_id = ? AND discord_user_id = ?`
            )
            .run(until, action.serverId, action.discordUserId);
        }

        if (action.executedByType === 'ADMIN') {
          const isWarning = action.actionType === 'WARNING' ? 1 : 0;
          const isTimeout = action.actionType === 'TIMEOUT' ? 1 : 0;
          if (isWarning || isTimeout) {
            this.db
              .prepare(
                `INSERT INTO server_daily_metrics (id, server_id, metric_date, warnings_issued, timeouts_issued, updated_at)
                 VALUES (?, ?, ?, ?, ?, datetime('now'))
                 ON CONFLICT(server_id, metric_date) DO UPDATE SET
                   warnings_issued = server_daily_metrics.warnings_issued + excluded.warnings_issued,
                   timeouts_issued = server_daily_metrics.timeouts_issued + excluded.timeouts_issued,
                   updated_at = datetime('now')`
              )
              .run(metricPk, action.serverId, metricDate, isWarning, isTimeout);
          }
        }
      } else {
        this.db
          .prepare(
            `UPDATE moderation_cases SET
              status = 'FAILED',
              action_taken = 'EXECUTION_FAILED',
              updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(action.caseId);
      }

      this.db.exec('COMMIT;');
      return 'RECORDED';
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public recordReversal(input: {
    caseId: string;
    adminId: string;
    reason: string;
  }): ModerationCase {
    const existingCase = this.getById(input.caseId);
    if (!existingCase) {
      throw new Error('Case not found');
    }

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `UPDATE moderation_actions SET
            status = 'REVERSED',
            reversed_at = datetime('now'),
            reversed_by_admin_id = ?,
            reversal_reason = ?,
            updated_at = datetime('now')
           WHERE case_id = ? AND status = 'EXECUTED'`
        )
        .run(input.adminId, input.reason, input.caseId);

      this.db
        .prepare(
          `INSERT INTO moderation_actions (
            id, case_id, server_id, discord_user_id, action_type, duration_minutes,
            reason, status, executed_by_type, executed_by_admin_id
          ) VALUES (?, ?, ?, ?, 'REVERSAL', NULL, ?, 'EXECUTED', 'ADMIN', ?)`
        )
        .run(
          randomUUID(),
          input.caseId,
          existingCase.serverId,
          existingCase.discordUserId,
          input.reason,
          input.adminId
        );

      this.db
        .prepare(
          `UPDATE moderation_cases SET
            status = 'REVERSED',
            action_taken = 'REVERSED_BY_ADMIN',
            reviewed_by_admin_id = ?,
            reviewed_at = datetime('now'),
            review_note = COALESCE(review_note || ' | Reversal: ', 'Reversal: ') || ?,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(input.adminId, input.reason, input.caseId);

      this.db
        .prepare(
          `UPDATE discord_users
           SET active_timeout_until = NULL
           WHERE server_id = ? AND discord_user_id = ?`
        )
        .run(existingCase.serverId, existingCase.discordUserId);

      this.db.exec('COMMIT;');
      return this.getById(input.caseId)!;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public purgeExpiredMessages(serverId: string, retentionDays: number): {
    deletedRecords: number;
    anonymizedCases: number;
  } {
    const cutoff = `-${retentionDays} days`;
    const del = this.db
      .prepare(
        `DELETE FROM message_records
         WHERE server_id = ? AND datetime(created_at) < datetime('now', ?)`
      )
      .run(serverId, cutoff);

    const anon = this.db
      .prepare(
        `UPDATE moderation_cases
         SET original_message = '[REDACTED_BY_RETENTION_POLICY]',
             context_snapshot_json = '[]',
             retention_anonymized_at = datetime('now'),
             updated_at = datetime('now')
         WHERE server_id = ?
           AND retention_anonymized_at IS NULL
           AND status IN ('AUTO_EXECUTED', 'APPROVED', 'REJECTED', 'REVERSED')
           AND datetime(created_at) < datetime('now', ?)`
      )
      .run(serverId, cutoff);

    return {
      deletedRecords: Number(del.changes),
      anonymizedCases: Number(anon.changes),
    };
  }
}
