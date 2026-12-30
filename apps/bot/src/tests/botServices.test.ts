import test from 'node:test';
import assert from 'node:assert/strict';
import type { BotConfiguration, DailyReport } from '@league-mod/shared';
import { SpamDetector } from '../services/spamDetector.js';
import { ChannelContextBuffer } from '../services/contextBuffer.js';
import {
  ADMIN_NOTIFY_ROLE_ID,
  buildAdminPunishmentDmEmbed,
  buildDailyReportEmbed,
  buildModerationLogEmbed,
  buildCustomTemplateDiscordEmbed,
  buildPublicModerationCard,
  notifyRoleOnAdminPunishment,
  executeDiscordPunishment,
  memberHasImmuneRole,
  sendPublicModerationNotice,
  shouldMonitorChannel,
} from '../services/discordModerationExecutor.js';
import {
  TICKET_CATEGORY_ID,
  buildBotSlashCommands,
  buildPeriodReportEmbeds,
  buildTicketPanelPayload,
  handleBotInteraction,
} from '../services/slashAndTickets.js';

const baseConfig: BotConfiguration = {
  serverId: '111',
  guildName: 'League',
  monitoringEnabled: true,
  monitorAllChannelsExceptExcluded: false,
  monitoredChannelIds: ['ch-1', 'ch-2'],
  excludedChannelIds: ['ch-excluded'],
  modLogChannelId: 'ch-log',
  dailyReportChannelId: 'ch-report',
  immuneRoleIds: ['role-admin'],
  sendDmOnPunishment: true,
  logPendingReviewsToModChannel: true,
  spamProtectionEnabled: true,
  spamBurstThreshold: 4,
  spamWindowSeconds: 8,
  spamDuplicateThreshold: 3,
  autoModMode: 'auto_enforce',
  dailyReportEnabled: true,
  dailyReportTime: '23:55',
  dailyReportTimezone: 'UTC',
  messageRetentionDays: 30,
  botOnline: true,
  connectionState: 'online',
  disconnectReason: null,
  botLatencyMs: 20,
  botUsername: 'Bot',
  lastHeartbeatAt: null,
  lastActivityAt: null,
  systemLanguage: 'ar',
  resultGifEnabled: false,
  resultGifUrl: null,
  guildChannels: [],
  guildRoles: [],
  updatedAt: new Date().toISOString(),
};

test('SpamDetector catches burst messages, duplicate spam, and invite links', () => {
  const detector = new SpamDetector();
  const t0 = 1_700_000_000_000;

  for (let i = 0; i < 3; i++) {
    const res = detector.inspect({
      serverId: '111',
      userId: 'u1',
      content: 'join my free robux discord.gg/scam123',
      mentionCount: 0,
      containsEveryoneOrHere: false,
      burstThreshold: 4,
      windowSeconds: 8,
      duplicateThreshold: 3,
      nowMs: t0 + i * 500,
    });
    if (i === 2) {
      assert.equal(res.isSuspiciousSpam, true);
      assert.ok(res.inviteLinkCount === 1);
      assert.ok(res.duplicateCount === 3);
    }
  }
});

test('ChannelContextBuffer stores sliding window and excludes target message', () => {
  const buffer = new ChannelContextBuffer(5);
  for (let i = 1; i <= 7; i++) {
    buffer.pushMessage('ch-1', {
      messageId: `m${i}`,
      authorId: 'u1',
      authorUsername: 'Player1',
      content: `msg ${i}`,
      timestamp: new Date(1000 * i).toISOString(),
    });
  }

  const recent = buffer.getRecent('ch-1', 5, 'm7');
  assert.equal(recent.length, 4);
  assert.equal(recent[0].messageId, 'm3');
  assert.equal(recent[3].messageId, 'm6');
});

test('Channel filtering and immune role checks work correctly', () => {
  assert.equal(shouldMonitorChannel(baseConfig, 'ch-1'), true);
  assert.equal(shouldMonitorChannel(baseConfig, 'ch-excluded'), false);
  assert.equal(shouldMonitorChannel(baseConfig, 'ch-other'), false);
  assert.equal(
    shouldMonitorChannel({ ...baseConfig, monitorAllChannelsExceptExcluded: true }, 'ch-other'),
    true
  );
  assert.equal(memberHasImmuneRole(['role-player', 'role-admin'], baseConfig.immuneRoleIds), true);
  assert.equal(memberHasImmuneRole(['role-player'], baseConfig.immuneRoleIds), false);
});

