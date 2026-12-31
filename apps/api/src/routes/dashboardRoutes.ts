import { Router } from 'express';
import {
  aiSandboxTestSchema,
  analyzeTextEvasion,
  createAdminSchema,
  createCaseNoteSchema,
  createPunishmentPolicySchema,
  createRuleSchema,
  reorderRulesSchema,
  reviewCaseSchema,
  reverseCaseSchema,
  SEVERE_ACTIONS,
  updateAdminSchema,
  updateAiConfigSchema,
  updateBotConfigSchema,
  updateLanguageSchema,
  updatePunishmentPolicySchema,
  updateResultGifSchema,
  updateRuleSchema,
  upsertEmbedTemplateSchema,
  type EmbedTemplateKey,
} from '@league-mod/shared';
import type { AppEnv } from '../config/env.js';
import { getProviderKeyAvailability } from '../config/env.js';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { CaseRepository } from '../db/repositories/caseRepo.js';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import type { FeedbackRepository } from '../db/repositories/feedbackRepo.js';
import type { PolicyRepository } from '../db/repositories/policyRepo.js';
import type { ReportRepository } from '../db/repositories/reportRepo.js';
import type { RuleRepository } from '../db/repositories/ruleRepo.js';
import type { AiModerationEngine } from '../ai/moderationEngine.js';
import { PROMPT_VERSION } from '../ai/moderationEngine.js';
import { ProviderNotConfiguredError } from '../ai/providers.js';
import type { BotBridgeService } from '../services/botBridge.js';
import type { ReportSchedulerService } from '../services/reportScheduler.js';
import { formatDateInTimezone } from '../utils/timeUtils.js';
import { resolveBotConnectionStatus } from '../utils/botHeartbeat.js';

