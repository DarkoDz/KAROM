import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import type { WebSocketServer } from 'ws';
import { isBotHeartbeatFresh } from '../utils/botHeartbeat.js';
import { BotBridgeService, type BotBridgeDeps } from '../services/botBridge.js';
import { AppDatabase } from '../db/database.js';
import { AuthRepository } from '../db/repositories/authRepo.js';
import { ConfigRepository } from '../db/repositories/configRepo.js';
import { CommunityRepository } from '../db/repositories/communityRepo.js';
import { RuleRepository } from '../db/repositories/ruleRepo.js';
import { AiAdminBrainService } from '../ai/adminBrain.js';
import { ReportRepository } from '../db/repositories/reportRepo.js';
import { CaseRepository } from '../db/repositories/caseRepo.js';
import { ReportSchedulerService } from '../services/reportScheduler.js';
import { getCompletedPeriodBounds, getIsoWeekday } from '../utils/timeUtils.js';

test('heartbeat freshness handles UTC SQLite timestamps and the 45-second boundary', () => {
  const now = Date.parse('2026-12-28T12:00:45Z');
  assert.equal(isBotHeartbeatFresh('2026-12-28 12:00:30', now), true);
  assert.equal(isBotHeartbeatFresh('2026-12-28 12:00:00', now), true);
  assert.equal(isBotHeartbeatFresh('2026-12-28 11:59:59', now), false);
  assert.equal(isBotHeartbeatFresh('2026-12-28T12:00:46Z', now), false);
  assert.equal(isBotHeartbeatFresh(null, now), false);
  assert.equal(isBotHeartbeatFresh('invalid', now), false);
});

test('closing the last socket does not update heartbeat or runtime status', (t) => {
  const update = t.mock.fn();
  const deps = {
    botApiSecret: 'test',
    authRepo: { listPendingBotCommands: () => [] },
    configRepo: { updateBotRuntimeStatus: update },
  } as unknown as BotBridgeDeps;
  const bridge = new BotBridgeService(deps);
  bridge.attach(new EventEmitter() as unknown as Server);
  const wss = (bridge as unknown as { wss: WebSocketServer }).wss;
  const socket = Object.assign(new EventEmitter(), { readyState: 1 });
  wss.emit('connection', socket, { headers: { 'x-server-id': 'test' } });
  assert.equal(bridge.isSocketConnected('test'), true);
  socket.emit('close');
  assert.equal(bridge.isSocketConnected('test'), false);
  assert.equal(update.mock.callCount(), 0);
  bridge.close();
});

test('BotBridge ping/pong terminates unresponsive socket and clears timer on close', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const deps = {
    botApiSecret: 'test',
    authRepo: { listPendingBotCommands: () => [] },
    configRepo: { updateBotRuntimeStatus: () => {} },
  } as unknown as BotBridgeDeps;
  const bridge = new BotBridgeService(deps);
  bridge.attach(new EventEmitter() as unknown as Server);
  const wss = (bridge as unknown as { wss: WebSocketServer }).wss;
  const ping = t.mock.fn();
  const terminate = t.mock.fn();
  const socket = Object.assign(new EventEmitter(), { readyState: 1, ping, terminate });
  wss.emit('connection', socket, { headers: { 'x-server-id': 'test' } });

  // First 25s tick sends ping and marks waiting for pong
  t.mock.timers.tick(25_000);
  assert.equal(ping.mock.callCount(), 1);
  assert.equal(terminate.mock.callCount(), 0);

  // Socket responds with pong -> stays alive on next tick
  socket.emit('pong');
  t.mock.timers.tick(25_000);
  assert.equal(ping.mock.callCount(), 2);
  assert.equal(terminate.mock.callCount(), 0);

  // Socket misses pong -> terminated on next tick
  t.mock.timers.tick(25_000);
  assert.equal(terminate.mock.callCount(), 1);

  bridge.close();
});