test('Discord embeds format moderation log and daily report without errors', () => {
  const modEmbed = buildModerationLogEmbed({
    caseNumber: 'CASE-2026-00001',
    discordUsername: 'TestPlayer',
    discordUserId: '12345',
    channelId: 'ch-1',
    ruleCode: 'R-001',
    ruleName: 'Harassment',
    actionTaken: 'TIMEOUT_15M',
    status: 'AUTO_EXECUTED',
    confidenceScore: 0.94,
    explanation: 'Direct insult',
    originalMessage: 'test message',
  });
  assert.ok(modEmbed.data.title?.includes('CASE-2026-00001'));

  const report: DailyReport = {
    id: 'rep-1',
    serverId: '111',
    reportDate: '2026-12-22',
    timezone: 'UTC',
    discordChannelId: 'ch-report',
    discordMessageId: null,
    deliveryStatus: 'PENDING',
    deliveryError: null,
    generatedAt: new Date().toISOString(),
    publishedAt: null,
    summary: {
      reportDate: '2026-12-22',
      timezone: 'UTC',
      serverId: '111',
      totalMessagesMonitored: 120,
      totalViolationsDetected: 4,
      totalTimeoutsIssued: 2,
      totalWarningsIssued: 1,
      totalBansPendingOrIssued: 1,
      pendingModerationCases: 1,
      actionsRequiringAdminReview: 1,
      mostViolatedRules: [{ ruleCode: 'R-001', ruleName: 'Harassment', count: 3 }],
      repeatOffenders: [{ discordUserId: '999', discordUsername: 'Offender', violationCount: 2 }],
      importantEvents: [],
      aiStats: {
        averageConfidence: 0.91,
        autoExecutedCount: 2,
        humanApprovedCount: 1,
        rejectedFalsePositiveCount: 0,
        reversedCount: 0,
      },
    },
  };
  const dailyEmbed = buildDailyReportEmbed(report);
  assert.ok(dailyEmbed.data.title?.includes('2026-12-22'));
});

test('SpamDetector catches coordinated cross-user spam floods', () => {
  const detector = new SpamDetector();
  const t0 = 1_700_000_100_000;
  let lastReasons: string[] = [];

  for (let i = 1; i <= 3; i++) {
    const res = detector.inspect({
      serverId: 'srv-coord',
      userId: `attacker-${i}`,
      content: 'free robux giveaway claim immediately right now',
      mentionCount: 0,
      containsEveryoneOrHere: false,
      burstThreshold: 10,
      windowSeconds: 10,
      duplicateThreshold: 10,
      nowMs: t0 + i * 500,
    });
    lastReasons = res.reasons;
  }

  assert.ok(lastReasons.some((r) => r.startsWith('coordinated_spam_across_users:3')));
});

test('public moderation cards render Arabic details for all 6 actions', () => {
  const cases: Array<{ type: string; expectedLabel: string; duration: number | null; expectDuration: boolean }> = [
    { type: 'WARNING', expectedLabel: 'تحذير', duration: null, expectDuration: false },
    { type: 'DELETE_MESSAGE', expectedLabel: 'حذف رسالة', duration: null, expectDuration: false },
    { type: 'TIMEOUT', expectedLabel: 'كتم مؤقت', duration: 15, expectDuration: true },
    { type: 'KICK', expectedLabel: 'طرد', duration: null, expectDuration: false },
    { type: 'TEMP_BAN', expectedLabel: 'حظر مؤقت', duration: 1440, expectDuration: true },
    { type: 'PERMANENT_BAN', expectedLabel: 'حظر دائم', duration: null, expectDuration: false },
  ];

  for (const tc of cases) {
    const card = buildPublicModerationCard({
      discordUserId: '123456789012345678',
      discordUsername: 'TestPlayer',
      actionType: tc.type,
      reason: 'مخالفة قوانين السيرفر',
      durationMinutes: tc.duration,
      caseNumber: 'CASE-2026-00010',
      timestamp: new Date('2026-12-28T11:00:00.000Z'),
    });

    const json = card.toJSON();
    const content = JSON.stringify(json);
    assert.ok(content.includes('إجراء إشرافي'));
    assert.ok(content.includes('<@123456789012345678>'));
    assert.ok(content.includes(tc.expectedLabel));
    assert.ok(content.includes('مخالفة قوانين السيرفر'));
    assert.ok(content.includes('CASE-2026-00010'));
    assert.ok(content.includes('<t:'));
    assert.equal(content.includes(' · ' + (tc.duration === 1440 ? 'يوم واحد' : '15 دقيقة')), tc.expectDuration);
  }
});

