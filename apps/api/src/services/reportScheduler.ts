import type { DailyReport, PeriodReportType } from '@league-mod/shared';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import type { ReportRepository } from '../db/repositories/reportRepo.js';
import type { CaseRepository } from '../db/repositories/caseRepo.js';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { BotBridgeService } from './botBridge.js';
import {
  formatDateInTimezone,
  formatTimeInTimezone,
  getCompletedPeriodBounds,
} from '../utils/timeUtils.js';

export class ReportSchedulerService {
  private timer: NodeJS.Timeout | null = null;
  private lastPurgeHourKey = '';
  private ticking = false;

  constructor(
    private readonly deps: {
      configRepo: ConfigRepository;
      reportRepo: ReportRepository;
      caseRepo: CaseRepository;
      authRepo: AuthRepository;
      botBridge: BotBridgeService;
    }
  ) {}

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
    this.timer.unref();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async tick(now = new Date()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      this.deps.configRepo.markStaleBotsOffline(45);

      const serverIds = this.deps.configRepo.listAllServerIds();
      const hourKey = now.toISOString().slice(0, 13);
      const shouldRunRetention = hourKey !== this.lastPurgeHourKey;
      if (shouldRunRetention) this.lastPurgeHourKey = hourKey;

      for (const serverId of serverIds) {
        const botCfg = this.deps.configRepo.getBotConfig(serverId);
        if (!botCfg) continue;

        if (shouldRunRetention) {
          const purged = this.deps.caseRepo.purgeExpiredMessages(
            serverId,
            botCfg.messageRetentionDays
          );
          if (purged.deletedRecords > 0 || purged.anonymizedCases > 0) {
            this.deps.authRepo.writeAuditLog({
              serverId,
              actorUsername: 'System Scheduler',
              actorType: 'SYSTEM',
              action: 'RETENTION_PURGE',
              entityType: 'message_records',
              afterData: purged,
            });
          }
        }

        const tz = botCfg.dailyReportTimezone || 'Africa/Algiers';
        const localTime = formatTimeInTimezone(now, tz);
        if (localTime < botCfg.dailyReportTime) continue;

        // Legacy daily_reports table for Dashboard compatibility
        if (botCfg.dailyReportEnabled) {
          const localDate = formatDateInTimezone(now, tz);
          const existingDaily = this.deps.reportRepo.getByDate(serverId, localDate);
          if (!existingDaily) {
            this.generateAndDispatchDailyReport(serverId, {
              reportDate: localDate,
              publishToDiscord: false,
            });
          }
        }

        // Scheduled completed Period Reports (DAILY / WEEKLY / MONTHLY)
        const dueTypes: Array<{ enabled: boolean; type: PeriodReportType }> = [
          { enabled: Boolean(botCfg.dailyReportEnabled), type: 'DAILY' },
          { enabled: Boolean(botCfg.weeklyReportEnabled), type: 'WEEKLY' },
          { enabled: Boolean(botCfg.monthlyReportEnabled), type: 'MONTHLY' },
        ];

        for (const item of dueTypes) {
          if (!item.enabled) continue;
          const bounds = getCompletedPeriodBounds(item.type, now, tz);
          const existing = this.deps.reportRepo.getPeriodReport(serverId, item.type, bounds.periodKey);
          if (existing?.deliveryStatus === 'SENT') continue;
          if (existing && existing.deliveryStatus === 'PENDING') continue;
          if (existing && existing.deliveryStatus === 'FAILED' && existing.retryCount >= 3) continue;

          const summary = this.deps.reportRepo.buildPeriodReportSummary({
            serverId,
            reportType: item.type,
            periodKey: bounds.periodKey,
            startDate: bounds.startDate,
            endDate: bounds.endDate,
            prevStartDate: bounds.prevStartDate,
            prevEndDate: bounds.prevEndDate,
            timezone: tz,
          });
          const saved = this.deps.reportRepo.upsertPeriodReport({
            serverId,
            reportType: item.type,
            periodKey: bounds.periodKey,
            periodStart: bounds.startDate,
            periodEnd: bounds.endDate,
            timezone: tz,
            discordChannelId: botCfg.dailyReportChannelId,
            summary,
          });
          if (botCfg.dailyReportChannelId && saved.deliveryStatus !== 'SENT') {
            this.deps.botBridge.dispatchCommand(serverId, 'PUBLISH_PERIOD_REPORT', {
              reportId: saved.id,
              channelId: botCfg.dailyReportChannelId,
              summary,
            });
          }
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  public generateAndDispatchDailyReport(
    serverId: string,
    options?: { reportDate?: string; publishToDiscord?: boolean }
  ): { report: DailyReport; commandDispatched: boolean } {
    const botCfg = this.deps.configRepo.getBotConfig(serverId);
    if (!botCfg) {
      throw new Error(`Server ${serverId} not found`);
    }

    const reportDate =
      options?.reportDate || formatDateInTimezone(new Date(), botCfg.dailyReportTimezone);

    const summary = this.deps.reportRepo.buildSummaryForRange({
      serverId,
      reportDate,
      timezone: botCfg.dailyReportTimezone,
      days: 1,
    });

    const report = this.deps.reportRepo.upsertDailyReport({
      serverId,
      reportDate,
      timezone: botCfg.dailyReportTimezone,
      discordChannelId: botCfg.dailyReportChannelId,
      summary,
    });

    let commandDispatched = false;
    const shouldPublish = options?.publishToDiscord ?? true;
    if (shouldPublish && botCfg.dailyReportChannelId) {
      this.deps.botBridge.dispatchCommand(serverId, 'PUBLISH_DAILY_REPORT', {
        reportId: report.id,
        channelId: botCfg.dailyReportChannelId,
        report,
      });
      commandDispatched = true;
    }

    this.deps.authRepo.writeAuditLog({
      serverId,
      actorUsername: 'System Scheduler',
      actorType: 'SYSTEM',
      action: 'GENERATE_DAILY_REPORT',
      entityType: 'daily_report',
      entityId: report.id,
      afterData: { reportDate, commandDispatched },
    });

    this.deps.botBridge.broadcastDashboardEvent('daily_report', {
      serverId,
      reportId: report.id,
      reportDate,
    });

    return { report, commandDispatched };
  }
}
