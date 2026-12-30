import { Router, type Request, type Response } from 'express';
import {
  aiAdminChatRequestSchema,
  askFaqSchema,
  createFaqSchema,
  createMemberNoteSchema,
  createServerSchema,
  createTicketMessageSchema,
  createTicketSchema,
  grantServerMembershipSchema,
  lockdownToggleSchema,
  raidConfigSchema,
  updateFaqSchema,
  updateFeedbackSchema,
  updateTicketSchema,
  welcomeConfigSchema,
  type AdminRole,
} from '@league-mod/shared';
import type { AppEnv } from '../config/env.js';
import { getProviderKeyAvailability } from '../config/env.js';
import type { AiAdminBrainService } from '../ai/adminBrain.js';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { ChatRepository } from '../db/repositories/chatRepo.js';
import type { CommunityRepository } from '../db/repositories/communityRepo.js';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import type { FeedbackRepository } from '../db/repositories/feedbackRepo.js';
import type { MemberRepository } from '../db/repositories/memberRepo.js';
import type { BotBridgeService } from '../services/botBridge.js';

export function createPhase2Routes(deps: {
  env: AppEnv;
  authRepo: AuthRepository;
  configRepo: ConfigRepository;
  feedbackRepo: FeedbackRepository;
  memberRepo: MemberRepository;
  communityRepo: CommunityRepository;
  chatRepo: ChatRepository;
  adminBrain: AiAdminBrainService;
  botBridge: BotBridgeService;
  ensureServer: (serverId: string) => void;
}) {
  const router = Router();

  function resolveAuthorizedServer(
    req: Request,
    res: Response,
    requiredRoles: AdminRole[] = ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']
  ): { serverId: string; role: AdminRole } | null {
    const queryServer =
      typeof req.query.serverId === 'string' && req.query.serverId.trim()
        ? req.query.serverId.trim()
        : typeof req.headers['x-server-id'] === 'string' && req.headers['x-server-id'].trim()
        ? req.headers['x-server-id'].trim()
        : null;

    const serverId = queryServer ?? deps.configRepo.getPrimaryServerId(deps.env.discordGuildId);

    const role = req.admin ? deps.authRepo.getRoleForServer(req.admin, serverId) : null;
    if (!role) {
      res.status(403).json({ error: 'You do not have access to this Discord server.' });
      return null;
    }
    if (!requiredRoles.includes(role)) {
      res.status(403).json({
        error: `Insufficient server permissions. Required: ${requiredRoles.join(' or ')}`,
      });
      return null;
    }

    deps.ensureServer(serverId);
    return { serverId, role };
  }

  // --- Multi-Server Management ---
  router.get('/servers', (req, res) => {
    const servers = deps.authRepo.listAccessibleServers(req.admin!);
    res.json({ servers });
  });

  router.post('/servers', (req, res) => {
    if (req.admin!.role !== 'OWNER') {
      res.status(403).json({ error: 'Only global OWNER can register new Discord servers.' });
      return;
    }
    const parsed = createServerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    deps.ensureServer(parsed.data.id);
    deps.configRepo.updateBotConfig(parsed.data.id, { guildName: parsed.data.name });
    deps.authRepo.grantServerAccess(req.admin!.id, parsed.data.id, 'OWNER');
    deps.authRepo.writeAuditLog({
      serverId: parsed.data.id,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'REGISTER_SERVER',
      entityType: 'discord_server',
      entityId: parsed.data.id,
      afterData: parsed.data,
    });
    res.status(201).json({ servers: deps.authRepo.listAccessibleServers(req.admin!) });
  });

  router.post('/servers/:serverId/memberships', (req, res) => {
    if (req.admin!.role !== 'OWNER') {
      res.status(403).json({ error: 'Only global OWNER can manage server memberships.' });
      return;
    }
    const parsed = grantServerMembershipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    deps.ensureServer(req.params.serverId);
    deps.authRepo.grantServerAccess(parsed.data.adminId, req.params.serverId, parsed.data.role);
    deps.authRepo.writeAuditLog({
      serverId: req.params.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'GRANT_SERVER_ACCESS',
      entityType: 'admin_server_membership',
      entityId: parsed.data.adminId,
      afterData: parsed.data,
    });
    res.json({ ok: true });
  });

  // --- AI Feedback & Learning ---
  router.get('/feedback', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const feedback = deps.feedbackRepo.list(auth.serverId, {
      feedbackType: typeof req.query.feedbackType === 'string' ? req.query.feedbackType : undefined,
      ruleCode: typeof req.query.ruleCode === 'string' ? req.query.ruleCode : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 100,
    });
    res.json({ feedback });
  });

  router.get('/feedback/stats', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const stats = deps.feedbackRepo.getStats(auth.serverId);
    res.json({ stats });
  });

  router.patch('/feedback/:id', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const parsed = updateFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = deps.feedbackRepo.update(auth.serverId, req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Feedback entry not found for this server' });
      return;
    }
    deps.authRepo.writeAuditLog({
      serverId: auth.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_AI_FEEDBACK',
      entityType: 'ai_feedback',
      entityId: updated.id,
      afterData: parsed.data,
    });
    res.json({ feedback: updated });
  });

  // --- AI Administrator Chat ---
  router.get('/ai-admin/sessions', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const sessions = deps.chatRepo.listSessions(auth.serverId, req.admin!.id);
    res.json({ sessions });
  });

  router.get('/ai-admin/sessions/:sessionId/messages', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const session = deps.chatRepo.getSession(auth.serverId, req.params.sessionId);
    if (!session || session.adminId !== req.admin!.id) {
      res.status(404).json({ error: 'Chat session not found' });
      return;
    }
    const messages = deps.chatRepo.listMessages(auth.serverId, session.id);
    res.json({ session, messages });
  });

  router.post('/ai-admin/chat', async (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;

    const parsed = aiAdminChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    let session = parsed.data.sessionId
      ? deps.chatRepo.getSession(auth.serverId, parsed.data.sessionId)
      : null;

    if (!session || session.adminId !== req.admin!.id) {
      session = deps.chatRepo.createSession(
        auth.serverId,
        req.admin!.id,
        parsed.data.message.slice(0, 60)
      );
    }

    const priorMessages = deps.chatRepo.listMessages(auth.serverId, session.id);
    const userMsg = deps.chatRepo.addMessage({
      sessionId: session.id,
      serverId: auth.serverId,
      role: 'user',
      content: parsed.data.message,
    });

    const aiConfig = deps.configRepo.getAiConfig(
      auth.serverId,
      getProviderKeyAvailability(deps.env)
    )!;

    const brainReply = await deps.adminBrain.handleAdminChat({
      serverId: auth.serverId,
      adminId: req.admin!.id,
      adminUsername: req.admin!.username,
      adminRole: auth.role,
      aiConfig,
      userMessage: parsed.data.message,
      conversationHistory: priorMessages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    });

    const assistantMsg = deps.chatRepo.addMessage({
      sessionId: session.id,
      serverId: auth.serverId,
      role: 'assistant',
      content: brainReply.reply,
      toolCalls: brainReply.toolCalls,
    });

    res.json({
      session,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
    });
  });

  // --- Member Intelligence ---
  router.get('/members', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const members = deps.memberRepo.listMembers(auth.serverId, search, 80);
    res.json({ members });
  });

  router.get('/members/:discordUserId', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const profile = deps.memberRepo.getMemberProfile(auth.serverId, req.params.discordUserId);
    if (!profile) {
      res.status(404).json({ error: 'Member not found in this server' });
      return;
    }
    res.json({ profile });
  });

  router.post('/members/:discordUserId/notes', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const parsed = createMemberNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const note = deps.memberRepo.addNote(
      auth.serverId,
      req.params.discordUserId,
      req.admin!.id,
      req.admin!.username,
      parsed.data.note
    );
    res.status(201).json({ note });
  });

  // --- Welcome System ---
  router.get('/welcome', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    res.json({ config: deps.communityRepo.getWelcomeConfig(auth.serverId) });
  });

  router.put('/welcome', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const parsed = welcomeConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const config = deps.communityRepo.updateWelcomeConfig(auth.serverId, parsed.data);
    deps.authRepo.writeAuditLog({
      serverId: auth.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_WELCOME_CONFIG',
      entityType: 'welcome_config',
      entityId: auth.serverId,
      afterData: parsed.data,
    });
    res.json({ config });
  });

  // --- Automatic FAQ Assistant ---
  router.get('/faq', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    res.json({ entries: deps.communityRepo.listFaqs(auth.serverId) });
  });

  router.post('/faq', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const parsed = createFaqSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const entry = deps.communityRepo.createFaq(auth.serverId, parsed.data, req.admin!.id);
    res.status(201).json({ entry });
  });

  router.patch('/faq/:id', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const parsed = updateFaqSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const entry = deps.communityRepo.updateFaq(
      auth.serverId,
      req.params.id,
      parsed.data,
      req.admin!.id
    );
    if (!entry) {
      res.status(404).json({ error: 'FAQ entry not found' });
      return;
    }
    res.json({ entry });
  });

  router.delete('/faq/:id', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const deleted = deps.communityRepo.deleteFaq(auth.serverId, req.params.id);
    res.json({ ok: deleted });
  });

  router.post('/faq/ask', async (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const parsed = askFaqSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const result = await deps.adminBrain.answerFaqQuestion({
      serverId: auth.serverId,
      question: parsed.data.question,
      language: parsed.data.language,
    });
    res.json(result);
  });

  // --- Raid Detection & Lockdown ---
  router.get('/raids/config', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    res.json({ config: deps.communityRepo.getRaidConfig(auth.serverId) });
  });

  router.put('/raids/config', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const parsed = raidConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const config = deps.communityRepo.updateRaidConfig(auth.serverId, parsed.data);
    deps.authRepo.writeAuditLog({
      serverId: auth.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: 'UPDATE_RAID_CONFIG',
      entityType: 'raid_config',
      entityId: auth.serverId,
      afterData: parsed.data,
    });
    res.json({ config });
  });

  router.get('/raids/events', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    res.json({ events: deps.communityRepo.listRaidEvents(auth.serverId, 50) });
  });

  router.post('/raids/lockdown', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN']);
    if (!auth) return;
    const parsed = lockdownToggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const config = deps.communityRepo.setLockdownState(
      auth.serverId,
      parsed.data.active,
      parsed.data.reason
    );
    const botCfg = deps.configRepo.getBotConfig(auth.serverId);

    const dispatch = deps.botBridge.dispatchCommand(auth.serverId, 'LOCKDOWN_TOGGLE', {
      active: parsed.data.active,
      reason: parsed.data.reason,
      channelIds: botCfg?.monitoredChannelIds ?? [],
      alertChannelId: config.alertChannelId ?? botCfg?.modLogChannelId ?? null,
    });

    deps.authRepo.writeAuditLog({
      serverId: auth.serverId,
      adminId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorType: 'ADMIN',
      action: parsed.data.active ? 'ENABLE_LOCKDOWN' : 'DISABLE_LOCKDOWN',
      entityType: 'raid_config',
      entityId: auth.serverId,
      afterData: { ...parsed.data, commandId: dispatch.commandId },
    });

    deps.botBridge.broadcastDashboardEvent('raid_status', {
      serverId: auth.serverId,
      lockdownActive: config.lockdownActive,
    });

    res.json({ config, commandDispatched: dispatch });
  });

  // --- Support Tickets ---
  router.get('/tickets', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ tickets: deps.communityRepo.listTickets(auth.serverId, status) });
  });

  router.post('/tickets', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const created = deps.communityRepo.createTicket({
      serverId: auth.serverId,
      ...parsed.data,
    });
    const analysis = deps.adminBrain.analyzeTicket({
      serverId: auth.serverId,
      subject: parsed.data.subject,
      messages: [{ authorUsername: parsed.data.discordUsername, content: parsed.data.initialMessage }],
    });
    const updated = deps.communityRepo.updateTicket(auth.serverId, created.ticket.id, {
      category: parsed.data.category === 'General' ? analysis.category : parsed.data.category,
      summary: analysis.summary,
      suggestedReply: analysis.suggestedReply,
    });

    res.status(201).json({ ticket: updated, messages: [created.message] });
  });

  router.get('/tickets/:id', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);
    if (!auth) return;
    const detail = deps.communityRepo.getTicketDetail(auth.serverId, req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    res.json(detail);
  });

  router.patch('/tickets/:id', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const parsed = updateTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = deps.communityRepo.updateTicket(auth.serverId, req.params.id, {
      status: parsed.data.status,
      priority: parsed.data.priority,
      category: parsed.data.category,
      claimedByAdminId: parsed.data.claim ? req.admin!.id : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (parsed.data.status && updated.channelId) {
      deps.botBridge.dispatchCommand(auth.serverId, 'TICKET_CHANNEL_MESSAGE', {
        ticketId: updated.id,
        ticketNumber: updated.ticketNumber,
        channelId: updated.channelId,
        authorUsername: req.admin!.username,
        statusUpdate: updated.status,
      });
    }
    deps.botBridge.broadcastDashboardEvent('ticket_updated', {
      serverId: auth.serverId,
      ticketId: updated.id,
    });
    res.json({ ticket: updated });
  });

  router.post('/tickets/:id/messages', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const parsed = createTicketMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const msg = deps.communityRepo.addTicketMessage({
      serverId: auth.serverId,
      ticketId: req.params.id,
      authorType: 'ADMIN',
      authorId: req.admin!.id,
      authorUsername: req.admin!.username,
      content: parsed.data.content,
    });
    if (!msg) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const detail = deps.communityRepo.getTicketDetail(auth.serverId, req.params.id);
    if (detail?.ticket.channelId) {
      deps.botBridge.dispatchCommand(auth.serverId, 'TICKET_CHANNEL_MESSAGE', {
        ticketId: detail.ticket.id,
        ticketNumber: detail.ticket.ticketNumber,
        channelId: detail.ticket.channelId,
        authorUsername: req.admin!.username,
        content: parsed.data.content,
      });
    }
    deps.botBridge.broadcastDashboardEvent('ticket_updated', {
      serverId: auth.serverId,
      ticketId: req.params.id,
    });
    res.status(201).json({ message: msg });
  });

  router.post('/tickets/:id/analyze', (req, res) => {
    const auth = resolveAuthorizedServer(req, res, ['OWNER', 'ADMIN', 'MODERATOR']);
    if (!auth) return;
    const detail = deps.communityRepo.getTicketDetail(auth.serverId, req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const analysis = deps.adminBrain.analyzeTicket({
      serverId: auth.serverId,
      subject: detail.ticket.subject,
      messages: detail.messages.map((m) => ({
        authorUsername: m.authorUsername,
        content: m.content,
      })),
    });
    const updated = deps.communityRepo.updateTicket(auth.serverId, detail.ticket.id, analysis);
    res.json({ ticket: updated, analysis });
  });

  return router;
}