test('sendPublicModerationNotice deduplicates and handles missing permissions safely', async () => {
  let sendCount = 0;
  const mockChannel = {
    isTextBased: () => true,
    isDMBased: () => false,
    send: async () => {
      sendCount++;
      return { id: 'sent-1' };
    },
  };
  const mockGuild = {
    id: 'guild-pub-test',
    channels: {
      fetch: async () => mockChannel,
    },
  } as unknown as Parameters<typeof sendPublicModerationNotice>[0];

  const meWithPerms = {
    permissionsIn: () => ({ has: () => true }),
  } as unknown as Parameters<typeof sendPublicModerationNotice>[1];

  const first = await sendPublicModerationNotice(mockGuild, meWithPerms, {
    channelId: 'ch-100',
    discordUserId: 'u-1',
    actionType: 'WARNING',
    reason: 'تحذير تجريبي',
    caseNumber: 'CASE-DEDUPE-1',
  });
  const second = await sendPublicModerationNotice(mockGuild, meWithPerms, {
    channelId: 'ch-100',
    discordUserId: 'u-1',
    actionType: 'WARNING',
    reason: 'تحذير تجريبي',
    caseNumber: 'CASE-DEDUPE-1',
  });

  assert.equal(first, true);
  assert.equal(second, false);
  assert.equal(sendCount, 1);

  const meWithoutPerms = {
    permissionsIn: () => ({ has: () => false }),
  } as unknown as Parameters<typeof sendPublicModerationNotice>[1];

  const denied = await sendPublicModerationNotice(mockGuild, meWithoutPerms, {
    channelId: 'ch-100',
    discordUserId: 'u-2',
    actionType: 'TIMEOUT',
    durationMinutes: 10,
    reason: 'كتم تجريبي',
    caseNumber: 'CASE-PERM-1',
  });
  assert.equal(denied, false);
  assert.equal(sendCount, 1);
});

test('executeDiscordPunishment does NOT send public notice when action fails', async () => {
  let sentCount = 0;
  const mockGuild = {
    id: 'guild-fail-test',
    name: 'Test League',
    members: {
      me: {
        permissions: { has: () => false }, // Missing ModerateMembers
        permissionsIn: () => ({ has: () => true }),
      },
      fetch: async () => ({
        id: 'target-1',
        user: { username: 'Target' },
        moderatable: false,
        send: async () => null,
      }),
    },
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        isDMBased: () => false,
        send: async () => {
          sentCount++;
        },
      }),
    },
  } as unknown as Parameters<typeof executeDiscordPunishment>[0];

  const res = await executeDiscordPunishment(mockGuild, {
    discordUserId: 'target-1',
    channelId: 'ch-violation',
    messageId: 'msg-1',
    actionType: 'TIMEOUT',
    durationMinutes: 15,
    deleteMessage: false,
    notifyUserDm: false,
    reason: 'Test failure',
    caseNumber: 'CASE-FAIL-1',
  });

  assert.equal(res.success, false);
  assert.equal(sentCount, 0);
});