export function createDashboardRoutes(deps: {
  env: AppEnv;
  authRepo: AuthRepository;
  configRepo: ConfigRepository;
  policyRepo: PolicyRepository;
  ruleRepo: RuleRepository;
  caseRepo: CaseRepository;
  reportRepo: ReportRepository;
  feedbackRepo?: FeedbackRepository;
  aiEngine: AiModerationEngine;
  botBridge: BotBridgeService;
  reportScheduler: ReportSchedulerService;
  ensureServer: (serverId: string) => void;
  requireRole: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>['requireRole'];
}) {
  const router = Router();

  const getServerId = (req: import('express').Request): string => {
    const queryServer =
      typeof req.query.serverId === 'string' && req.query.serverId.trim()
        ? req.query.serverId.trim()
        : null;
    const serverId = queryServer ?? deps.configRepo.getPrimaryServerId(deps.env.discordGuildId);
    deps.ensureServer(serverId);
    return serverId;
  };

  const canAccessServer = (
    req: import('express').Request,
    res: import('express').Response,
    serverId: string,
    allowedRoles?: Array<'OWNER' | 'ADMIN' | 'MODERATOR'>
  ): boolean => {
    const serverRole = req.admin ? deps.authRepo.getRoleForServer(req.admin, serverId) : null;
    if (!serverRole || (allowedRoles && !allowedRoles.includes(serverRole))) {
      res.status(404).json({ error: 'Resource not found.' });
      return false;
    }
    return true;
  };

  // --- Real-time Dashboard Event Stream (SSE) ---
  router.get('/stream', (req, res) => {
    const serverId = getServerId(req);
    if (!canAccessServer(req, res, serverId)) return;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(`event: connected
data: ${JSON.stringify({ ok: true, serverId })}

`);
    deps.botBridge.addSseClient(res, serverId);
  });

  // --- A. Overview ---
  router.get('/overview', (req, res) => {
    const serverId = getServerId(req);
    const botConfig = deps.configRepo.getBotConfig(serverId)!;
    const aiConfig = deps.configRepo.getAiConfig(serverId, getProviderKeyAvailability(deps.env))!;
    const resolved = resolveBotConnectionStatus(botConfig);
    const metrics = deps.reportRepo.getOverviewMetrics(serverId);
    const recent = deps.caseRepo.listCases(serverId, { limit: 10, offset: 0 });

    res.json({
      serverId,
      systemLanguage: botConfig.systemLanguage,
      botStatus: {
        online: resolved.online,
        state: resolved.state,
        disconnectReason: resolved.disconnectReason,
        latencyMs: botConfig.botLatencyMs,
        username: botConfig.botUsername,
        guildName: botConfig.guildName,
        lastHeartbeatAt: botConfig.lastHeartbeatAt,
        lastActivityAt: botConfig.lastActivityAt,
        autoModMode: botConfig.autoModMode,
        monitoringEnabled: botConfig.monitoringEnabled,
      },
      aiStatus: {
        provider: aiConfig.provider,
        model: aiConfig.model,
        apiKeyConfigured: Boolean(aiConfig.providerApiKeyConfigured),
      },
      metrics,
      recentCases: recent.cases,
    });
  });

  // --- B. Rules Management ---
  router.get('/rules', (req, res) => {
    const serverId = getServerId(req);
    const rules = deps.ruleRepo.list(serverId);
    res.json({ rules });
  });

  router.post('/rules', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const parsed = createRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const rule = deps.ruleRepo.create(serverId, parsed.data, req.admin?.id ?? null);
      deps.authRepo.writeAuditLog({
        serverId,
        adminId: req.admin?.id ?? null,
        actorUsername: req.admin!.username,
        actorType: 'ADMIN',
        action: 'CREATE_RULE',
        entityType: 'rule',
        entityId: rule.id,
        afterData: rule as unknown as Record<string, unknown>,
        ipAddress: req.ip ?? null,
      });
      deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'rule_created' });
      res.status(201).json({ rule });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create rule' });
    }
  });

  router.patch('/rules/:id', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const parsed = updateRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const before = deps.ruleRepo.getById(req.params.id);
    if (!before || !canAccessServer(req, res, before.serverId, ['OWNER', 'ADMIN'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Rule not found' });
      return;
    }
    try {
      const updated = deps.ruleRepo.update(req.params.id, parsed.data, req.admin?.id ?? null);
      deps.authRepo.writeAuditLog({
        serverId: before.serverId,
        adminId: req.admin?.id ?? null,
        actorUsername: req.admin!.username,
        actorType: 'ADMIN',
        action: 'UPDATE_RULE',
        entityType: 'rule',
        entityId: before.id,
        beforeData: before as unknown as Record<string, unknown>,
        afterData: updated as unknown as Record<string, unknown>,
        ipAddress: req.ip ?? null,
      });
      deps.botBridge.dispatchCommand(before.serverId, 'SYNC_CONFIG', { reason: 'rule_updated' });
      res.json({ rule: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update rule' });
    }
  });

  router.delete('/rules/:id', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const before = deps.ruleRepo.getById(req.params.id);
    if (!before || !canAccessServer(req, res, before.serverId, ['OWNER', 'ADMIN'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Rule not found' });
      return;
    }
    deps.ruleRepo.deleteOrArchive(req.params.id);
    deps.authRepo.writeAuditLog({
      serverId: before.serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'DELETE_RULE',
      entityType: 'rule',
      entityId: before.id,
      beforeData: before as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(before.serverId, 'SYNC_CONFIG', { reason: 'rule_deleted' });
    res.json({ ok: true });
  });

  router.get('/rules/:id/versions', (req, res) => {
    const rule = deps.ruleRepo.getById(req.params.id);
    if (!rule || !canAccessServer(req, res, rule.serverId)) {
      if (!res.headersSent) res.status(404).json({ error: 'Rule not found' });
      return;
    }
    const versions = deps.ruleRepo.getVersions(req.params.id);
    res.json({ versions });
  });

  router.post('/rules/reorder', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const parsed = reorderRulesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const rules = deps.ruleRepo.reorder(serverId, parsed.data.ruleIds);
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'REORDER_RULES',
      entityType: 'rule',
      afterData: { ruleIds: parsed.data.ruleIds },
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'rules_reordered' });
    res.json({ rules });
  });

  router.post('/rules/restore-defaults', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const rules = deps.ruleRepo.restoreOfficialRules(serverId, req.admin?.id ?? null);
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'RESTORE_OFFICIAL_RULES',
      entityType: 'rule',
      afterData: { count: rules.length },
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'official_rules_restored' });
    res.json({ rules });
  });

  // --- Unified System Language & Result GIF Settings ---
  router.get('/settings/language', (req, res) => {
    const serverId = getServerId(req);
    const cfg = deps.configRepo.getBotConfig(serverId)!;
    res.json({ systemLanguage: cfg.systemLanguage });
  });

  router.put('/settings/language', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const parsed = updateLanguageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const before = deps.configRepo.getBotConfig(serverId)!;
    const updated = deps.configRepo.updateBotConfig(serverId, {
      systemLanguage: parsed.data.systemLanguage,
    });
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_SYSTEM_LANGUAGE',
      entityType: 'bot_configuration',
      entityId: serverId,
      beforeData: { systemLanguage: before.systemLanguage },
      afterData: { systemLanguage: updated.systemLanguage },
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'language_updated' });
    deps.botBridge.broadcastDashboardEvent('language_updated', {
      serverId,
      systemLanguage: updated.systemLanguage,
    });
    res.json({ systemLanguage: updated.systemLanguage, config: updated });
  });

  router.get('/settings/result-gif', (req, res) => {
    const serverId = getServerId(req);
    const cfg = deps.configRepo.getBotConfig(serverId)!;
    res.json({
      resultGifEnabled: cfg.resultGifEnabled,
      resultGifUrl: cfg.resultGifUrl,
    });
  });

  router.put('/settings/result-gif', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const parsed = updateResultGifSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const before = deps.configRepo.getBotConfig(serverId)!;
    const updated = deps.configRepo.updateBotConfig(serverId, {
      resultGifEnabled: parsed.data.resultGifEnabled,
      resultGifUrl: parsed.data.resultGifUrl,
    });
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_RESULT_GIF',
      entityType: 'bot_configuration',
      entityId: serverId,
      beforeData: {
        resultGifEnabled: before.resultGifEnabled,
        resultGifUrl: before.resultGifUrl,
      },
      afterData: {
        resultGifEnabled: updated.resultGifEnabled,
        resultGifUrl: updated.resultGifUrl,
      },
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'result_gif_updated' });
    res.json({
      resultGifEnabled: updated.resultGifEnabled,
      resultGifUrl: updated.resultGifUrl,
      config: updated,
    });
  });

  // --- C. Punishment Policies ---
  router.get('/punishments', (req, res) => {
    const serverId = getServerId(req);
    const policies = deps.policyRepo.list(serverId);
    res.json({ policies });
  });

  router.post('/punishments', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const parsed = createPunishmentPolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const policy = deps.policyRepo.create(serverId, parsed.data);
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'CREATE_POLICY',
      entityType: 'punishment_policy',
      entityId: policy.id,
      afterData: policy as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'policy_created' });
    res.status(201).json({ policy });
  });

  router.patch('/punishments/:id', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const parsed = updatePunishmentPolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const before = deps.policyRepo.getById(req.params.id);
    if (!before || !canAccessServer(req, res, before.serverId, ['OWNER', 'ADMIN'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Punishment policy not found' });
      return;
    }
    const policy = deps.policyRepo.update(req.params.id, parsed.data);
    deps.authRepo.writeAuditLog({
      serverId: before.serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_POLICY',
      entityType: 'punishment_policy',
      entityId: before.id,
      beforeData: before as unknown as Record<string, unknown>,
      afterData: policy as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });
    deps.botBridge.dispatchCommand(before.serverId, 'SYNC_CONFIG', { reason: 'policy_updated' });
    res.json({ policy });
  });

  router.delete('/punishments/:id', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const before = deps.policyRepo.getById(req.params.id);
    if (!before || !canAccessServer(req, res, before.serverId, ['OWNER', 'ADMIN'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Punishment policy not found' });
      return;
    }
    try {
      const outcome = deps.policyRepo.deleteOrArchive(req.params.id);
      deps.authRepo.writeAuditLog({
        serverId: before.serverId,
        adminId: req.admin?.id ?? null,
        actorUsername: req.admin!.username,
        actorType: 'ADMIN',
        action: 'DELETE_POLICY',
        entityType: 'punishment_policy',
        entityId: before.id,
        beforeData: before as unknown as Record<string, unknown>,
        ipAddress: req.ip ?? null,
      });
      res.json({ ok: true, ...outcome });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cannot delete policy' });
    }
  });

  // --- D. Moderation Cases ---
  router.get('/cases', (req, res) => {
    const serverId = getServerId(req);
    const result = deps.caseRepo.listCases(serverId, {
      user: typeof req.query.user === 'string' ? req.query.user : undefined,
      ruleId: typeof req.query.ruleId === 'string' ? req.query.ruleId : undefined,
      action: typeof req.query.action === 'string' ? req.query.action : undefined,
      channelId: typeof req.query.channelId === 'string' ? req.query.channelId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    res.json(result);
  });

  router.get('/cases/:id', (req, res) => {
    const moderationCase = deps.caseRepo.getById(req.params.id);
    if (!moderationCase || !canAccessServer(req, res, moderationCase.serverId)) {
      if (!res.headersSent) res.status(404).json({ error: 'Case not found' });
      return;
    }
    const actions = deps.caseRepo.listActionsForCase(moderationCase.id);
    const notes = deps.caseRepo.listNotesForCase(moderationCase.id);
    res.json({ moderationCase, actions, notes });
  });

  router.post('/cases/:id/review', deps.requireRole('OWNER', 'ADMIN', 'MODERATOR'), (req, res) => {
    const moderationCase = deps.caseRepo.getById(req.params.id);
    if (!moderationCase || !canAccessServer(req, res, moderationCase.serverId, ['OWNER', 'ADMIN', 'MODERATOR'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Case not found' });
      return;
    }
    const parsed = reviewCaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const botConfig = deps.configRepo.getBotConfig(moderationCase.serverId);

    if (parsed.data.decision === 'REJECT') {
      const updated = deps.caseRepo.rejectCaseAsFalsePositive({
        caseId: moderationCase.id,
        serverId: moderationCase.serverId,
        adminId: req.admin!.id,
        reviewNote: parsed.data.reviewNote || 'Marked as false positive',
        timezone: botConfig?.dailyReportTimezone ?? 'UTC',
      });
      deps.authRepo.writeAuditLog({
        serverId: moderationCase.serverId,
        adminId: req.admin!.id,
        actorUsername: req.admin!.username,
        actorType: 'ADMIN',
        action: 'REJECT_CASE_FALSE_POSITIVE',
        entityType: 'moderation_case',
        entityId: moderationCase.id,
        afterData: { reviewNote: parsed.data.reviewNote },
        ipAddress: req.ip ?? null,
      });
      if (deps.feedbackRepo) {
        deps.feedbackRepo.recordFeedback({
          serverId: moderationCase.serverId,
          caseId: moderationCase.id,
          ruleId: moderationCase.ruleId,
          ruleCodeSnapshot: moderationCase.ruleCodeSnapshot,
          adminId: req.admin!.id,
          feedbackType: 'FALSE_POSITIVE',
          originalAction: moderationCase.recommendedAction,
          finalAction: 'REJECTED_FALSE_POSITIVE',
          originalConfidence: moderationCase.confidenceScore,
          aiProvider: moderationCase.aiProvider,
          aiModel: moderationCase.aiModel,
          promptVersion: PROMPT_VERSION,
          notes: parsed.data.reviewNote,
          useAsGuidance: true,
          messageExcerpt: moderationCase.originalMessage,
        });
      }
      deps.botBridge.broadcastDashboardEvent('case_updated', {
        serverId: moderationCase.serverId,
        caseId: moderationCase.id,
      });
      res.json({ moderationCase: updated });
      return;
    }

    // APPROVE flow
    const actionType = parsed.data.overrideActionType ?? moderationCase.recommendedAction;
    const durationMinutes =
      parsed.data.overrideDurationMinutes !== undefined
        ? parsed.data.overrideDurationMinutes
        : moderationCase.recommendedDurationMinutes;

    // Enforce strict separation: Severe actions (BAN/KICK) require ADMIN or OWNER approval
    if (
      SEVERE_ACTIONS.has(actionType) &&
      req.admin!.role !== 'OWNER' &&
      req.admin!.role !== 'ADMIN'
    ) {
      res.status(403).json({
        error: 'Severe punishments (Kick, Temp Ban, Permanent Ban) require ADMIN or OWNER approval.',
      });
      return;
    }

    const reason = `[${moderationCase.caseNumber}] Approved by ${req.admin!.username} (${moderationCase.ruleCodeSnapshot})`;
    const result = deps.caseRepo.createAdminActionForCase({
      caseId: moderationCase.id,
      serverId: moderationCase.serverId,
      discordUserId: moderationCase.discordUserId,
      actionType,
      durationMinutes,
      reason,
      adminId: req.admin!.id,
      reviewNote: parsed.data.reviewNote,
    });

    const policySnapshot = moderationCase.configuredPunishmentSnapshot as {
      deleteMessage?: boolean;
      notifyUserDm?: boolean;
    };

    const dispatch = deps.botBridge.dispatchCommand(moderationCase.serverId, 'EXECUTE_ACTION', {
      actionId: result.action.id,
      caseId: moderationCase.id,
      caseNumber: moderationCase.caseNumber,
      discordUserId: moderationCase.discordUserId,
      discordUsername: moderationCase.discordUsername,
      channelId: moderationCase.channelId,
      messageId: moderationCase.messageId,
      actionType,
      durationMinutes,
      deleteMessage: Boolean(policySnapshot?.deleteMessage),
      notifyUserDm:
        Boolean(policySnapshot?.notifyUserDm) && Boolean(botConfig?.sendDmOnPunishment),
      reason,
      ruleCode: moderationCase.ruleCodeSnapshot,
      ruleName: moderationCase.ruleNameSnapshot,
      moderatorName: req.admin!.username,
      isApprovedCase: true,
      caseUrl: `${deps.env.webAppUrl}/cases?open=${moderationCase.id}`,
      modLogChannelId: botConfig?.modLogChannelId ?? null,
      systemLanguage: botConfig?.systemLanguage ?? 'ar',
      resultGifEnabled: Boolean(botConfig?.resultGifEnabled),
      resultGifUrl: botConfig?.resultGifUrl ?? null,
    });

    deps.authRepo.writeAuditLog({
      serverId: moderationCase.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'APPROVE_CASE',
      entityType: 'moderation_case',
      entityId: moderationCase.id,
      afterData: { actionType, durationMinutes, commandId: dispatch.commandId },
      ipAddress: req.ip ?? null,
    });

    if (deps.feedbackRepo) {
      const wasOverridden =
        actionType !== moderationCase.recommendedAction ||
        (durationMinutes ?? null) !== (moderationCase.recommendedDurationMinutes ?? null);
      deps.feedbackRepo.recordFeedback({
        serverId: moderationCase.serverId,
        caseId: moderationCase.id,
        ruleId: moderationCase.ruleId,
        ruleCodeSnapshot: moderationCase.ruleCodeSnapshot,
        adminId: req.admin!.id,
        feedbackType: wasOverridden ? 'OVERRIDDEN' : 'CONFIRMED_VIOLATION',
        originalAction: moderationCase.recommendedAction,
        finalAction: actionType,
        originalConfidence: moderationCase.confidenceScore,
        aiProvider: moderationCase.aiProvider,
        aiModel: moderationCase.aiModel,
        promptVersion: PROMPT_VERSION,
        notes: parsed.data.reviewNote,
        useAsGuidance: true,
        messageExcerpt: moderationCase.originalMessage,
      });
    }

    deps.botBridge.broadcastDashboardEvent('case_updated', {
      serverId: moderationCase.serverId,
      caseId: moderationCase.id,
    });

    res.json({
      moderationCase: result.moderationCase,
      action: result.action,
      commandDispatched: dispatch,
    });
  });

  router.post('/cases/:id/reverse', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const moderationCase = deps.caseRepo.getById(req.params.id);
    if (!moderationCase || !canAccessServer(req, res, moderationCase.serverId, ['OWNER', 'ADMIN'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Case not found' });
      return;
    }

    const parsed = reverseCaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const actions = deps.caseRepo.listActionsForCase(moderationCase.id);
    const executedAction = [...actions]
      .reverse()
      .find((a) => a.status === 'EXECUTED' && a.actionType !== 'REVERSAL');

    const updatedCase = deps.caseRepo.recordReversal({
      caseId: moderationCase.id,
      adminId: req.admin!.id,
      reason: parsed.data.reason,
    });

    let dispatch: { commandId: string; deliveredViaWs: boolean } | null = null;
    if (
      executedAction &&
      ['TIMEOUT', 'TEMP_BAN', 'PERMANENT_BAN'].includes(executedAction.actionType)
    ) {
      const botConfig = deps.configRepo.getBotConfig(moderationCase.serverId);
      dispatch = deps.botBridge.dispatchCommand(moderationCase.serverId, 'REVERSE_ACTION', {
        caseId: moderationCase.id,
        caseNumber: moderationCase.caseNumber,
        discordUserId: moderationCase.discordUserId,
        originalActionType: executedAction.actionType,
        reason: `Reversed by ${req.admin!.username}: ${parsed.data.reason}`,
        modLogChannelId: botConfig?.modLogChannelId ?? null,
      });
    }

    deps.authRepo.writeAuditLog({
      serverId: moderationCase.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'REVERSE_CASE_ACTION',
      entityType: 'moderation_case',
      entityId: moderationCase.id,
      afterData: { reason: parsed.data.reason, commandId: dispatch?.commandId ?? null },
      ipAddress: req.ip ?? null,
    });

    deps.botBridge.broadcastDashboardEvent('case_updated', {
      serverId: moderationCase.serverId,
      caseId: moderationCase.id,
    });

    res.json({ moderationCase: updatedCase, commandDispatched: dispatch });
  });

  router.post('/cases/:id/notes', deps.requireRole('OWNER', 'ADMIN', 'MODERATOR'), (req, res) => {
    const moderationCase = deps.caseRepo.getById(req.params.id);
    if (!moderationCase || !canAccessServer(req, res, moderationCase.serverId, ['OWNER', 'ADMIN', 'MODERATOR'])) {
      if (!res.headersSent) res.status(404).json({ error: 'Case not found' });
      return;
    }
    const parsed = createCaseNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const note = deps.caseRepo.addNote(
      moderationCase.id,
      req.admin!.id,
      req.admin!.username,
      parsed.data.note
    );
    res.status(201).json({ note });
  });

  // --- E. Reports ---
  router.get('/reports/daily', (req, res) => {
    const serverId = getServerId(req);
    const reports = deps.reportRepo.listDailyReports(serverId, 30);
    res.json({ reports });
  });

  router.post('/reports/daily/generate', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const botConfig = deps.configRepo.getBotConfig(serverId)!;
    const reportDate =
      typeof req.body?.reportDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.reportDate)
        ? req.body.reportDate
        : formatDateInTimezone(new Date(), botConfig.dailyReportTimezone);

    const publishToDiscord = req.body?.publishToDiscord !== false;
    const result = deps.reportScheduler.generateAndDispatchDailyReport(serverId, {
      reportDate,
      publishToDiscord,
    });

    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'MANUAL_DAILY_REPORT',
      entityType: 'daily_report',
      entityId: result.report.id,
      afterData: { reportDate, commandDispatched: result.commandDispatched },
      ipAddress: req.ip ?? null,
    });

    res.json(result);
  });

  router.get('/reports/analytics', (req, res) => {
    const serverId = getServerId(req);
    const botConfig = deps.configRepo.getBotConfig(serverId)!;
    const days = Math.min(Math.max(Number(req.query.days || 7), 1), 90);
    const todayLocal = formatDateInTimezone(new Date(), botConfig.dailyReportTimezone);

    const summary = deps.reportRepo.buildSummaryForRange({
      serverId,
      reportDate: todayLocal,
      timezone: botConfig.dailyReportTimezone,
      days,
    });

    const overview = deps.reportRepo.getOverviewMetrics(serverId);
    res.json({ days, summary, dailyActivity: overview.dailyActivity });
  });

  router.get('/reports/users', (req, res) => {
    const serverId = getServerId(req);
    const users = deps.reportRepo.getUserViolationHistory(serverId, 100);
    res.json({ users });
  });

  // --- F. Discord Configuration ---
  router.get('/discord-config', (req, res) => {
    const serverId = getServerId(req);
    const config = deps.configRepo.getBotConfig(serverId)!;
    res.json({ config });
  });

  router.put('/discord-config', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const currentServerId = getServerId(req);
    const parsed = updateBotConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const before = deps.configRepo.getBotConfig(currentServerId)!;
    let targetServerId = currentServerId;

    if (parsed.data.serverId && parsed.data.serverId !== currentServerId) {
      deps.configRepo.switchActiveServerId(
        currentServerId,
        parsed.data.serverId,
        parsed.data.guildName ?? null
      );
      deps.ensureServer(parsed.data.serverId);
      targetServerId = parsed.data.serverId;
    }

    const { serverId: _ignored, ...rest } = parsed.data;
    const updated = deps.configRepo.updateBotConfig(targetServerId, rest);

    deps.authRepo.writeAuditLog({
      serverId: targetServerId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_DISCORD_CONFIG',
      entityType: 'bot_configuration',
      entityId: targetServerId,
      beforeData: before as unknown as Record<string, unknown>,
      afterData: updated as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });

    deps.botBridge.dispatchCommand(targetServerId, 'SYNC_CONFIG', {
      reason: 'discord_config_updated',
    });

    res.json({ config: updated });
  });

  router.post('/discord-config/sync-guild', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const dispatch = deps.botBridge.dispatchCommand(serverId, 'FETCH_GUILD_METADATA', {
      serverId,
    });
    res.json({ ok: true, ...dispatch });
  });

  router.post('/discord-config/purge', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const cfg = deps.configRepo.getBotConfig(serverId)!;
    const days =
      typeof req.body?.retentionDays === 'number' && req.body.retentionDays >= 1
        ? Math.floor(req.body.retentionDays)
        : cfg.messageRetentionDays;

    const purged = deps.caseRepo.purgeExpiredMessages(serverId, days);
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'MANUAL_RETENTION_PURGE',
      entityType: 'message_records',
      afterData: { retentionDays: days, ...purged },
      ipAddress: req.ip ?? null,
    });
    res.json({ ok: true, retentionDays: days, ...purged });
  });

  // --- G. AI Configuration ---
  router.get('/ai-config', (req, res) => {
    const serverId = getServerId(req);
    const config = deps.configRepo.getAiConfig(
      serverId,
      getProviderKeyAvailability(deps.env)
    )!;
    res.json({ config });
  });

  router.put('/ai-config', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const parsed = updateAiConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const avail = getProviderKeyAvailability(deps.env);
    const before = deps.configRepo.getAiConfig(serverId, avail)!;
    const updated = deps.configRepo.updateAiConfig(serverId, parsed.data, avail);

    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin?.id ?? null,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_AI_CONFIG',
      entityType: 'ai_configuration',
      entityId: serverId,
      beforeData: before as unknown as Record<string, unknown>,
      afterData: updated as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });

    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', { reason: 'ai_config_updated' });
    res.json({ config: updated });
  });

  router.post('/ai-config/sandbox-test', deps.requireRole('OWNER', 'ADMIN'), async (req, res) => {
    const serverId = getServerId(req);
    const parsed = aiSandboxTestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const botConfig = deps.configRepo.getBotConfig(serverId)!;
    const aiConfig = deps.configRepo.getAiConfig(
      serverId,
      getProviderKeyAvailability(deps.env)
    )!;
    const activeRules = deps.ruleRepo.list(serverId, { onlyEnabled: true });

    // Force simulation mode even if bot monitoring is currently off, without persisting any case
    const testAiConfig = {
      ...aiConfig,
      autoModMode: aiConfig.autoModMode === 'off' ? ('auto_enforce' as const) : aiConfig.autoModMode,
    };
    const testBotConfig = { ...botConfig, monitoringEnabled: true };

    try {
      const evaluation = await deps.aiEngine.evaluateMessage({
        serverId,
        discordUserId: 'sandbox-dry-run',
        discordUsername: parsed.data.authorUsername,
        channelId: 'sandbox-channel',
        channelName: parsed.data.channelName,
        messageId: 'sandbox-msg',
        content: parsed.data.message,
        contextMessages: parsed.data.contextMessages.map((c, idx) => ({
          messageId: `ctx-${idx}`,
          authorId: `ctx-user-${idx}`,
          authorUsername: c.authorUsername,
          content: c.content,
          timestamp: new Date().toISOString(),
        })),
        aiConfig: testAiConfig,
        botConfig: testBotConfig,
        activeRules,
        countRecentViolations: () => 0,
      });

      res.json({ dryRun: true, evaluation });
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        res.status(400).json({
          error: err.message,
          evasionAnalysis: analyzeTextEvasion(parsed.data.message),
        });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sandbox evaluation failed' });
    }
  });

  // --- H. Admin Access & Audit Logs ---
  router.get('/admins', deps.requireRole('OWNER', 'ADMIN'), (_req, res) => {
    const admins = deps.authRepo.listAdmins();
    res.json({ admins });
  });

  router.post('/admins', deps.requireRole('OWNER'), (req, res) => {
    const parsed = createAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const admin = deps.authRepo.upsertAdmin({
      discordUserId: parsed.data.discordUserId,
      username: parsed.data.username,
      displayName: parsed.data.displayName ?? null,
      role: parsed.data.role,
    });

    deps.authRepo.writeAuditLog({
      serverId: getServerId(req),
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'ADD_ADMINISTRATOR',
      entityType: 'administrator',
      entityId: admin.id,
      afterData: admin as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({ admin });
  });

  router.patch('/admins/:id', deps.requireRole('OWNER'), (req, res) => {
    const parsed = updateAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    if (req.params.id === req.admin!.id && parsed.data.isActive === false) {
      res.status(400).json({ error: 'You cannot deactivate your own active owner session.' });
      return;
    }

    const before = deps.authRepo.findAdminById(req.params.id);
    if (!before) {
      res.status(404).json({ error: 'Administrator not found' });
      return;
    }

    const updated = deps.authRepo.updateAdmin(req.params.id, parsed.data);
    deps.authRepo.writeAuditLog({
      serverId: getServerId(req),
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_ADMINISTRATOR',
      entityType: 'administrator',
      entityId: before.id,
      beforeData: before as unknown as Record<string, unknown>,
      afterData: updated as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });

    res.json({ admin: updated });
  });

  router.get('/audit-logs', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const limit = Math.min(Math.max(Number(req.query.limit || 100), 1), 300);
    const logs = deps.authRepo.listAuditLogs(serverId, limit);
    res.json({ logs });
  });

  // --- Shared Server Embed Templates (WARNING / TIMEOUT) ---
  router.get('/embed-templates', (req, res) => {
    const serverId = getServerId(req);
    const templates = deps.configRepo.listEmbedTemplates(serverId);
    res.json({ templates });
  });

  router.put('/embed-templates/:templateKey', deps.requireRole('OWNER', 'ADMIN'), (req, res) => {
    const serverId = getServerId(req);
    const rawKey = String(req.params.templateKey || '').toUpperCase();
    if (rawKey !== 'WARNING' && rawKey !== 'TIMEOUT') {
      res.status(400).json({ error: 'Invalid templateKey. Allowed: WARNING, TIMEOUT' });
      return;
    }
    const parsed = upsertEmbedTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = deps.configRepo.upsertEmbedTemplate(
      serverId,
      rawKey as EmbedTemplateKey,
      parsed.data
    );
    deps.botBridge.dispatchCommand(serverId, 'SYNC_CONFIG', {});
    deps.authRepo.writeAuditLog({
      serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_EMBED_TEMPLATE',
      entityType: 'embed_template',
      entityId: updated.id,
      afterData: updated as unknown as Record<string, unknown>,
      ipAddress: req.ip ?? null,
    });
    res.json({ template: updated });
  });

  return router;
}
