import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  CaseStatus,
  DailyReport,
  DailyReportSummary,
  PeriodReportSummary,
  PeriodReportType,
} from '@league-mod/shared';
import { formatDateInTimezone, getUtcBoundsForLocalDate } from '../../utils/timeUtils.js';

export class ReportRepository {
  constructor(private readonly db: DatabaseSync) {}

  public getOverviewMetrics(serverId: string): {
    totalMessagesMonitored: number;
    totalViolationsDetected: number;
    totalCases: number;
    totalPunishmentsExecuted: number;
    pendingReviews: number;
    approvedAwaitingExecution: number;
    totalActionErrors: number;
    dailyActivity: Array<{
      date: string;
      messagesMonitored: number;
      violationsDetected: number;
      punishmentsIssued: number;
    }>;
    mostViolatedRules: Array<{ ruleCode: string; ruleName: string; count: number }>;
  } {
    const sums = this.db
      .prepare(
        `SELECT
          COALESCE(SUM(messages_monitored), 0) AS totalMessages,
          COALESCE(SUM(violations_detected), 0) AS totalViolations
         FROM server_daily_metrics
         WHERE server_id = ?`
      )
      .get(serverId) as { totalMessages: number; totalViolations: number };

    const totalCasesRow = this.db
      .prepare('SELECT COUNT(*) AS totalCases FROM moderation_cases WHERE server_id = ?')
      .get(serverId) as { totalCases: number };

    const punishmentsRow = this.db
      .prepare(
        `SELECT COUNT(*) AS totalPunishments FROM moderation_actions
         WHERE server_id = ? AND status = 'EXECUTED' AND action_type != 'REVERSAL'`
      )
      .get(serverId) as { totalPunishments: number };

    const failedActionsRow = this.db
      .prepare(
        `SELECT COUNT(*) AS totalErrors FROM moderation_actions
         WHERE server_id = ? AND status = 'FAILED'`
      )
      .get(serverId) as { totalErrors: number };

    const pendingRow = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN status IN ('PENDING', 'PENDING_REVIEW') THEN 1 ELSE 0 END) AS pending,
           SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved
         FROM moderation_cases
         WHERE server_id = ?`
      )
      .get(serverId) as { pending: number | null; approved: number | null };

    const dailyRows = this.db
      .prepare(
        `SELECT metric_date, messages_monitored, violations_detected,
                (warnings_issued + timeouts_issued) AS punishments_issued
         FROM server_daily_metrics
         WHERE server_id = ?
         ORDER BY metric_date DESC
         LIMIT 14`
      )
      .all(serverId) as Array<{
      metric_date: string;
      messages_monitored: number;
      violations_detected: number;
      punishments_issued: number;
    }>;

    const ruleRows = this.db
      .prepare(
        `SELECT rule_code_snapshot, rule_name_snapshot, COUNT(*) AS count
         FROM moderation_cases
         WHERE server_id = ? AND status != 'REJECTED'
         GROUP BY rule_code_snapshot, rule_name_snapshot
         ORDER BY count DESC
         LIMIT 6`
      )
      .all(serverId) as Array<{
      rule_code_snapshot: string;
      rule_name_snapshot: string;
      count: number;
    }>;

    return {
      totalMessagesMonitored: sums.totalMessages,
      totalViolationsDetected: sums.totalViolations,
      totalCases: totalCasesRow.totalCases,
      totalPunishmentsExecuted: punishmentsRow.totalPunishments,
      pendingReviews: pendingRow.pending ?? 0,
      approvedAwaitingExecution: pendingRow.approved ?? 0,
      totalActionErrors: failedActionsRow.totalErrors,
      dailyActivity: dailyRows
        .reverse()
        .map((r) => ({
          date: r.metric_date,
          messagesMonitored: r.messages_monitored,
          violationsDetected: r.violations_detected,
          punishmentsIssued: r.punishments_issued,
        })),
      mostViolatedRules: ruleRows.map((r) => ({
        ruleCode: r.rule_code_snapshot,
        ruleName: r.rule_name_snapshot,
        count: r.count,
      })),
    };
  }

  public buildSummaryForRange(input: {
    serverId: string;
    reportDate: string;
    timezone: string;
    days?: number;
  }): DailyReportSummary {
    const days = input.days ?? 1;
    const endDate = input.reportDate;

    // Determine start date in local timezone
    const [ey, em, ed] = endDate.split('-').map(Number);
    const startRef = new Date(Date.UTC(ey, em - 1, ed - (days - 1), 12, 0, 0));
    const startDate = formatDateInTimezone(startRef, input.timezone);

    const { startUtcSqlite } = getUtcBoundsForLocalDate(startDate, input.timezone);
    const { endUtcSqlite } = getUtcBoundsForLocalDate(endDate, input.timezone);

    const metricSums = this.db
      .prepare(
        `SELECT
          COALESCE(SUM(messages_monitored), 0) AS messages,
          COALESCE(SUM(violations_detected), 0) AS violations,
          COALESCE(SUM(warnings_issued), 0) AS warnings,
          COALESCE(SUM(timeouts_issued), 0) AS timeouts
         FROM server_daily_metrics
         WHERE server_id = ? AND metric_date >= ? AND metric_date <= ?`
      )
      .get(input.serverId, startDate, endDate) as {
      messages: number;
      violations: number;
      warnings: number;
      timeouts: number;
    };

    const banCountRow = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM moderation_cases
         WHERE server_id = ?
           AND recommended_action IN ('TEMP_BAN', 'PERMANENT_BAN', 'KICK')
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)`
      )
      .get(input.serverId, startUtcSqlite, endUtcSqlite) as { count: number };

    const pendingRow = this.db
      .prepare(
        `SELECT COUNT(*) AS pending,
                SUM(CASE WHEN requires_admin_approval = 1 THEN 1 ELSE 0 END) AS adminRequired
         FROM moderation_cases
         WHERE server_id = ? AND status = 'PENDING_REVIEW'`
      )
      .get(input.serverId) as { pending: number; adminRequired: number | null };

    const topRules = this.db
      .prepare(
        `SELECT rule_code_snapshot, rule_name_snapshot, COUNT(*) AS count
         FROM moderation_cases
         WHERE server_id = ?
           AND status != 'REJECTED'
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)
         GROUP BY rule_code_snapshot, rule_name_snapshot
         ORDER BY count DESC
         LIMIT 5`
      )
      .all(input.serverId, startUtcSqlite, endUtcSqlite) as Array<{
      rule_code_snapshot: string;
      rule_name_snapshot: string;
      count: number;
    }>;

    const repeatUsers = this.db
      .prepare(
        `SELECT discord_user_id, discord_username, COUNT(*) AS count
         FROM moderation_cases
         WHERE server_id = ?
           AND status != 'REJECTED'
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)
         GROUP BY discord_user_id, discord_username
         HAVING count >= 2
         ORDER BY count DESC
         LIMIT 10`
      )
      .all(input.serverId, startUtcSqlite, endUtcSqlite) as Array<{
      discord_user_id: string;
      discord_username: string;
      count: number;
    }>;

    const importantEvents = this.db
      .prepare(
        `SELECT case_number, discord_username, rule_code_snapshot, action_taken, status, created_at
         FROM moderation_cases
         WHERE server_id = ?
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)
           AND (requires_admin_approval = 1 OR status IN ('REVERSED', 'PENDING_REVIEW', 'AUTO_EXECUTED', 'APPROVED'))
         ORDER BY created_at DESC
         LIMIT 10`
      )
      .all(input.serverId, startUtcSqlite, endUtcSqlite) as Array<{
      case_number: string;
      discord_username: string;
      rule_code_snapshot: string;
      action_taken: string;
      status: CaseStatus;
      created_at: string;
    }>;

    const aiStatsRow = this.db
      .prepare(
        `SELECT
          COALESCE(AVG(confidence_score), 0) AS avgConf,
          SUM(CASE WHEN status = 'AUTO_EXECUTED' THEN 1 ELSE 0 END) AS autoExec,
          SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS humanApproved,
          SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS falsePositives,
          SUM(CASE WHEN status = 'REVERSED' THEN 1 ELSE 0 END) AS reversed
         FROM moderation_cases
         WHERE server_id = ?
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)`
      )
      .get(input.serverId, startUtcSqlite, endUtcSqlite) as {
      avgConf: number;
      autoExec: number | null;
      humanApproved: number | null;
      falsePositives: number | null;
      reversed: number | null;
    };

    return {
      reportDate: endDate,
      timezone: input.timezone,
      serverId: input.serverId,
      totalMessagesMonitored: metricSums.messages,
      totalViolationsDetected: metricSums.violations,
      totalTimeoutsIssued: metricSums.timeouts,
      totalWarningsIssued: metricSums.warnings,
      totalBansPendingOrIssued: banCountRow.count,
      pendingModerationCases: pendingRow.pending,
      actionsRequiringAdminReview: pendingRow.adminRequired ?? 0,
      mostViolatedRules: topRules.map((r) => ({
        ruleCode: r.rule_code_snapshot,
        ruleName: r.rule_name_snapshot,
        count: r.count,
      })),
      repeatOffenders: repeatUsers.map((u) => ({
        discordUserId: u.discord_user_id,
        discordUsername: u.discord_username,
        violationCount: u.count,
      })),
      importantEvents: importantEvents.map((e) => ({
        caseNumber: e.case_number,
        discordUsername: e.discord_username,
        ruleCode: e.rule_code_snapshot,
        actionTaken: e.action_taken,
        status: e.status,
        createdAt: e.created_at,
      })),
      aiStats: {
        averageConfidence: Number((aiStatsRow.avgConf ?? 0).toFixed(3)),
        autoExecutedCount: aiStatsRow.autoExec ?? 0,
        humanApprovedCount: aiStatsRow.humanApproved ?? 0,
        rejectedFalsePositiveCount: aiStatsRow.falsePositives ?? 0,
        reversedCount: aiStatsRow.reversed ?? 0,
      },
    };
  }

  public upsertDailyReport(input: {
    serverId: string;
    reportDate: string;
    timezone: string;
    discordChannelId: string | null;
    summary: DailyReportSummary;
  }): DailyReport {
    const existing = this.db
      .prepare('SELECT id FROM daily_reports WHERE server_id = ? AND report_date = ?')
      .get(input.serverId, input.reportDate) as { id: string } | undefined;

    const deliveryStatus = input.discordChannelId ? 'PENDING' : 'NOT_CONFIGURED';

    if (existing) {
      this.db
        .prepare(
          `UPDATE daily_reports SET
            timezone = ?,
            summary_json = ?,
            discord_channel_id = ?,
            delivery_status = CASE WHEN delivery_status = 'SENT' THEN 'SENT' ELSE ? END,
            generated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          input.timezone,
          JSON.stringify(input.summary),
          input.discordChannelId,
          deliveryStatus,
          existing.id
        );
      return this.getById(existing.id)!;
    }

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO daily_reports (
          id, server_id, report_date, timezone, summary_json, discord_channel_id, delivery_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.serverId,
        input.reportDate,
        input.timezone,
        JSON.stringify(input.summary),
        input.discordChannelId,
        deliveryStatus
      );
    return this.getById(id)!;
  }

  public markReportDelivery(
    reportId: string,
    status: 'SENT' | 'FAILED',
    discordMessageId?: string | null,
    error?: string | null
  ): void {
    this.db
      .prepare(
        `UPDATE daily_reports SET
          delivery_status = ?,
          discord_message_id = COALESCE(?, discord_message_id),
          delivery_error = ?,
          published_at = CASE WHEN ? = 'SENT' THEN datetime('now') ELSE published_at END
         WHERE id = ?`
      )
      .run(status, discordMessageId ?? null, error ?? null, status, reportId);
  }

  public getById(id: string): DailyReport | null {
    const row = this.db
      .prepare('SELECT * FROM daily_reports WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      serverId: String(row.server_id),
      reportDate: String(row.report_date),
      timezone: String(row.timezone),
      summary: JSON.parse(String(row.summary_json)) as DailyReportSummary,
      discordChannelId: (row.discord_channel_id as string | null) ?? null,
      discordMessageId: (row.discord_message_id as string | null) ?? null,
      deliveryStatus: row.delivery_status as DailyReport['deliveryStatus'],
      deliveryError: (row.delivery_error as string | null) ?? null,
      generatedAt: String(row.generated_at),
      publishedAt: (row.published_at as string | null) ?? null,
    };
  }

  public getByDate(serverId: string, reportDate: string): DailyReport | null {
    const row = this.db
      .prepare('SELECT * FROM daily_reports WHERE server_id = ? AND report_date = ?')
      .get(serverId, reportDate) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.getById(String(row.id));
  }

  public listDailyReports(serverId: string, limit = 30): DailyReport[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM daily_reports WHERE server_id = ? ORDER BY report_date DESC LIMIT ?'
      )
      .all(serverId, limit) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: String(row.id),
      serverId: String(row.server_id),
      reportDate: String(row.report_date),
      timezone: String(row.timezone),
      summary: JSON.parse(String(row.summary_json)) as DailyReportSummary,
      discordChannelId: (row.discord_channel_id as string | null) ?? null,
      discordMessageId: (row.discord_message_id as string | null) ?? null,
      deliveryStatus: row.delivery_status as DailyReport['deliveryStatus'],
      deliveryError: (row.delivery_error as string | null) ?? null,
      generatedAt: String(row.generated_at),
      publishedAt: (row.published_at as string | null) ?? null,
    }));
  }

  public getUserViolationHistory(serverId: string, limit = 50): Array<{
    discordUserId: string;
    username: string;
    displayName: string | null;
    totalMessages: number;
    totalViolations: number;
    totalTimeouts: number;
    activeTimeoutUntil: string | null;
    lastSeenAt: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT discord_user_id, username, display_name, total_messages, total_violations,
                total_timeouts, active_timeout_until, last_seen_at
         FROM discord_users
         WHERE server_id = ? AND total_violations > 0
         ORDER BY total_violations DESC, total_timeouts DESC
         LIMIT ?`
      )
      .all(serverId, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      discordUserId: String(r.discord_user_id),
      username: String(r.username),
      displayName: (r.display_name as string | null) ?? null,
      totalMessages: Number(r.total_messages),
      totalViolations: Number(r.total_violations),
      totalTimeouts: Number(r.total_timeouts),
      activeTimeoutUntil: (r.active_timeout_until as string | null) ?? null,
      lastSeenAt: String(r.last_seen_at),
    }));
  }

  public buildPeriodReportSummary(input: {
    serverId: string;
    reportType: PeriodReportType;
    periodKey: string;
    startDate: string;
    endDate: string;
    prevStartDate: string;
    prevEndDate: string;
    timezone: string;
  }): PeriodReportSummary {
    const { startUtcSqlite } = getUtcBoundsForLocalDate(input.startDate, input.timezone);
    const { endUtcSqlite } = getUtcBoundsForLocalDate(input.endDate, input.timezone);
    const { startUtcSqlite: prevStartUtc } = getUtcBoundsForLocalDate(input.prevStartDate, input.timezone);
    const { endUtcSqlite: prevEndUtc } = getUtcBoundsForLocalDate(input.prevEndDate, input.timezone);

    const counts = this.db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status IN ('APPROVED', 'AUTO_EXECUTED', 'EXECUTED') THEN 1 ELSE 0 END) AS approved,
          SUM(CASE WHEN status IN ('PENDING', 'PENDING_REVIEW') THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected
         FROM moderation_cases
         WHERE server_id = ?
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)`
      )
      .get(input.serverId, startUtcSqlite, endUtcSqlite) as {
      total: number;
      approved: number | null;
      pending: number | null;
      rejected: number | null;
    };

    const punishments = this.db
      .prepare(
        `SELECT recommended_action AS actionType, COUNT(*) AS count
         FROM moderation_cases
         WHERE server_id = ?
           AND status != 'REJECTED'
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)
         GROUP BY recommended_action
         ORDER BY count DESC`
      )
      .all(input.serverId, startUtcSqlite, endUtcSqlite) as Array<{ actionType: string; count: number }>;

    const topRules = this.db
      .prepare(
        `SELECT rule_code_snapshot, rule_name_snapshot, COUNT(*) AS count
         FROM moderation_cases
         WHERE server_id = ?
           AND status != 'REJECTED'
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)
         GROUP BY rule_code_snapshot, rule_name_snapshot
         ORDER BY count DESC
         LIMIT 5`
      )
      .all(input.serverId, startUtcSqlite, endUtcSqlite) as Array<{
      rule_code_snapshot: string;
      rule_name_snapshot: string;
      count: number;
    }>;

    const adminRows = this.db
      .prepare(
        `SELECT COALESCE(a.username, 'System') AS adminUsername, COUNT(*) AS reviewsCount
         FROM moderation_cases mc
         LEFT JOIN administrators a ON mc.reviewed_by_admin_id = a.id
         WHERE mc.server_id = ?
           AND mc.reviewed_by_admin_id IS NOT NULL
           AND datetime(mc.created_at) >= datetime(?)
           AND datetime(mc.created_at) < datetime(?)
         GROUP BY mc.reviewed_by_admin_id
         ORDER BY reviewsCount DESC
         LIMIT 8`
      )
      .all(input.serverId, startUtcSqlite, endUtcSqlite) as Array<{
      adminUsername: string;
      reviewsCount: number;
    }>;

    const prevCounts = this.db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status IN ('APPROVED', 'AUTO_EXECUTED', 'EXECUTED') THEN 1 ELSE 0 END) AS approved
         FROM moderation_cases
         WHERE server_id = ?
           AND datetime(created_at) >= datetime(?)
           AND datetime(created_at) < datetime(?)`
      )
      .get(input.serverId, prevStartUtc, prevEndUtc) as { total: number; approved: number | null };

    const totalCases = Number(counts.total ?? 0);
    const prevTotal = Number(prevCounts.total ?? 0);

    return {
      reportType: input.reportType,
      periodKey: input.periodKey,
      periodStart: input.startDate,
      periodEnd: input.endDate,
      timezone: input.timezone,
      serverId: input.serverId,
      totalCases,
      approvedCases: Number(counts.approved ?? 0),
      pendingCases: Number(counts.pending ?? 0),
      rejectedCases: Number(counts.rejected ?? 0),
      punishmentsByType: punishments.map((p) => ({ actionType: p.actionType, count: Number(p.count) })),
      topViolatedRules: topRules.map((r) => ({
        ruleCode: r.rule_code_snapshot,
        ruleName: r.rule_name_snapshot,
        count: Number(r.count),
      })),
      adminActivity: adminRows.map((a) => ({
        adminUsername: a.adminUsername,
        reviewsCount: Number(a.reviewsCount),
      })),
      previousPeriod: {
        hasData: prevTotal > 0,
        totalCases: prevTotal,
        approvedCases: Number(prevCounts.approved ?? 0),
        deltaCases: totalCases - prevTotal,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  public getPeriodReport(
    serverId: string,
    reportType: PeriodReportType,
    periodKey: string
  ): { id: string; deliveryStatus: string; retryCount: number; publishedAt: string | null } | null {
    const row = this.db
      .prepare(
        `SELECT id, delivery_status, retry_count, published_at
         FROM period_reports
         WHERE server_id = ? AND report_type = ? AND period_key = ?`
      )
      .get(serverId, reportType, periodKey) as
      | { id: string; delivery_status: string; retry_count: number; published_at: string | null }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      deliveryStatus: row.delivery_status,
      retryCount: Number(row.retry_count ?? 0),
      publishedAt: row.published_at ?? null,
    };
  }

  public upsertPeriodReport(input: {
    serverId: string;
    reportType: PeriodReportType;
    periodKey: string;
    periodStart: string;
    periodEnd: string;
    timezone: string;
    discordChannelId: string | null;
    summary: PeriodReportSummary;
  }): { id: string; deliveryStatus: string } {
    const existing = this.getPeriodReport(input.serverId, input.reportType, input.periodKey);
    const id = existing?.id ?? randomUUID();
    const deliveryStatus = input.discordChannelId ? 'PENDING' : 'NOT_CONFIGURED';

    this.db
      .prepare(
        `INSERT INTO period_reports (
          id, server_id, report_type, period_key, period_start, period_end,
          timezone, summary_json, discord_channel_id, delivery_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(server_id, report_type, period_key) DO UPDATE SET
          summary_json = excluded.summary_json,
          discord_channel_id = excluded.discord_channel_id,
          delivery_status = CASE WHEN period_reports.delivery_status = 'SENT' THEN 'SENT' ELSE excluded.delivery_status END,
          generated_at = datetime('now')`
      )
      .run(
        id,
        input.serverId,
        input.reportType,
        input.periodKey,
        input.periodStart,
        input.periodEnd,
        input.timezone,
        JSON.stringify(input.summary),
        input.discordChannelId,
        deliveryStatus
      );

    return {
      id,
      deliveryStatus: existing?.deliveryStatus === 'SENT' ? 'SENT' : deliveryStatus,
    };
  }

  public markPeriodReportDelivery(
    reportId: string,
    status: 'SENT' | 'FAILED',
    errorMessage?: string | null
  ): void {
    this.db
      .prepare(
        `UPDATE period_reports SET
          delivery_status = ?,
          delivery_error = ?,
          retry_count = CASE WHEN ? = 'FAILED' THEN retry_count + 1 ELSE retry_count END,
          published_at = CASE WHEN ? = 'SENT' THEN datetime('now') ELSE published_at END
         WHERE id = ?`
      )
      .run(status, errorMessage ?? null, status, status, reportId);
  }

  public listLastSentPeriodReports(
    serverId: string
  ): Record<PeriodReportType, { periodKey: string; publishedAt: string | null } | null> {
    const out: Record<PeriodReportType, { periodKey: string; publishedAt: string | null } | null> = {
      DAILY: null,
      WEEKLY: null,
      MONTHLY: null,
    };
    for (const type of ['DAILY', 'WEEKLY', 'MONTHLY'] as PeriodReportType[]) {
      const row = this.db
        .prepare(
          `SELECT period_key, published_at FROM period_reports
           WHERE server_id = ? AND report_type = ? AND delivery_status = 'SENT'
           ORDER BY generated_at DESC LIMIT 1`
        )
        .get(serverId, type) as { period_key: string; published_at: string | null } | undefined;
      if (row) {
        out[type] = { periodKey: row.period_key, publishedAt: row.published_at };
      }
    }
    return out;
  }
}