test('buildCustomTemplateDiscordEmbed renders custom color, GIF, fields, and variables', () => {
  const built = buildCustomTemplateDiscordEmbed(
    {
      id: 'tpl-1',
      serverId: 'srv-1',
      templateKey: 'WARNING',
      enabled: true,
      colorHex: '#a855f7',
      contentText: 'Warning [user]',
      title: 'Case [case_number]',
      description: 'Reason: [reason]',
      footerText: 'By [admin] in [server]',
      botName: 'League Sentinel',
      botAvatarUrl: null,
      imageUrl: 'https://media.giphy.com/warn.gif',
      thumbnailUrl: null,
      fields: [{ name: 'Duration', value: '[duration]', inline: true }],
      updatedAt: '2026-12-29T00:00:00Z',
    },
    {
      user: '<@999>',
      case_number: 'CASE-2026-00050',
      reason: 'Unsportsmanlike conduct',
      admin: 'OwnerMod',
      server: 'AFL',
      duration: '15m',
    }
  );

  assert.equal(built.content, 'Warning <@999>');
  const json = built.embed.toJSON();
  assert.equal(json.title, 'Case CASE-2026-00050');
  assert.equal(json.description, 'Reason: Unsportsmanlike conduct');
  assert.equal(json.color, 0xa855f7);
  assert.equal(json.image?.url, 'https://media.giphy.com/warn.gif');
  assert.equal(json.fields?.[0]?.value, '15m');
});

test('notifyRoleOnAdminPunishment verifies Administrator perm, continues on DM failure, and skips non-admins', async () => {
  const { PermissionFlagsBits } = await import('discord.js');

  const dmDelivered: string[] = [];
  const recordedResults: Array<Record<string, unknown>> = [];

  const adminTarget = {
    id: 'target-admin',
    user: { bot: false },
    permissions: { has: (perm: bigint) => perm === PermissionFlagsBits.Administrator },
    roles: { cache: new Map() },
  };
  const nonAdminTarget = {
    id: 'target-user',
    user: { bot: false },
    permissions: { has: () => false },
    roles: { cache: new Map() },
  };
  const recipientOk = {
    id: 'rec-1',
    user: { bot: false },
    roles: { cache: new Map([[ADMIN_NOTIFY_ROLE_ID, true]]) },
    send: async () => { dmDelivered.push('rec-1'); },
  };
  const recipientBlocked = {
    id: 'rec-2',
    user: { bot: false },
    roles: { cache: new Map([[ADMIN_NOTIFY_ROLE_ID, true]]) },
    send: async () => { throw new Error('Cannot send messages to this user'); },
  };

  const cacheMap = new Map<string, unknown>([
    ['target-admin', adminTarget],
    ['target-user', nonAdminTarget],
    ['rec-1', recipientOk],
    ['rec-2', recipientBlocked],
  ]);

  const mockGuild = {
    members: {
      cache: cacheMap,
      fetch: async (id?: string) => (id ? cacheMap.get(id) ?? null : cacheMap),
    },
  } as unknown as Parameters<typeof notifyRoleOnAdminPunishment>[0];

  const mockApi = {
    claimAdminNotification: async (caseId: string) => ({
      shouldNotify: true,
      caseData: {
        caseId,
        caseNumber: 'CASE-2026-00777',
        discordUserId: 'target-admin',
        discordUsername: 'AdminOffender',
        actionType: 'WARNING',
        reason: 'Approved admin violation',
        durationMinutes: null,
        moderatorName: 'OwnerUser',
        caseUrl: 'https://dash.local/cases?open=c-1',
      },
    }),
    reportAdminNotificationResult: async (_caseId: string, payload: Record<string, unknown>) => {
      recordedResults.push(payload);
    },
  };

  const nonAdminRes = await notifyRoleOnAdminPunishment(
    mockGuild,
    { caseId: 'c-0', discordUserId: 'target-user' },
    mockApi
  );
  assert.equal(nonAdminRes.notified, false);
  assert.equal(nonAdminRes.reason, 'TARGET_NOT_ADMIN');

  const adminRes = await notifyRoleOnAdminPunishment(
    mockGuild,
    { caseId: 'c-1', discordUserId: 'target-admin' },
    mockApi
  );
  assert.equal(adminRes.notified, true);
  assert.equal(adminRes.recipientsCount, 2);
  assert.equal(adminRes.deliveredCount, 1);
  assert.deepEqual(dmDelivered, ['rec-1']);
  assert.equal(recordedResults[0].status, 'PARTIAL');

  const embed = buildAdminPunishmentDmEmbed({
    discordUsername: 'AdminOffender',
    discordUserId: 'target-admin',
    caseNumber: 'CASE-2026-00777',
    actionType: 'WARNING',
    reason: 'Approved admin violation',
    durationMinutes: 30,
    moderatorName: 'OwnerUser',
    caseUrl: 'https://dash.local/cases?open=c-1',
  }).toJSON();
  assert.ok(embed.title?.includes('CASE-2026-00777'));
  assert.ok(embed.fields?.some((f) => f.value.includes('target-admin')));
  assert.ok(embed.fields?.some((f) => f.value.includes('OwnerUser')));
});