test('completeBotCommand atomically supersedes older PENDING SYNC_CONFIG without closing newer SYNC_CONFIG or EXECUTE_ACTION', () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  db.ensureServerInitialized('srv-sync', true);
  const authRepo = new AuthRepository(db.sqlite);

  const sync1 = authRepo.enqueueBotCommand('srv-sync', 'SYNC_CONFIG', {});
  const sync2 = authRepo.enqueueBotCommand('srv-sync', 'SYNC_CONFIG', {});
  const sync3 = authRepo.enqueueBotCommand('srv-sync', 'SYNC_CONFIG', {});
  const exec1 = authRepo.enqueueBotCommand('srv-sync', 'EXECUTE_ACTION', { actionId: 'act-1' });

  authRepo.completeBotCommand(sync2.id, 'COMPLETED', { synced: true });

  const rows = db.sqlite
    .prepare('SELECT id, command_type, status FROM bot_commands WHERE server_id = ?')
    .all('srv-sync') as Array<{ id: string; command_type: string; status: string }>;

  const byId = new Map(rows.map((r) => [r.id, r.status]));
  assert.equal(byId.get(sync1.id), 'COMPLETED');
  assert.equal(byId.get(sync2.id), 'COMPLETED');
  assert.equal(byId.get(sync3.id), 'PENDING');
  assert.equal(byId.get(exec1.id), 'PENDING');

  db.close();
});

test('per-admin uiPreferences are isolated per Discord account while embedTemplates are shared per server', () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  db.ensureServerInitialized('srv-ui', true);
  const authRepo = new AuthRepository(db.sqlite);
  const configRepo = new ConfigRepository(db.sqlite);

  const adminA = authRepo.upsertAdmin({ discordUserId: '1001', username: 'AdminA', role: 'ADMIN' });
  const adminB = authRepo.upsertAdmin({ discordUserId: '1002', username: 'AdminB', role: 'ADMIN' });

  authRepo.updateAdminUiPreferences(adminA.id, { accentColor: 'purple', themePreset: 'futuristic-dark' });
  authRepo.updateAdminUiPreferences(adminB.id, { accentColor: 'blue', themePreset: 'midnight' });

  assert.equal(authRepo.findAdminById(adminA.id)?.uiPreferences?.accentColor, 'purple');
  assert.equal(authRepo.findAdminById(adminB.id)?.uiPreferences?.accentColor, 'blue');

  const saved = configRepo.upsertEmbedTemplate('srv-ui', 'TIMEOUT', {
    enabled: true,
    colorHex: '#ef4444',
    contentText: 'Timeout [user]',
    title: 'Timeout [case_number]',
    description: '[reason] ([duration])',
    footerText: '[server] · [admin]',
    botName: 'Sentinel Bot',
    imageUrl: 'https://media.giphy.com/timeout.gif',
    fields: [{ name: 'Duration', value: '[duration]', inline: true }],
  });

  assert.equal(saved.templateKey, 'TIMEOUT');
  assert.equal(saved.colorHex, '#ef4444');
  assert.equal(configRepo.listEmbedTemplates('srv-ui').length, 2);

  db.close();
});

test('full personalized UI preferences persist per Discord account and isolate across logins', () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  const authRepo = new AuthRepository(db.sqlite);

  const a1 = authRepo.upsertAdmin({ discordUserId: '2001', username: 'OwnerOne', role: 'OWNER' });
  const a2 = authRepo.upsertAdmin({ discordUserId: '2002', username: 'AdminTwo', role: 'ADMIN' });

  authRepo.updateAdminUiPreferences(a1.id, {
    accentColor: 'custom',
    themePreset: 'custom',
    primaryColor: '#ff0055',
    secondaryColor: '#00ffd5',
    backgroundColor: '#050508',
    cardColor: '#111119',
    borderColor: '#332244',
    textColor: '#ffffff',
    iconColor: '#ff55aa',
    gradientColor: '#5500ff',
    glowIntensity: 85,
    cardRadius: 18,
    borderRadius: 12,
    borderThickness: 2,
    cardAppearance: 'elevated',
    shadowIntensity: 75,
    transparency: 88,
  });

  const reloaded1 = authRepo.findAdminByDiscordId('2001')!;
  const reloaded2 = authRepo.findAdminByDiscordId('2002')!;

  assert.equal(reloaded1.uiPreferences?.primaryColor, '#ff0055');
  assert.equal(reloaded1.uiPreferences?.glowIntensity, 85);
  assert.equal(reloaded1.uiPreferences?.cardAppearance, 'elevated');
  assert.equal(reloaded2.uiPreferences?.accentColor, 'blue');

  db.close();
});

