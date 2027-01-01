import { Router } from 'express';
import { z } from 'zod';
import { askFaqSchema, botIncomingMessageSchema, botMemberJoinSchema, createTicketSchema } from '@league-mod/shared';
import type { AppEnv } from '../config/env.js';
import { getProviderKeyAvailability } from '../config/env.js';
import type { AiAdminBrainService } from '../ai/adminBrain.js';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { CaseRepository } from '../db/repositories/caseRepo.js';
import type { CommunityRepository } from '../db/repositories/communityRepo.js';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import type { FeedbackRepository } from '../db/repositories/feedbackRepo.js';
import type { MemberRepository } from '../db/repositories/memberRepo.js';
import type { ReportRepository } from '../db/repositories/reportRepo.js';
import type { RuleRepository } from '../db/repositories/ruleRepo.js';
import type { AiModerationEngine } from '../ai/moderationEngine.js';
import { ProviderNotConfiguredError } from '../ai/providers.js';
import type { BotBridgeService } from '../services/botBridge.js';
import type { RaidDetectorService } from '../services/raidDetector.js';
import { getCompletedPeriodBounds } from '../utils/timeUtils.js';

const heartbeatSchema = z.object({
  serverId: z.string().trim().min(1),
  botOnline: z.boolean().default(true),
  connectionState: z.enum(['online', 'offline', 'reconnecting', 'unknown']).optional(),
  disconnectReason: z.string().trim().max(400).nullable().optional(),
  botLatencyMs: z.number().int().min(0).nullable().optional(),
  botUsername: z.string().trim().nullable().optional(),
  guildName: z.string().trim().nullable().optional(),
  guildChannels: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.number().int(),
        parentName: z.string().nullable().optional(),
      })
    )
    .optional(),
  guildRoles: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        color: z.number().int(),
        position: z.number().int(),
      })
    )
    .optional(),
});

const actionResultSchema = z.object({
  success: z.boolean(),
  discordReferenceId: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
});

const commandResultSchema = z.object({
  status: z.enum(['COMPLETED', 'FAILED']),
  result: z.record(z.unknown()).nullable().optional(),
  errorMessage: z.string().nullable().optional(),
});