test('Slash commands (/ticket, /reports), Ticket Panel, and Period Report Embeds render cleanly', async () => {
  const commands = buildBotSlashCommands();
  assert.ok(commands.some((c) => c.name === 'ticket'));
  assert.ok(commands.some((c) => c.name === 'reports'));

  const panel = buildTicketPanelPayload('Click below for help');
  assert.equal(panel.embeds[0].toJSON().title, 'Support Center');
  assert.equal(panel.components[0].toJSON().components.length, 1);

  const dailyEmbeds = buildPeriodReportEmbeds(
    {
      reportType: 'DAILY',
      periodKey: '2026-12-29',
      periodStart: '2026-12-29',
      periodEnd: '2026-12-29',
      timezone: 'Africa/Algiers',
      serverId: 'srv-1',
      totalCases: 4,
      approvedCases: 3,
      pendingCases: 1,
      rejectedCases: 0,
      punishmentsByType: [{ actionType: 'WARNING', count: 3 }],
      topViolatedRules: [{ ruleCode: 'RULE-02', ruleName: 'الإساءة اللفظية', count: 2 }],
      adminActivity: [{ adminUsername: 'OwnerMod', reviewsCount: 3 }],
      previousPeriod: { hasData: true, totalCases: 2, approvedCases: 2, deltaCases: 2 },
      generatedAt: '2026-12-30T10:00:00.000Z',
    },
    true
  );
  const dailyJson = JSON.stringify(dailyEmbeds.map((e) => e.toJSON()));
  assert.ok(dailyJson.includes('[تجريبي]'));
  assert.ok(dailyJson.includes('التقرير اليومي للإشراف'));
  assert.ok(dailyJson.includes('إجمالي القضايا'));
  assert.ok(dailyJson.includes('تحذير'));

  const embeds = buildPeriodReportEmbeds({
    reportType: 'WEEKLY',
    periodKey: '2026-W52',
    periodStart: '2026-12-21',
    periodEnd: '2026-12-27',
    timezone: 'Africa/Algiers',
    serverId: 'srv-1',
    totalCases: 12,
    approvedCases: 8,
    pendingCases: 3,
    rejectedCases: 1,
    punishmentsByType: [{ actionType: 'TIMEOUT', count: 6 }],
    topViolatedRules: [{ ruleCode: 'RULE-01', ruleName: 'الاحترام', count: 5 }],
    adminActivity: [{ adminUsername: 'OwnerMod', reviewsCount: 8 }],
    previousPeriod: { hasData: false, totalCases: 0, approvedCases: 0, deltaCases: 12 },
    generatedAt: '2026-12-30T10:00:00.000Z',
  });
  assert.equal(embeds.length, 2);
  assert.ok(embeds[0].toJSON().title?.includes('التقرير الأسبوعي للإشراف'));
  assert.equal(embeds[0].toJSON().color, 0xa855f7);
  const weeklyJson = JSON.stringify(embeds.map((e) => e.toJSON()));
  assert.ok(weeklyJson.includes('كتم مؤقت'));
  assert.ok(weeklyJson.includes('OwnerMod'));
  assert.ok(weeklyJson.includes('مقارنة بالفترة السابقة'));

  const monthlyEmbeds = buildPeriodReportEmbeds({
    reportType: 'MONTHLY',
    periodKey: '2026-11',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    timezone: 'Africa/Algiers',
    serverId: 'srv-1',
    totalCases: 30,
    approvedCases: 20,
    pendingCases: 5,
    rejectedCases: 5,
    punishmentsByType: [{ actionType: 'PERMANENT_BAN', count: 1 }],
    topViolatedRules: [],
    adminActivity: [],
    previousPeriod: { hasData: false, totalCases: 0, approvedCases: 0, deltaCases: 30 },
    generatedAt: '2026-12-30T10:00:00.000Z',
  });
  const monthlyJson = JSON.stringify(monthlyEmbeds.map((e) => e.toJSON()));
  assert.ok(monthlyJson.includes('التقرير الشهري للإشراف'));
  assert.ok(monthlyJson.includes('حظر دائم'));
  assert.equal(monthlyEmbeds[0].toJSON().color, 0x10b981);

  // Simulate button ticket_create -> private channel inside Category 1536412938007482450
  const { ChannelType } = await import('discord.js');
  const createdChannels: Array<Record<string, unknown>> = [];
  let editedReply = '';
  let categoryAvailable = true;
  const mockInteraction = {
    guild: {
      id: 'srv-1',
      roles: { everyone: { id: 'everyone-role' }, cache: new Map() },
      members: { me: { id: 'bot-1' } },
      channels: {
        fetch: async (id: string) =>
          categoryAvailable && id === TICKET_CATEGORY_ID
            ? { id: TICKET_CATEGORY_ID, guildId: 'srv-1', type: ChannelType.GuildCategory }
            : null,
        create: async (opts: Record<string, unknown>) => {
          createdChannels.push(opts);
          return {
            id: 'ch-new-ticket',
            parentId: opts.parent,
            send: async () => ({ id: 'msg-1' }),
          };
        },
      },
    },
    user: { id: 'u-55', username: 'TestUser', tag: 'TestUser#0001' },
    customId: 'ticket_create',
    isChatInputCommand: () => false,
    isButton: () => true,
    deferReply: async () => {},
    editReply: async (msg: string) => {
      editedReply = msg;
    },
  };

  const mockApiClient = {
    createTicketFromDiscord: async () => ({
      created: true,
      ticket: { id: 'tk-1', ticketNumber: 'TKT-0001', channelId: 'ch-new-ticket' },
    }),
  };

  await handleBotInteraction(mockInteraction as never, mockApiClient as never);
  assert.equal(createdChannels.length, 1);
  assert.equal(createdChannels[0].parent, '1536412938007482450');
  assert.ok(editedReply.includes('TKT-0001'));

  // Missing category must fail clearly and NOT create a channel outside the category
  categoryAvailable = false;
  await handleBotInteraction(mockInteraction as never, mockApiClient as never);
  assert.equal(createdChannels.length, 1);
  assert.ok(editedReply.includes('1536412938007482450'));

  // Simulate ticket_close -> saves CLOSED in DB, sends closing notice, deletes Discord channel
  let deletedChannels = 0;
  let channelMessagesSent = 0;
  let allowDelete = true;
  let alreadyClosedFlag = false;
  let closeReply = '';

  const closeInteraction = {
    guild: {
      id: 'srv-1',
      channels: {
        fetch: async () => ({
          isTextBased: () => true,
          isDMBased: () => false,
          send: async () => {
            channelMessagesSent++;
            return { id: 'close-msg-1' };
          },
          delete: async () => {
            if (!allowDelete) throw new Error('Missing ManageChannels permission');
            deletedChannels++;
          },
        }),
      },
    },
    channelId: 'ch-new-ticket',
    user: { id: 'admin-1', username: 'AdminCloser', tag: 'AdminCloser#0001' },
    customId: 'ticket_close:tk-1',
    isChatInputCommand: () => false,
    isButton: () => true,
    deferReply: async () => {},
    editReply: async (msg: string) => {
      closeReply = msg;
    },
  };

  const closeApiClient = {
    closeTicketFromDiscord: async () => {
      const wasClosed = alreadyClosedFlag;
      alreadyClosedFlag = true;
      return { alreadyClosed: wasClosed };
    },
  };

  await handleBotInteraction(closeInteraction as never, closeApiClient as never);
  assert.equal(channelMessagesSent, 1);
  assert.equal(deletedChannels, 1);

  // Repeated click does NOT re-delete or duplicate
  await handleBotInteraction(closeInteraction as never, closeApiClient as never);
  assert.equal(deletedChannels, 1);
  assert.ok(closeReply.includes('already closed'));

  // If channel deletion fails, error is reported clearly without false success
  alreadyClosedFlag = false;
  allowDelete = false;
  await handleBotInteraction(closeInteraction as never, closeApiClient as never);
  assert.equal(deletedChannels, 1);
  assert.ok(closeReply.includes('Missing ManageChannels permission'));
});