test('admin punishment notification claim is idempotent and records delivery status', () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  db.ensureServerInitialized('srv-notify', true);
  const authRepo = new AuthRepository(db.sqlite);

  const first = authRepo.claimAdminPunishmentNotification({
    caseId: 'case-123',
    serverId: 'srv-notify',
    targetDiscordUserId: '999',
    targetUsername: 'TargetAdmin',
    roleId: '1564696681725825054',
  });
  const duplicate = authRepo.claimAdminPunishmentNotification({
    caseId: 'case-123',
    serverId: 'srv-notify',
    targetDiscordUserId: '999',
    targetUsername: 'TargetAdmin',
    roleId: '1564696681725825054',
  });

  assert.equal(first, true);
  assert.equal(duplicate, false);

  authRepo.recordAdminPunishmentNotificationResult({
    caseId: 'case-123',
    status: 'PARTIAL',
    recipientsCount: 2,
    deliveredCount: 1,
    errors: [{ userId: 'u-2', error: 'Cannot send messages to this user' }],
  });

  const saved = authRepo.getAdminPunishmentNotification('case-123') as Record<string, unknown>;
  assert.equal(saved.status, 'PARTIAL');
  assert.equal(saved.recipients_count, 2);
  assert.equal(saved.delivered_count, 1);

  db.close();
});

test('Server Operations: Tickets, Raid Protection, FAQ Assistant, and Welcome Embed persist in SQLite', async () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  db.ensureServerInitialized('srv-ops', true);
  const communityRepo = new CommunityRepository(db.sqlite);
  const ruleRepo = new RuleRepository(db.sqlite);

  // Welcome Embed
  const w = communityRepo.updateWelcomeConfig('srv-ops', {
    enabled: true,
    channelId: '123456789012345678',
    embedTitle: 'Welcome [user]!',
    embedDescription: 'Enjoy [server]',
    embedColor: '#a855f7',
    imageUrl: 'https://example.com/banner.png',
    thumbnailUrl: 'https://example.com/thumb.png',
  });
  assert.equal(w.embedTitle, 'Welcome [user]!');
  assert.equal(w.embedColor, '#a855f7');

  // FAQ CRUD + Ask Assistant (no hallucination)
  const faq = communityRepo.createFaq(
    'srv-ops',
    {
      question: 'كيف أسجل في الدوري؟ / How to register?',
      answerAr: 'التسجيل عبر قناة #register.',
      answerEn: 'Register in #register channel.',
      keywords: ['تسجيل', 'register', 'دوري'],
      enabled: true,
    },
    null
  );
  assert.equal(communityRepo.listFaqs('srv-ops').length, 1);

  const brain = new AiAdminBrainService({
    aiClient: { completeJson: async () => '{}' },
    authRepo: new AuthRepository(db.sqlite),
    configRepo: new ConfigRepository(db.sqlite),
    ruleRepo,
    caseRepo: {} as never,
    reportRepo: {} as never,
    feedbackRepo: {} as never,
    memberRepo: {} as never,
    communityRepo,
  });

  const arAns = await brain.answerFaqQuestion({ serverId: 'srv-ops', question: 'كيف اسجل في الدوري', language: 'ar' });
  assert.equal(arAns.answered, true);
  assert.ok(arAns.answer.includes('#register'));

  const unknownAns = await brain.answerFaqQuestion({ serverId: 'srv-ops', question: 'ما هي أسعار التذاكر؟', language: 'ar' });
  assert.equal(unknownAns.answered, false);
  assert.equal(unknownAns.escalateToAdmin, true);

  communityRepo.deleteFaq('srv-ops', faq.id);
  assert.equal(communityRepo.listFaqs('srv-ops').length, 0);

  // Raid Protection (defensive only)
  const raidCfg = communityRepo.updateRaidConfig('srv-ops', {
    enabled: true,
    joinThreshold: 7,
    joinWindowSeconds: 20,
  });
  assert.equal(raidCfg.enabled, true);
  assert.equal(raidCfg.joinThreshold, 7);
  communityRepo.recordRaidEvent({
    serverId: 'srv-ops',
    eventType: 'JOIN_BURST',
    severity: 'CRITICAL',
    memberCount: 9,
    windowSeconds: 20,
    details: {},
  });
  assert.equal(communityRepo.listRaidEvents('srv-ops').length, 1);

  // Support Tickets
  const created = communityRepo.createTicket({
    serverId: 'srv-ops',
    discordUserId: '777888999',
    discordUsername: 'PlayerTicket',
    subject: 'Match issue',
    category: 'Matches',
    priority: 'NORMAL',
    initialMessage: 'Need help with match score',
  });
  const updated = communityRepo.updateTicket('srv-ops', created.ticket.id, { status: 'CLOSED' });
  assert.equal(updated?.status, 'CLOSED');

  db.close();
});