export function createBotRoutes(deps: {
  env: AppEnv;
  authRepo: AuthRepository;
  configRepo: ConfigRepository;
  ruleRepo: RuleRepository;
  caseRepo: CaseRepository;
  reportRepo: ReportRepository;
  feedbackRepo?: FeedbackRepository;
  memberRepo?: MemberRepository;
  communityRepo?: CommunityRepository;
  adminBrain?: AiAdminBrainService;
  raidDetector?: RaidDetectorService;
  aiEngine: AiModerationEngine;
  botBridge: BotBridgeService;
  ensureServer: (serverId: string) => void;
}) {
  const router = Router();

  router.get('/config', (req, res) => {
    const requestedServerId =
      typeof req.query.serverId === 'string' && req.query.serverId.trim()
        ? req.query.serverId.trim()
        : deps.configRepo.getPrimaryServerId(deps.env.discordGuildId);

    deps.ensureServer(requestedServerId);
    const botConfig = deps.configRepo.getBotConfig(requestedServerId)!;
    const aiConfig = deps.configRepo.getAiConfig(
      requestedServerId,
      getProviderKeyAvailability(deps.env)
    )!;
    const activeRules = deps.ruleRepo.list(requestedServerId, { onlyEnabled: true });
    const pendingCommands = deps.authRepo.listPendingBotCommands(requestedServerId);
    const embedTemplates = deps.configRepo.listEmbedTemplates(requestedServerId);

    res.json({
      serverId: requestedServerId,
      botConfig,
      aiConfig,
      activeRules,
      embedTemplates,
      pendingCommands,
      dashboardBaseUrl: deps.env.webAppUrl,
    });
  });

  router.post('/heartbeat', (req, res) => {
    const parsed = heartbeatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const { serverId, ...status } = parsed.data;
    deps.ensureServer(serverId);
    deps.configRepo.updateBotRuntimeStatus(serverId, status, true);
    const updatedCfg = deps.configRepo.getBotConfig(serverId)!;

    deps.botBridge.broadcastDashboardEvent('bot_status', {
      serverId,
      botOnline: updatedCfg.botOnline,
      connectionState: updatedCfg.connectionState,
      disconnectReason: updatedCfg.disconnectReason,
      botLatencyMs: updatedCfg.botLatencyMs,
      lastHeartbeatAt: updatedCfg.lastHeartbeatAt,
    });

    const pendingCommands = deps.authRepo.listPendingBotCommands(serverId);
    res.json({ ok: true, pendingCommands });
  });

  router.post('/events/message', async (req, res) => {
    const parsed = botIncomingMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const msg = parsed.data;
    deps.ensureServer(msg.serverId);

    const botConfig = deps.configRepo.getBotConfig(msg.serverId)!;
    const aiConfig = deps.configRepo.getAiConfig(
      msg.serverId,
      getProviderKeyAvailability(deps.env)
    )!;

    // Enforce channel & monitoring policy server-side
    if (!botConfig.monitoringEnabled) {
      res.json({ processed: false, reason: 'monitoring_disabled' });
      return;
    }
    if (botConfig.excludedChannelIds.includes(msg.channelId)) {
      res.json({ processed: false, reason: 'channel_excluded' });
      return;
    }
    if (
      !botConfig.monitorAllChannelsExceptExcluded &&
      !botConfig.monitoredChannelIds.includes(msg.channelId)
    ) {
      res.json({ processed: false, reason: 'channel_not_monitored' });
      return;
    }

    // Record telemetry & user observation
    deps.configRepo.touchBotActivity(msg.serverId);
    deps.caseRepo.recordObservedMessage({
      serverId: msg.serverId,
      channelId: msg.channelId,
      messageId: msg.messageId,
      discordUserId: msg.discordUserId,
      username: msg.discordUsername,
      displayName: msg.discordDisplayName ?? null,
      avatarUrl: msg.avatarUrl ?? null,
      contentExcerpt: msg.content,
      wasFlagged: false,
      timezone: botConfig.dailyReportTimezone,
    });

    const activeRules = deps.ruleRepo.list(msg.serverId, { onlyEnabled: true });
    const feedbackGuidance = deps.feedbackRepo
      ? deps.feedbackRepo.getGuidanceExamplesForServer(msg.serverId, 8)
      : [];
    const memberProfile = deps.memberRepo
      ? deps.memberRepo.getMemberProfile(msg.serverId, msg.discordUserId)
      : null;

    try {
      const evaluation = await deps.aiEngine.evaluateMessage({
        serverId: msg.serverId,
        discordUserId: msg.discordUserId,
        discordUsername: msg.discordUsername,
        channelId: msg.channelId,
        channelName: msg.channelName,
        messageId: msg.messageId,
        content: msg.content,
        contextMessages: msg.contextMessages,
        spamSignals: msg.spamSignals ?? null,
        attachments: msg.attachments,
        feedbackGuidance,
        memberHistorySummary: memberProfile
          ? {
              confirmedViolations: memberProfile.confirmedViolations,
              warningCount: memberProfile.warningCount,
              totalTimeouts: memberProfile.totalTimeouts,
              falsePositiveCount: memberProfile.falsePositiveCount,
            }
          : undefined,
        aiConfig,
        botConfig,
        activeRules,
        countRecentViolations: (ruleId, windowHours) =>
          deps.caseRepo.countRecentUserViolations(
            msg.serverId,
            msg.discordUserId,
            ruleId,
            windowHours
          ),
      });

      if (evaluation.promptInjectionReport.detected) {
        deps.authRepo.writeAuditLog({
          serverId: msg.serverId,
          actorUsername: msg.discordUsername,
          actorType: 'BOT',
          action: 'PROMPT_INJECTION_DETECTED',
          entityType: 'message',
          entityId: msg.messageId,
          afterData: {
            patterns: evaluation.promptInjectionReport.patterns,
            riskScore: evaluation.promptInjectionReport.riskScore,
          },
        });
      }

      if (evaluation.outcome !== 'VIOLATION_DETECTED' || !evaluation.decision) {
        res.json({
          processed: true,
          violation: false,
          outcome: evaluation.outcome,
          reason: evaluation.reason ?? null,
        });
        return;
      }

      const d = evaluation.decision;
      const created = deps.caseRepo.createCaseWithOptionalAction({
        serverId: msg.serverId,
        discordUserId: msg.discordUserId,
        discordUsername: msg.discordUsername,
        discordDisplayName: msg.discordDisplayName ?? null,
        channelId: msg.channelId,
        channelName: msg.channelName,
        messageId: msg.messageId,
        originalMessage: msg.content,
        contextSnapshot: msg.contextMessages,
        evasionSignals: evaluation.evasionAnalysis,
        spamSignals: msg.spamSignals ?? null,
        ruleId: d.rule.id,
        ruleCodeSnapshot: d.rule.ruleCode,
        ruleNameSnapshot: d.rule.name,
        ruleSnapshot: d.rule as unknown as Record<string, unknown>,
        punishmentPolicyId: d.policy.id,
        configuredPunishmentSnapshot: d.policy as unknown as Record<string, unknown>,
        escalationLevel: d.escalationLevel,
        recommendedAction: d.effectiveAction,
        recommendedDurationMinutes: d.effectiveDurationMinutes,
        actionTaken: d.actionTakenLabel,
        status: d.caseStatus,
        confidenceScore: d.confidenceScore,
        aiExplanation: d.aiExplanation,
        aiProvider: aiConfig.provider,
        aiModel: aiConfig.model,
        promptVersion: evaluation.promptVersion,
        promptInjectionDetected: evaluation.promptInjectionReport.detected,
        detectedLanguage: d.detectedLanguage,
        requiresAdminApproval: d.requiresAdminApproval,
        timezone: botConfig.dailyReportTimezone,
        pendingAction: d.shouldAutoExecute
          ? {
              actionType: d.effectiveAction,
              durationMinutes: d.effectiveDurationMinutes,
              reason: `[${d.rule.ruleCode}] ${d.rule.name} (Confidence ${(
                d.confidenceScore * 100
              ).toFixed(0)}%)`,
              status: 'PENDING',
              executedByType: 'AI_BOT',
            }
          : undefined,
      });

      deps.authRepo.writeAuditLog({
        serverId: msg.serverId,
        actorUsername: 'AI Moderation Engine',
        actorType: 'BOT',
        action: d.shouldAutoExecute ? 'AI_AUTO_MODERATE' : 'AI_QUEUE_REVIEW',
        entityType: 'moderation_case',
        entityId: created.moderationCase.id,
        afterData: {
          caseNumber: created.moderationCase.caseNumber,
          ruleCode: d.rule.ruleCode,
          recommendedAction: d.effectiveAction,
          confidenceScore: d.confidenceScore,
        },
      });

      deps.botBridge.broadcastDashboardEvent('new_case', {
        serverId: msg.serverId,
        caseId: created.moderationCase.id,
        caseNumber: created.moderationCase.caseNumber,
        status: created.moderationCase.status,
      });

      res.json({
        processed: true,
        violation: true,
        moderationCase: created.moderationCase,
        executeAction: created.action
          ? {
              actionId: created.action.id,
              actionType: created.action.actionType,
              durationMinutes: created.action.durationMinutes,
              deleteMessage: d.deleteMessage,
              notifyUserDm: d.notifyUserDm && botConfig.sendDmOnPunishment,
              reason: created.action.reason,
            }
          : null,
        modLogChannelId: botConfig.modLogChannelId,
        logPendingReviewsToModChannel: botConfig.logPendingReviewsToModChannel,
        systemLanguage: botConfig.systemLanguage,
        resultGifEnabled: botConfig.resultGifEnabled,
        resultGifUrl: botConfig.resultGifUrl,
        dashboardCaseUrl: `${deps.env.webAppUrl}/cases?open=${created.moderationCase.id}`,
      });
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        console.warn(`[ai] ${err.message}`);
        // Signal a retryable provider configuration failure to the bot queue.
        // Do not acknowledge the message as processed while AI is unavailable.
        res.status(503).json({
          processed: false,
          violation: false,
          aiConfigured: false,
          retryable: true,
          error: err.message,
        });
        return;
      }
      const errorMessage = err instanceof Error ? err.message : 'AI evaluation failed';
      console.error('[bot-events] AI evaluation error:', errorMessage);
      // Preserve provider backpressure signals so the bot can cool down and retry
      // queued messages instead of treating quota exhaustion as a completed review.
      const providerRateLimited = /API error \(429\)/i.test(errorMessage);
      const providerUnavailable = /API error \(503\)|overloaded|temporarily unavailable/i.test(errorMessage);
      res.status(providerRateLimited ? 429 : providerUnavailable ? 503 : 500).json({
        error: errorMessage,
        retryable: providerRateLimited || providerUnavailable,
      });
    }
  });

  router.post('/actions/:actionId/result', (req, res) => {
    const parsed = actionResultSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const action = deps.caseRepo.getActionById(req.params.actionId);
    if (!action) {
      res.status(404).json({ error: 'Action not found' });
      return;
    }

    const botConfig = deps.configRepo.getBotConfig(action.serverId);
    deps.configRepo.touchBotActivity(action.serverId);
    let disposition: ReturnType<CaseRepository['markActionExecuted']>;
    try {
      disposition = deps.caseRepo.markActionExecuted({
        actionId: action.id,
        success: parsed.data.success,
        discordReferenceId: parsed.data.discordReferenceId ?? null,
        errorMessage: parsed.data.errorMessage ?? null,
        timezone: botConfig?.dailyReportTimezone ?? 'UTC',
      });
    } catch (err) {
      console.error('[bot-results] Action result persistence failed', { actionId: action.id }, err);
      throw err;
    }
    console.info('[bot-results] Action result', {
      actionId: action.id, caseId: action.caseId, serverId: action.serverId, disposition,
    });
    if (disposition === 'NOT_FOUND' || disposition === 'CONFLICT') {
      res.status(disposition === 'NOT_FOUND' ? 404 : 409).json({ error: disposition });
      return;
    }
    if (disposition === 'DUPLICATE') {
      res.json({ ok: true });
      return;
    }

    deps.botBridge.broadcastDashboardEvent('case_updated', {
      serverId: action.serverId,
      caseId: action.caseId,
    });

    res.json({ ok: true });
  });

  router.post('/commands/:commandId/result', (req, res) => {
    const parsed = commandResultSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const commandId = req.params.commandId;
    console.info('[bot-results] Command result received', { commandId, status: parsed.data.status });
    try {
      deps.authRepo.completeBotCommand(
        commandId,
        parsed.data.status,
        parsed.data.result ?? null,
        parsed.data.errorMessage ?? null
      );
      console.info('[bot-results] Command result saved', { commandId, status: parsed.data.status });
    } catch (err) {
      console.error('[bot-results] Command result persistence failed', { commandId }, err);
      throw err;
    }

    const result = parsed.data.result ?? {};
    if (typeof result.reportId === 'string') {
      deps.reportRepo.markReportDelivery(
        result.reportId,
        parsed.data.status === 'COMPLETED' ? 'SENT' : 'FAILED',
        typeof result.discordMessageId === 'string' ? result.discordMessageId : null,
        parsed.data.errorMessage ?? null
      );
      deps.botBridge.broadcastDashboardEvent('daily_report', {
        reportId: result.reportId,
        deliveryStatus: parsed.data.status === 'COMPLETED' ? 'SENT' : 'FAILED',
      });
    }

    if (
      parsed.data.status === 'COMPLETED' &&
      typeof result.serverId === 'string' &&
      Array.isArray(result.channels)
    ) {
      deps.configRepo.updateBotRuntimeStatus(result.serverId, {
        guildName: typeof result.guildName === 'string' ? result.guildName : null,
        guildChannels: result.channels as Array<{
          id: string;
          name: string;
          type: number;
          parentName?: string | null;
        }>,
        guildRoles: Array.isArray(result.roles)
          ? (result.roles as Array<{ id: string; name: string; color: number; position: number }>)
          : undefined,
      });
      deps.botBridge.broadcastDashboardEvent('guild_metadata', {
        serverId: result.serverId,
      });
    }

    res.json({ ok: true });
  });

  // --- Phase 2 Bot Events: Member Join (Welcome + Raid Detection) ---
  router.post('/events/member-join', (req, res) => {
    const parsed = botMemberJoinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const evt = parsed.data;
    deps.ensureServer(evt.serverId);

    if (deps.memberRepo) {
      deps.memberRepo.upsertMemberSeen({
        serverId: evt.serverId,
        discordUserId: evt.discordUserId,
        username: evt.discordUsername,
        displayName: evt.discordDisplayName ?? null,
        avatarUrl: evt.avatarUrl ?? null,
      });
    }

    const welcomeConfig = deps.communityRepo
      ? deps.communityRepo.getWelcomeConfig(evt.serverId)
      : null;

    let raidAlert: { detected: boolean; event?: unknown; alertChannelId?: string | null } = {
      detected: false,
    };

    if (deps.communityRepo && deps.raidDetector) {
      const raidCfg = deps.communityRepo.getRaidConfig(evt.serverId);
      if (raidCfg.enabled) {
        const detection = deps.raidDetector.recordMemberJoin({
          serverId: evt.serverId,
          userId: evt.discordUserId,
          joinThreshold: raidCfg.joinThreshold,
          joinWindowSeconds: raidCfg.joinWindowSeconds,
        });
        if (detection.isRaidDetected) {
          const saved = deps.communityRepo.recordRaidEvent({
            serverId: evt.serverId,
            eventType: 'JOIN_BURST',
            severity: 'CRITICAL',
            memberCount: detection.joinCount,
            windowSeconds: detection.windowSeconds,
            details: { latestUserId: evt.discordUserId, latestUsername: evt.discordUsername },
          });
          deps.botBridge.broadcastDashboardEvent('raid_status', {
            serverId: evt.serverId,
            eventType: 'JOIN_BURST',
            joinCount: detection.joinCount,
          });
          raidAlert = {
            detected: true,
            event: saved,
            alertChannelId: raidCfg.autoAlertEnabled ? raidCfg.alertChannelId : null,
          };
        }
      }
    }

    res.json({ ok: true, welcomeConfig, raidAlert });
  });

  // --- Phase 2 Bot Event: FAQ Assistant ---
  router.post('/events/faq-ask', async (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    const parsed = askFaqSchema.safeParse(req.body);
    if (!serverId || !parsed.success || !deps.adminBrain) {
      res.status(400).json({ error: 'Invalid FAQ query payload' });
      return;
    }
    deps.ensureServer(serverId);
    const answer = await deps.adminBrain.answerFaqQuestion({
      serverId,
      question: parsed.data.question,
      language: parsed.data.language,
    });
    res.json(answer);
  });

  // --- Phase 2 Bot Event: Support Ticket Creation ---
  router.post('/events/ticket-create', (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    const parsed = createTicketSchema.safeParse(req.body);
    if (!serverId || !parsed.success || !deps.communityRepo || !deps.adminBrain) {
      res.status(400).json({ error: 'Invalid ticket payload' });
      return;
    }
    deps.ensureServer(serverId);
    const existingOpen = deps.communityRepo.findOpenTicketForUser(
      serverId,
      parsed.data.discordUserId
    );
    if (existingOpen) {
      res.status(409).json({
        error: 'User already has an open support ticket',
        existingTicket: existingOpen,
      });
      return;
    }
    const created = deps.communityRepo.createTicket({
      serverId,
      ...parsed.data,
    });
    const analysis = deps.adminBrain.analyzeTicket({
      serverId,
      subject: parsed.data.subject,
      messages: [{ authorUsername: parsed.data.discordUsername, content: parsed.data.initialMessage }],
    });
    const updated = deps.communityRepo.updateTicket(serverId, created.ticket.id, {
      category: parsed.data.category === 'General' ? analysis.category : parsed.data.category,
      summary: analysis.summary,
      suggestedReply: analysis.suggestedReply,
    });
    deps.botBridge.broadcastDashboardEvent('ticket_updated', { serverId, ticketId: created.ticket.id });
    res.status(201).json({ ticket: updated });
  });

  // --- Ticket Panel Config & Discord Ticket Channel Sync ---
  router.get('/ticket-panel', (req, res) => {
    const serverId =
      typeof req.query.serverId === 'string' && req.query.serverId.trim()
        ? req.query.serverId.trim()
        : deps.configRepo.getPrimaryServerId(deps.env.discordGuildId);
    if (!deps.communityRepo) {
      res.status(500).json({ error: 'Community repository unavailable' });
      return;
    }
    deps.ensureServer(serverId);
    res.json({ panel: deps.communityRepo.getTicketPanelConfig(serverId) });
  });

  router.put('/ticket-panel', (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    if (!serverId || !deps.communityRepo) {
      res.status(400).json({ error: 'serverId is required' });
      return;
    }
    deps.ensureServer(serverId);
    const panel = deps.communityRepo.upsertTicketPanelConfig(serverId, {
      channelId: typeof req.body?.channelId === 'string' ? req.body.channelId : null,
      messageId: typeof req.body?.messageId === 'string' ? req.body.messageId : null,
      customMessage: typeof req.body?.customMessage === 'string' ? req.body.customMessage : null,
    });
    res.json({ panel });
  });

  router.post('/events/ticket-message', (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';
    const authorId = typeof req.body?.authorId === 'string' ? req.body.authorId.trim() : '';
    const authorUsername = typeof req.body?.authorUsername === 'string' ? req.body.authorUsername.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!serverId || !channelId || !authorId || !content || !deps.communityRepo) {
      res.status(400).json({ error: 'Invalid ticket message payload' });
      return;
    }
    const ticket = deps.communityRepo.findTicketByChannelId(serverId, channelId);
    if (!ticket || ticket.status === 'CLOSED') {
      res.json({ tracked: false });
      return;
    }
    const msg = deps.communityRepo.addTicketMessage({
      serverId,
      ticketId: ticket.id,
      authorType: 'USER',
      authorId,
      authorUsername: authorUsername || 'DiscordUser',
      content: content.slice(0, 3000),
    });
    deps.botBridge.broadcastDashboardEvent('ticket_updated', { serverId, ticketId: ticket.id });
    res.json({ tracked: true, ticketId: ticket.id, message: msg });
  });

  router.post('/events/ticket-close', (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    const ticketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId.trim() : '';
    const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';
    const closedById = typeof req.body?.closedById === 'string' ? req.body.closedById.trim() : 'system';
    const closedByUsername =
      typeof req.body?.closedByUsername === 'string' && req.body.closedByUsername.trim()
        ? req.body.closedByUsername.trim()
        : 'Staff';
    if (!serverId || (!ticketId && !channelId) || !deps.communityRepo) {
      res.status(400).json({ error: 'serverId and ticketId or channelId are required' });
      return;
    }
    const target = ticketId
      ? deps.communityRepo.getTicketDetail(serverId, ticketId)?.ticket ?? null
      : deps.communityRepo.findTicketByChannelId(serverId, channelId);
    if (!target) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (target.status === 'CLOSED') {
      res.json({ ticket: target, alreadyClosed: true });
      return;
    }
    deps.communityRepo.addTicketMessage({
      serverId,
      ticketId: target.id,
      authorType: 'ADMIN',
      authorId: closedById,
      authorUsername: closedByUsername,
      content: `تم إغلاق التذكرة بواسطة ${closedByUsername}`,
    });
    const updated = deps.communityRepo.updateTicket(serverId, target.id, { status: 'CLOSED' });
    deps.botBridge.broadcastDashboardEvent('ticket_updated', { serverId, ticketId: target.id });
    res.json({ ticket: updated, alreadyClosed: false });
  });

  // --- Bot Reports Setup / Settings / Generate / Delivery ---
  router.post('/reports/setup', (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    if (!serverId) {
      res.status(400).json({ error: 'serverId is required' });
      return;
    }
    deps.ensureServer(serverId);
    const updated = deps.configRepo.updateBotConfig(serverId, {
      ...(typeof req.body.channelId === 'string' ? { dailyReportChannelId: req.body.channelId } : {}),
      ...(typeof req.body.daily === 'boolean' ? { dailyReportEnabled: req.body.daily } : {}),
      ...(typeof req.body.weekly === 'boolean' ? { weeklyReportEnabled: req.body.weekly } : {}),
      ...(typeof req.body.monthly === 'boolean' ? { monthlyReportEnabled: req.body.monthly } : {}),
      ...(typeof req.body.timezone === 'string' && req.body.timezone.trim()
        ? { dailyReportTimezone: req.body.timezone.trim() }
        : {}),
      ...(typeof req.body.time === 'string' && /^\d{2}:\d{2}$/.test(req.body.time)
        ? { dailyReportTime: req.body.time }
        : {}),
    });
    res.json({
      config: {
        channelId: updated.dailyReportChannelId,
        daily: updated.dailyReportEnabled,
        weekly: Boolean(updated.weeklyReportEnabled),
        monthly: Boolean(updated.monthlyReportEnabled),
        timezone: updated.dailyReportTimezone,
        time: updated.dailyReportTime,
      },
    });
  });

  router.get('/reports/settings', (req, res) => {
    const serverId =
      typeof req.query.serverId === 'string' && req.query.serverId.trim()
        ? req.query.serverId.trim()
        : deps.configRepo.getPrimaryServerId(deps.env.discordGuildId);
    deps.ensureServer(serverId);
    const cfg = deps.configRepo.getBotConfig(serverId)!;
    const lastSent = deps.reportRepo.listLastSentPeriodReports(serverId);
    res.json({
      config: {
        channelId: cfg.dailyReportChannelId,
        daily: cfg.dailyReportEnabled,
        weekly: Boolean(cfg.weeklyReportEnabled),
        monthly: Boolean(cfg.monthlyReportEnabled),
        timezone: cfg.dailyReportTimezone || 'Africa/Algiers',
        time: cfg.dailyReportTime,
      },
      lastSent,
    });
  });

  router.post('/reports/generate', (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId.trim() : '';
    const reportType = String(req.body?.reportType || 'DAILY').toUpperCase() as
      | 'DAILY'
      | 'WEEKLY'
      | 'MONTHLY';
    if (!serverId || !['DAILY', 'WEEKLY', 'MONTHLY'].includes(reportType)) {
      res.status(400).json({ error: 'Invalid serverId or reportType' });
      return;
    }
    deps.ensureServer(serverId);
    const cfg = deps.configRepo.getBotConfig(serverId)!;
    const tz = cfg.dailyReportTimezone || 'Africa/Algiers';
    const bounds = getCompletedPeriodBounds(reportType, new Date(), tz);
    const summary = deps.reportRepo.buildPeriodReportSummary({
      serverId,
      reportType,
      periodKey: bounds.periodKey,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      prevStartDate: bounds.prevStartDate,
      prevEndDate: bounds.prevEndDate,
      timezone: tz,
    });
    const isTest = Boolean(req.body?.isTest);
    const record = isTest
      ? null
      : deps.reportRepo.upsertPeriodReport({
          serverId,
          reportType,
          periodKey: bounds.periodKey,
          periodStart: bounds.startDate,
          periodEnd: bounds.endDate,
          timezone: tz,
          discordChannelId: cfg.dailyReportChannelId,
          summary,
        });
    res.json({
      reportId: record?.id ?? null,
      channelId: cfg.dailyReportChannelId,
      summary,
    });
  });

  router.post('/reports/:reportId/delivery', (req, res) => {
    const reportId = String(req.params.reportId || '').trim();
    const status = req.body?.status === 'SENT' ? 'SENT' : 'FAILED';
    const errorMessage = typeof req.body?.errorMessage === 'string' ? req.body.errorMessage : null;
    if (!reportId) {
      res.status(400).json({ error: 'reportId is required' });
      return;
    }
    deps.reportRepo.markPeriodReportDelivery(reportId, status, errorMessage);
    res.json({ ok: true });
  });

  // --- Administrator Punishment DM Notification Idempotency ---
  router.post('/cases/:caseId/admin-notify-claim', (req, res) => {
    const caseId = String(req.params.caseId || '').trim();
    const roleId = typeof req.body?.roleId === 'string' ? req.body.roleId.trim() : '';
    if (!caseId || !roleId) {
      res.status(400).json({ error: 'caseId and roleId are required' });
      return;
    }

    const mc = deps.caseRepo.getById(caseId);
    if (!mc) {
      res.status(404).json({ error: 'Moderation case not found' });
      return;
    }

    if (mc.status !== 'APPROVED') {
      res.json({ shouldNotify: false, reason: 'CASE_NOT_APPROVED' });
      return;
    }

    const claimed = deps.authRepo.claimAdminPunishmentNotification({
      caseId: mc.id,
      serverId: mc.serverId,
      targetDiscordUserId: mc.discordUserId,
      targetUsername: mc.discordUsername,
      roleId,
    });

    if (!claimed) {
      res.json({ shouldNotify: false, reason: 'ALREADY_CLAIMED_OR_SENT' });
      return;
    }

    res.json({
      shouldNotify: true,
      caseData: {
        caseId: mc.id,
        caseNumber: mc.caseNumber,
        discordUserId: mc.discordUserId,
        discordUsername: mc.discordUsername,
        actionType: mc.actionTaken,
        reason: mc.reviewNote || mc.aiExplanation,
        durationMinutes: mc.recommendedDurationMinutes,
        moderatorName: mc.reviewedByUsername ?? 'Admin',
        caseUrl: `${deps.env.webAppUrl}/cases?open=${mc.id}`,
      },
    });
  });

  router.post('/cases/:caseId/admin-notify-result', (req, res) => {
    const caseId = String(req.params.caseId || '').trim();
    const status = String(req.body?.status || 'FAILED') as 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_RECIPIENTS';
    const recipientsCount = Number(req.body?.recipientsCount ?? 0);
    const deliveredCount = Number(req.body?.deliveredCount ?? 0);
    const errors = Array.isArray(req.body?.errors) ? req.body.errors : [];

    deps.authRepo.recordAdminPunishmentNotificationResult({
      caseId,
      status,
      recipientsCount,
      deliveredCount,
      errors,
    });
    res.json({ ok: true });
  });

  return router;
}