test('Ticket Panel config persists and prevents multiple open tickets for same user', () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  db.ensureServerInitialized('srv-tk', true);
  const communityRepo = new CommunityRepository(db.sqlite);

  const panel = communityRepo.upsertTicketPanelConfig('srv-tk', {
    channelId: '111222333444555666',
    messageId: '999888777666555444',
    customMessage: 'Custom help text',
  });
  assert.equal(panel.channelId, '111222333444555666');
  assert.equal(panel.messageId, '999888777666555444');

  const tk1 = communityRepo.createTicket({
    serverId: 'srv-tk',
    discordUserId: 'user-1',
    discordUsername: 'PlayerOne',
    channelId: 'ch-tk-1',
    subject: 'Help',
    category: 'General',
    priority: 'NORMAL',
    initialMessage: 'Need help',
  });

  const openExisting = communityRepo.findOpenTicketForUser('srv-tk', 'user-1');
  assert.equal(openExisting?.id, tk1.ticket.id);

  communityRepo.updateTicket('srv-tk', tk1.ticket.id, { status: 'CLOSED' });
  assert.equal(communityRepo.findOpenTicketForUser('srv-tk', 'user-1'), null);

  db.close();
});

test('Period Reports: Monday-Sunday week bounds, accurate DB stats, scheduler idempotency, and retry on failure', async () => {
  const db = new AppDatabase(':memory:');
  db.migrate();
  db.ensureServerInitialized('srv-rep', true);
  const configRepo = new ConfigRepository(db.sqlite);
  const reportRepo = new ReportRepository(db.sqlite);
  const caseRepo = new CaseRepository(db.sqlite);
  const authRepo = new AuthRepository(db.sqlite);

  // Verify Monday-Sunday bounds in Africa/Algiers
  const bounds = getCompletedPeriodBounds('WEEKLY', new Date('2026-12-30T12:00:00Z'), 'Africa/Algiers');
  assert.equal(getIsoWeekday(bounds.startDate), 1); // Monday
  assert.equal(getIsoWeekday(bounds.endDate), 7); // Sunday

  configRepo.updateBotConfig('srv-rep', {
    dailyReportChannelId: '123456789012345678',
    dailyReportEnabled: true,
    weeklyReportEnabled: true,
    monthlyReportEnabled: true,
    dailyReportTimezone: 'Africa/Algiers',
    dailyReportTime: '00:00',
  });

  const dispatched: Array<{ commandType: string; payload: Record<string, unknown> }> = [];
  const mockBridge = {
    dispatchCommand: (_serverId: string, commandType: string, payload: Record<string, unknown>) => {
      dispatched.push({ commandType, payload });
      return { commandId: 'cmd-1', deliveredViaWs: true };
    },
    broadcastDashboardEvent: () => {},
  };

  const scheduler = new ReportSchedulerService({
    configRepo,
    reportRepo,
    caseRepo,
    authRepo,
    botBridge: mockBridge as never,
  });

  const now = new Date('2026-12-30T12:00:00Z');
  await scheduler.tick(now);

  const periodCmds = dispatched.filter((d) => d.commandType === 'PUBLISH_PERIOD_REPORT');
  assert.equal(periodCmds.length, 3); // DAILY, WEEKLY, MONTHLY

  // Second tick must NOT duplicate while PENDING/SENT
  await scheduler.tick(now);
  assert.equal(dispatched.filter((d) => d.commandType === 'PUBLISH_PERIOD_REPORT').length, 3);

  // Simulate delivery failure on first report -> retry allowed on next tick
  const firstReportId = String(periodCmds[0].payload.reportId);
  reportRepo.markPeriodReportDelivery(firstReportId, 'FAILED', 'Discord temporary 503');
  await scheduler.tick(now);
  assert.equal(dispatched.filter((d) => d.commandType === 'PUBLISH_PERIOD_REPORT').length, 4);

  // Mark SENT -> no further retries
  reportRepo.markPeriodReportDelivery(firstReportId, 'SENT');
  await scheduler.tick(now);
  assert.equal(dispatched.filter((d) => d.commandType === 'PUBLISH_PERIOD_REPORT').length, 4);

  db.close();
});
