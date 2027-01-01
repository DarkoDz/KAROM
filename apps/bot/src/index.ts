import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  Options,
  PermissionFlagsBits,
  type Guild,
  type Message,
} from 'discord.js';
import type {
  AiConfiguration,
  BotConfiguration,
  BotConnectionState,
  DailyReport,
  EmbedTemplate,
  PeriodReportSummary,
  SystemLanguage,
} from '@league-mod/shared';
import { loadBotEnv } from './config/env.js';
import {
  BackendApiClient,
  createCommandOnce,
  createNonActionCommandRunner,
  runAndReportAction,
  sendOptionalNotice,
  type BotCommand,
} from './services/apiClient.js';
import { ChannelContextBuffer } from './services/contextBuffer.js';
import { createHeartbeatLoop, stopBotTimers } from './services/heartbeatLoop.js';
import { SpamDetector } from './services/spamDetector.js';
import { RetryMessageQueue } from './services/retryMessageQueue.js';
import {
  buildDailyReportEmbed,
  buildModerationLogEmbed,
  buildModerationResultEmbed,
  executeDiscordPunishment,
  extractGuildMetadata,
  memberHasImmuneRole,
  notifyRoleOnAdminPunishment,
  notifyRoleOnAdminPunishmentFailure,
  reverseDiscordPunishment,
  shouldMonitorChannel,
} from './services/discordModerationExecutor.js';
import {
  buildBotSlashCommands,
  handleBotInteraction,
  publishPeriodReportToChannel,
} from './services/slashAndTickets.js';

const env = loadBotEnv();
const contextBuffer = new ChannelContextBuffer(30);
const spamDetector = new SpamDetector();
const processActionCommandOnce = createCommandOnce();
const runNonActionCommand = createNonActionCommandRunner(32);
let activeMessages = 0;
let skippedMessages = 0;
let heartbeatLoop: ReturnType<typeof createHeartbeatLoop> | null = null;

let activeServerId = env.discordGuildId;
let currentBotConfig: BotConfiguration | null = null;
let currentAiConfig: AiConfiguration | null = null;
let currentEmbedTemplates: EmbedTemplate[] = [];
let currentConnectionState: BotConnectionState = 'offline';
let currentDisconnectReason: string | null = null;
let dashboardBaseUrl = 'http://localhost:5173';

function activeLanguage(): SystemLanguage {
  return currentBotConfig?.systemLanguage === 'en' ? 'en' : 'ar';
}

const client: Client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    MessageManager: 50,
  }),
  sweepers: {
    ...Options.DefaultSweeperSettings,
    messages: {
      interval: 300,
      lifetime: 900,
    },
    users: {
      interval: 900,
      filter: () => (user) => user.bot && user.id !== client.user?.id,
    },
  },
});

const apiClient = new BackendApiClient(
  env.httpApiUrl,
  env.wsApiUrl,
  env.botApiSecret,
  handleCommand
);

const messageQueue = new RetryMessageQueue<Message>(
  async (message) => {
    activeMessages++;
    try {
      await processMessage(message);
    } finally {
      activeMessages--;
    }
  },
  {
    maxQueued: 5000,
    baseDelayMs: 1000,
    maxDelayMs: 60_000,
    onError: (error, attempts) => {
      console.error('[bot] Message remains queued for retry', {
        attempts,
        messageQueue: messageQueue.stats(),
        error: error instanceof Error ? error.message : String(error),
      });
    },
  }
);

async function sendModLogEmbed(
  guild: Guild,
  channelId: string | null | undefined,
  embed: ReturnType<typeof buildModerationLogEmbed>
): Promise<void> {
  if (!channelId) return;
  try {
    const ch = await guild.channels.fetch(channelId).catch(() => null);
    if (ch && ch.isTextBased()) {
      await ch.send({ embeds: [embed] });
    }
  } catch (err) {
    console.warn('[bot] Unable to post to mod log channel:', err);
  }
}

async function syncRemoteConfig(): Promise<void> {
  try {
    const remote = await apiClient.fetchConfig(activeServerId);
    activeServerId = remote.serverId;
    if (remote.dashboardBaseUrl) {
      dashboardBaseUrl = remote.dashboardBaseUrl;
    }
    currentBotConfig = remote.botConfig;
    currentAiConfig = remote.aiConfig;
    currentEmbedTemplates = remote.embedTemplates ?? [];
    for (const cmd of remote.pendingCommands) {
      await handleCommand(cmd);
    }
  } catch (err) {
    console.error('[bot] Failed to sync config from Backend API:', err);
  }
}

function handleCommand(cmd: BotCommand): Promise<void> {
  if (cmd.commandType === 'EXECUTE_ACTION') {
    console.info('[bot] Action command received', {
      commandId: cmd.id, actionId: cmd.payload.actionId, serverId: cmd.serverId,
    });
    return processActionCommandOnce(cmd.id, () => processCommand(cmd));
  }
  return runNonActionCommand(cmd.id, () => processCommand(cmd));
}

async function processCommand(cmd: BotCommand): Promise<void> {
  try {
    const guild = await client.guilds.fetch(cmd.serverId).catch(() => null);

    if (cmd.commandType === 'SYNC_CONFIG') {
      await syncRemoteConfig();
      await apiClient.reportCommandResult(cmd.id, { status: 'COMPLETED', result: { synced: true } });
      return;
    }

    if (!guild) {
      if (cmd.commandType === 'EXECUTE_ACTION' && typeof cmd.payload.actionId === 'string') {
        await runAndReportAction({
          client: apiClient,
          actionId: cmd.payload.actionId,
          commandId: cmd.id,
          execute: async () => ({
            success: false,
            errorMessage: `Bot is not a member of guild ${cmd.serverId}`,
          }),
        });
        return;
      }
      await apiClient.reportCommandResult(cmd.id, {
        status: 'FAILED',
        errorMessage: `Bot is not a member of guild ${cmd.serverId}`,
      });
      return;
    }

    if (cmd.commandType === 'FETCH_GUILD_METADATA') {
      await guild.channels.fetch().catch(() => null);
      await guild.roles.fetch().catch(() => null);
      const meta = extractGuildMetadata(guild);
      await apiClient.reportCommandResult(cmd.id, {
        status: 'COMPLETED',
        result: {
          serverId: guild.id,
          guildName: guild.name,
          channels: meta.channels,
          roles: meta.roles,
        },
      });
      return;
    }

    if (cmd.commandType === 'EXECUTE_ACTION') {
      const p = cmd.payload as {
        actionId: string;
        caseId?: string;
        caseNumber?: string;
        discordUserId: string;
        discordUsername?: string | null;
        channelId: string;
        messageId: string;
        actionType: string;
        durationMinutes: number | null;
        deleteMessage: boolean;
        notifyUserDm: boolean;
        reason: string;
        ruleCode?: string | null;
        ruleName?: string | null;
        moderatorName?: string | null;
        isApprovedCase?: boolean;
        caseUrl?: string | null;
        systemLanguage?: SystemLanguage;
        resultGifEnabled?: boolean;
        resultGifUrl?: string | null;
        modLogChannelId?: string | null;
      };

      const lang: SystemLanguage = p.systemLanguage === 'en' || p.systemLanguage === 'ar' ? p.systemLanguage : activeLanguage();
      const outcome = await runAndReportAction({
        client: apiClient,
        actionId: p.actionId,
        commandId: cmd.id,
        execute: () => executeDiscordPunishment(guild, {
          discordUserId: p.discordUserId,
          channelId: p.channelId,
          messageId: p.messageId,
          actionType: p.actionType,
          durationMinutes: p.durationMinutes,
          deleteMessage: p.deleteMessage,
          notifyUserDm: p.notifyUserDm,
          reason: p.reason,
          caseNumber: p.caseNumber,
          ruleName: p.ruleName ?? undefined,
          moderatorName: p.moderatorName ?? null,
          embedTemplate: currentEmbedTemplates.find(
            (template) => template.templateKey === (p.actionType === 'TIMEOUT' ? 'TIMEOUT' : 'WARNING')
          ) ?? null,
          language: lang,
        }),
      });

      if (outcome.success && p.caseId && p.isApprovedCase) {
        void notifyRoleOnAdminPunishment(
          guild,
          { caseId: p.caseId, discordUserId: p.discordUserId },
          apiClient
        ).catch((err) => {
          console.warn('[bot] Admin punishment DM notification error:', err);
        });
      }

      const resolvedLogChannelId = p.modLogChannelId ?? currentBotConfig?.modLogChannelId;
      if (resolvedLogChannelId) {
        const resultEmbed = buildModerationResultEmbed({
          language: lang,
          caseNumber: p.caseNumber || p.actionId,
          discordUsername: p.discordUsername ?? null,
          discordUserId: p.discordUserId,
          ruleCode: p.ruleCode ?? null,
          ruleName: p.ruleName ?? null,
          summary: p.reason,
          actionType: p.actionType,
          durationMinutes: p.durationMinutes,
          resultStatus: outcome.success ? 'EXECUTED' : 'FAILED',
          moderatorName: p.moderatorName ?? null,
          caseUrl: p.caseUrl ?? (p.caseId ? `${dashboardBaseUrl.replace(/\/$/, '')}/cases?caseId=${encodeURIComponent(p.caseId)}` : null),
          resultGifEnabled: outcome.success ? Boolean(p.resultGifEnabled ?? currentBotConfig?.resultGifEnabled) : false,
          resultGifUrl: outcome.success ? (p.resultGifUrl ?? currentBotConfig?.resultGifUrl ?? null) : null,
          errorMessage: outcome.errorMessage ?? null,
        });

        await sendOptionalNotice(async () => {
          const ch = await guild.channels.fetch(resolvedLogChannelId);
          if (ch && ch.isTextBased()) {
            await ch.send({ embeds: [resultEmbed] });
          }
        });
      }
      return;
    }

    if (cmd.commandType === 'REVERSE_ACTION') {
      const p = cmd.payload as {
        caseId?: string;
        caseNumber?: string;
        discordUserId: string;
        discordUsername?: string | null;
        originalActionType: string;
        reason: string;
        moderatorName?: string | null;
        modLogChannelId?: string | null;
      };

      const res = await reverseDiscordPunishment(guild, p);
      await apiClient.reportCommandResult(cmd.id, {
        status: res.success ? 'COMPLETED' : 'FAILED',
        result: res,
        errorMessage: res.errorMessage ?? null,
      });

      const resolvedLogChannelId = p.modLogChannelId ?? currentBotConfig?.modLogChannelId;
      if (resolvedLogChannelId) {
        const lang = activeLanguage();
        const embed = buildModerationResultEmbed({
          language: lang,
          caseNumber: p.caseNumber || '',
          discordUsername: p.discordUsername ?? null,
          discordUserId: p.discordUserId,
          summary: p.reason,
          actionType: 'REVERSAL',
          resultStatus: res.success ? 'REVERSED' : 'FAILED',
          moderatorName: p.moderatorName ?? null,
          caseUrl: p.caseId ? `${dashboardBaseUrl.replace(/\/$/, '')}/cases?caseId=${encodeURIComponent(p.caseId)}` : null,
          errorMessage: res.errorMessage ?? null,
        });
        await sendOptionalNotice(async () => {
          const ch = await guild.channels.fetch(resolvedLogChannelId);
          if (ch && ch.isTextBased()) {
            await ch.send({ embeds: [embed] });
          }
        });
      }
      return;
    }

    if (cmd.commandType === 'PUBLISH_DAILY_REPORT') {
      const p = cmd.payload as {
        reportId: string;
        channelId: string;
        report: DailyReport;
      };
      const ch = await guild.channels.fetch(p.channelId).catch(() => null);
      if (!ch || !ch.isTextBased()) {
        await apiClient.reportCommandResult(cmd.id, {
          status: 'FAILED',
          result: { reportId: p.reportId },
          errorMessage: `Daily report channel ${p.channelId} not found or not text-based`,
        });
        return;
      }

      const embed = buildDailyReportEmbed(p.report, activeLanguage());
      const sent = await ch.send({ embeds: [embed] });
      await apiClient.reportCommandResult(cmd.id, {
        status: 'COMPLETED',
        result: {
          reportId: p.reportId,
          discordMessageId: sent.id,
        },
      });
      return;
    }

    if (cmd.commandType === 'PUBLISH_PERIOD_REPORT') {
      const p = cmd.payload as {
        reportId: string;
        channelId: string;
        summary: PeriodReportSummary;
      };
      try {
        await publishPeriodReportToChannel(guild, p.channelId, p.summary, false);
        await apiClient.reportPeriodDelivery(p.reportId, 'SENT').catch(() => {});
        await apiClient.reportCommandResult(cmd.id, {
          status: 'COMPLETED',
          result: { reportId: p.reportId },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await apiClient.reportPeriodDelivery(p.reportId, 'FAILED', msg).catch(() => {});
        await apiClient.reportCommandResult(cmd.id, {
          status: 'FAILED',
          result: { reportId: p.reportId },
          errorMessage: msg,
        });
      }
      return;
    }

    if (cmd.commandType === 'TICKET_CHANNEL_MESSAGE') {
      const p = cmd.payload as {
        ticketId: string;
        ticketNumber: string;
        channelId: string;
        authorUsername: string;
        content?: string;
        statusUpdate?: string;
      };
      const ch = await guild.channels.fetch(p.channelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased()) {
        if (p.content) {
          await ch.send({
            embeds: [
              new EmbedBuilder()
                .setColor(0x3b82f6)
                .setAuthor({ name: `Staff Reply · ${p.authorUsername}` })
                .setDescription(p.content.slice(0, 4000))
                .setTimestamp(),
            ],
          });
        }
        if (p.statusUpdate) {
          await ch.send({
            embeds: [
              new EmbedBuilder()
                .setColor(p.statusUpdate === 'CLOSED' ? 0xef4444 : 0x10b981)
                .setTitle(`Ticket ${p.ticketNumber} Status: ${p.statusUpdate}`)
                .setDescription(`Updated by **${p.authorUsername}** via Dashboard.`)
                .setTimestamp(),
            ],
          });
        }
      }
      await apiClient.reportCommandResult(cmd.id, {
        status: 'COMPLETED',
        result: { ticketId: p.ticketId },
      });
      return;
    }

    if (cmd.commandType === 'LOCKDOWN_TOGGLE') {
      const p = cmd.payload as {
        active: boolean;
        reason: string;
        channelIds: string[];
        alertChannelId?: string | null;
      };
      const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
      let updatedChannels = 0;

      for (const chId of p.channelIds) {
        const ch = await guild.channels.fetch(chId).catch(() => null);
        if (!ch || !('permissionOverwrites' in ch)) continue;
        if (me && !me.permissionsIn(ch).has(PermissionFlagsBits.ManageRoles)) continue;
        try {
          await ch.permissionOverwrites.edit(guild.roles.everyone, {
            SendMessages: p.active ? false : null,
          });
          updatedChannels++;
        } catch {
          // Continue locking/unlocking remaining channels
        }
      }

      if (p.alertChannelId) {
        const alertCh = await guild.channels.fetch(p.alertChannelId).catch(() => null);
        if (alertCh && alertCh.isTextBased()) {
          const embed = new EmbedBuilder()
            .setColor(p.active ? 0xef4444 : 0x10b981)
            .setTitle(p.active ? 'SERVER LOCKDOWN ENABLED' : 'SERVER LOCKDOWN LIFTED')
            .setDescription(`**Reason:** ${p.reason}\n**Channels Updated:** ${updatedChannels}`)
            .setTimestamp();
          await alertCh.send({ embeds: [embed] }).catch(() => null);
        }
      }

      await apiClient.reportCommandResult(cmd.id, {
        status: 'COMPLETED',
        result: { active: p.active, updatedChannels },
      });
    }
  } catch (err) {
    console.error(`[bot] Error executing command ${cmd.commandType}:`, err);
    try {
      await apiClient.reportCommandResult(cmd.id, {
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    } catch (reportError) {
      console.error(`[bot] Failed to report command ${cmd.id}:`, reportError);
    }
  }
}

async function ensureContextMessages(message: Message, windowSize: number) {
  const channelId = message.channelId;
  if (!contextBuffer.hasChannel(channelId)) {
    try {
      const fetched = await message.channel.messages.fetch({
        limit: Math.min(windowSize + 1, 25),
      });
      const seeded = Array.from(fetched.values())
        .filter((m) => m.id !== message.id)
        .map((m) => ({
          messageId: m.id,
          authorId: m.author.id,
          authorUsername: m.author.username,
          content: m.content,
          timestamp: m.createdAt.toISOString(),
          isReplyToMessageId: m.reference?.messageId ?? null,
        }));
      contextBuffer.seedChannel(channelId, seeded);
    } catch {
      contextBuffer.seedChannel(channelId, []);
    }
  }

  const context = contextBuffer.getRecent(channelId, windowSize, message.id);
  contextBuffer.pushMessage(channelId, {
    messageId: message.id,
    authorId: message.author.id,
    authorUsername: message.author.username,
    content: message.content,
    timestamp: message.createdAt.toISOString(),
    isReplyToMessageId: message.reference?.messageId ?? null,
  });
  return context;
}

client.on(Events.ShardReconnecting, () => {
  currentConnectionState = 'reconnecting';
  currentDisconnectReason = 'Discord gateway reconnecting';
});

client.on(Events.ShardResume, () => {
  currentConnectionState = 'online';
  currentDisconnectReason = null;
});

client.on(Events.ShardDisconnect, (closeEvent) => {
  currentConnectionState = 'offline';
  currentDisconnectReason = closeEvent?.code
    ? `Discord gateway disconnected (code ${closeEvent.code})`
    : 'Discord gateway disconnected';
});

client.on(Events.ShardError, (err) => {
  currentConnectionState = 'reconnecting';
  currentDisconnectReason = err?.message?.slice(0, 200) || 'Discord gateway error';
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[bot] Logged into Discord as ${readyClient.user.tag}`);
  currentConnectionState = 'online';
  currentDisconnectReason = null;
  await syncRemoteConfig();
  apiClient.connectWebSocket(activeServerId);

  try {
    const guild = await readyClient.guilds.fetch(activeServerId).catch(() => null);
    if (guild) {
      await guild.commands.set(buildBotSlashCommands());
      console.log('[bot] Registered guild slash commands (/ticket, /reports).');
    }
  } catch (err) {
    console.warn('[bot] Failed to register slash commands:', err instanceof Error ? err.message : err);
  }

  heartbeatLoop = createHeartbeatLoop(async (includeMetadata, signal) => {
      const guild = await readyClient.guilds.fetch(activeServerId).catch(() => null);
      let channels;
      let roles;
      if (guild && includeMetadata) {
        await guild.channels.fetch().catch(() => null);
        await guild.roles.fetch().catch(() => null);
        const meta = extractGuildMetadata(guild);
        channels = meta.channels;
        roles = meta.roles;
      }

      const stateForBeat: BotConnectionState = readyClient.isReady() ? currentConnectionState : 'reconnecting';
      const pending = await apiClient.sendHeartbeat({
        serverId: activeServerId,
        botOnline: stateForBeat === 'online',
        connectionState: stateForBeat,
        disconnectReason: currentDisconnectReason,
        botLatencyMs: Math.max(0, Math.round(readyClient.ws.ping)),
        botUsername: readyClient.user.tag,
        guildName: guild?.name ?? null,
        guildChannels: channels,
        guildRoles: roles,
      }, signal);

      for (const cmd of pending) {
        void handleCommand(cmd).catch((err) => {
          console.error('[bot] Pending heartbeat command failed:', err);
        });
      }
  }, (err) => {
      console.warn('[bot] Heartbeat error:', err instanceof Error ? err.message : err);
  });
  heartbeatLoop.start();
});

client.on(Events.InteractionCreate, (interaction) => {
  void handleBotInteraction(interaction, apiClient).catch((err) => {
    console.error('[bot] Interaction error:', err);
  });
});

async function processMessage(message: Message): Promise<void> {
  if (!message.guild || message.author.bot || message.system) return;
  if (!currentBotConfig) {
    await syncRemoteConfig();
  }
  if (!currentBotConfig || message.guild.id !== currentBotConfig.serverId) return;
  if (!shouldMonitorChannel(currentBotConfig, message.channelId)) return;

  const memberRoles = message.member ? Array.from(message.member.roles.cache.keys()) : [];
  if (memberHasImmuneRole(memberRoles, currentBotConfig.immuneRoleIds)) {
    return;
  }

  const windowSize = currentAiConfig?.contextWindowSize ?? 10;
  const contextMessages = await ensureContextMessages(message, windowSize);

  const spamSignals = currentBotConfig.spamProtectionEnabled
    ? spamDetector.inspect({
        serverId: message.guild.id,
        userId: message.author.id,
        content: message.content,
        mentionCount: message.mentions.users.size + message.mentions.roles.size,
        containsEveryoneOrHere: message.mentions.everyone,
        burstThreshold: currentBotConfig.spamBurstThreshold,
        windowSeconds: currentBotConfig.spamWindowSeconds,
        duplicateThreshold: currentBotConfig.spamDuplicateThreshold,
      })
    : undefined;

  const channelName =
    'name' in message.channel && typeof message.channel.name === 'string'
      ? message.channel.name
      : message.channelId;

  try {
    const result = await apiClient.submitMessageEvent({
      serverId: message.guild.id,
      channelId: message.channelId,
      channelName,
      messageId: message.id,
      discordUserId: message.author.id,
      discordUsername: message.author.username,
      discordDisplayName: message.member?.displayName ?? message.author.globalName ?? null,
      avatarUrl: message.author.displayAvatarURL(),
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      contextMessages,
      spamSignals,
      attachments: Array.from(message.attachments.values()).map((a) => ({
        filename: a.name,
        contentType: a.contentType ?? null,
      })),
    });

    if (result.violation && result.moderationCase) {
      const c = result.moderationCase as {
        id?: string;
        caseNumber: string;
        ruleCodeSnapshot: string;
        ruleNameSnapshot: string;
        actionTaken: string;
        status: string;
        confidenceScore: number;
        aiExplanation: string;
      };
      const lang: SystemLanguage = result.systemLanguage === 'en' || result.systemLanguage === 'ar'
        ? result.systemLanguage
        : activeLanguage();

      if (result.executeAction) {
        const guild = message.guild;
        const action = result.executeAction;
        const actionOutcome = await runAndReportAction({
          client: apiClient,
          actionId: action.actionId,
          execute: () => executeDiscordPunishment(guild, {
            discordUserId: message.author.id,
            channelId: message.channelId,
            messageId: message.id,
            actionType: action.actionType,
            durationMinutes: action.durationMinutes,
            deleteMessage: action.deleteMessage,
            notifyUserDm: action.notifyUserDm,
            reason: action.reason,
            caseNumber: c.caseNumber,
            ruleName: c.ruleNameSnapshot,
            language: lang,
          }),
        });

        if (!actionOutcome.success && message.member?.permissions.has(PermissionFlagsBits.Administrator)) {
          void notifyRoleOnAdminPunishmentFailure(guild, {
            discordUserId: message.author.id,
            discordUsername: message.author.username,
            caseNumber: c.caseNumber,
            ruleCode: c.ruleCodeSnapshot,
            ruleName: c.ruleNameSnapshot,
            reason: action.reason,
            actionType: action.actionType,
            errorMessage: actionOutcome.errorMessage ?? 'Discord rejected the moderation action.',
            channelId: message.channelId,
            caseUrl: result.dashboardCaseUrl ?? null,
          }).catch((err) => {
            console.warn('[bot] Failed to notify admin role about unexecutable punishment:', err);
          });
        }
      }

      const shouldNotifyChannel =
        Boolean(result.executeAction) || Boolean(result.logPendingReviewsToModChannel);

      if (shouldNotifyChannel && result.modLogChannelId) {
        const embed = buildModerationLogEmbed({
          caseNumber: c.caseNumber,
          discordUsername: message.author.username,
          discordUserId: message.author.id,
          channelId: message.channelId,
          ruleCode: c.ruleCodeSnapshot,
          ruleName: c.ruleNameSnapshot,
          actionTaken: c.actionTaken,
          status: c.status,
          confidenceScore: c.confidenceScore,
          explanation: c.aiExplanation,
          originalMessage: message.content,
          language: lang,
          caseUrl: result.dashboardCaseUrl ?? null,
          resultGifEnabled: Boolean(result.resultGifEnabled ?? currentBotConfig?.resultGifEnabled),
          resultGifUrl: result.resultGifUrl ?? currentBotConfig?.resultGifUrl ?? null,
        });
        await sendModLogEmbed(message.guild, result.modLogChannelId, embed);
      }
    }
  } catch (err) {
    console.error('[bot] Failed processing message event:', err);
    throw err;
  }
}

client.on(Events.MessageCreate, (message) => {
  if (!message.guild || message.author.bot || message.system) return;
  if ('name' in message.channel && typeof message.channel.name === 'string' && message.channel.name.startsWith('ticket-')) {
    void apiClient
      .sendTicketMessageFromDiscord({
        serverId: message.guild.id,
        channelId: message.channelId,
        authorId: message.author.id,
        authorUsername: message.author.username,
        content: message.content || '[Attachment]',
      })
      .catch(() => {});
  }
  // Queue messages in arrival order; provider/network failures remain queued for retry.
  if (!messageQueue.enqueue(message)) {
    skippedMessages++;
    console.error('[bot] Message queue is full; unable to accept message', {
      messageId: message.id,
      queued: messageQueue.stats().queued,
    });
  }
});

const memoryMonitor = setInterval(() => {
  contextBuffer.prune();
  spamDetector.prune();
  processActionCommandOnce.prune();
  const mem = process.memoryUsage();
  let cachedMessages = 0;
  for (const ch of client.channels.cache.values()) {
    if ('messages' in ch && ch.messages?.cache) {
      cachedMessages += ch.messages.cache.size;
    }
  }
  console.info('[bot] Memory metrics', {
    rssMiB: Math.round(mem.rss / 1024 / 1024),
    heapUsedMiB: Math.round(mem.heapUsed / 1024 / 1024),
    heapTotalMiB: Math.round(mem.heapTotal / 1024 / 1024),
    externalMiB: Math.round(mem.external / 1024 / 1024),
    arrayBuffersMiB: Math.round(mem.arrayBuffers / 1024 / 1024),
    activeMessages,
    skippedMessages,
    messageQueue: messageQueue.stats(),
    contextChannels: contextBuffer.size(),
    spamMaps: spamDetector.sizes(),
    cachedCommands: processActionCommandOnce.size(),
    discordCache: {
      guilds: client.guilds.cache.size,
      channels: client.channels.cache.size,
      users: client.users.cache.size,
      messages: cachedMessages,
    },
    analysisCoolingDown: apiClient.isAnalysisCoolingDown(),
  });
  skippedMessages = 0;
}, 60_000);
memoryMonitor.unref();

client.on(Events.GuildMemberAdd, async (member) => {
  if (member.user.bot) return;
  if (currentBotConfig && member.guild.id !== currentBotConfig.serverId) {
    console.warn('[welcome] Ignored member join for a different server', {
      eventServerId: member.guild.id,
      configuredServerId: currentBotConfig.serverId,
    });
    return;
  }

  console.info('[welcome] Member join event received', {
    serverId: member.guild.id,
    channelConfigurationLoaded: Boolean(currentBotConfig),
  });

  try {
    const result = await apiClient.submitMemberJoin({
      serverId: member.guild.id,
      discordUserId: member.id,
      discordUsername: member.user.username,
      discordDisplayName: member.displayName ?? member.user.globalName ?? null,
      avatarUrl: member.user.displayAvatarURL(),
      accountCreatedAt: member.user.createdAt.toISOString(),
    });

    // Raid burst alert
    if (result.raidAlert?.detected && result.raidAlert.alertChannelId) {
      const alertCh = await member.guild.channels
        .fetch(result.raidAlert.alertChannelId)
        .catch(() => null);
      if (alertCh && alertCh.isTextBased()) {
        const alertEmbed = new EmbedBuilder()
          .setColor(0xef4444)
          .setTitle('RAID ALERT — Unusual Join Burst Detected')
          .setDescription(
            `Detected **${result.raidAlert.event?.memberCount ?? '?'}** joins within **${
              result.raidAlert.event?.windowSeconds ?? '?'
            }s**.\nReview in the League Sentinel Dashboard and activate lockdown if needed.`
          )
          .setTimestamp();
        await alertCh.send({ embeds: [alertEmbed] }).catch(() => null);
      }
    }

    // Welcome onboarding message
    const w = result.welcomeConfig;
    console.info('[welcome] Configuration received from API', {
      serverId: member.guild.id,
      enabled: Boolean(w?.enabled),
      channelConfigured: Boolean(w?.channelId),
      sendDm: Boolean(w?.sendDm),
      autoRoleConfigured: Boolean(w?.autoRoleId),
    });
    if (w?.enabled) {
      const formatMsg = (tpl: string) =>
        tpl
          .replace(/\[user\]|\{user\}/gi, `<@${member.id}>`)
          .replace(/\[server\]|\{server\}/gi, member.guild.name);

      const rawColor = (w.embedColor || '#3b82f6').replace('#', '');
      const parsedColor = Number.parseInt(rawColor, 16);
      const welcomeEmbed = new EmbedBuilder()
        .setColor(Number.isFinite(parsedColor) ? parsedColor : 0x3b82f6)
        .setTitle(formatMsg(w.embedTitle || `Welcome to ${member.guild.name}`).slice(0, 256))
        .setDescription(
          formatMsg(w.embedDescription || `${w.messageEn}\n\n${w.messageAr}`).slice(0, 4096)
        )
        .setTimestamp();

      if (w.imageUrl) {
        try {
          welcomeEmbed.setImage(new URL(w.imageUrl).toString());
        } catch {
          // ignore invalid URL
        }
      }
      if (w.thumbnailUrl) {
        try {
          welcomeEmbed.setThumbnail(new URL(w.thumbnailUrl).toString());
        } catch {
          // ignore invalid URL
        }
      }

      if (w.channelId) {
        const ch = await member.guild.channels.fetch(w.channelId).catch((err) => {
          console.warn('[welcome] Could not fetch configured welcome channel', {
            serverId: member.guild.id,
            channelId: w.channelId,
            error: err instanceof Error ? err.message : String(err),
          });
          return null;
        });
        if (!ch) {
          console.warn('[welcome] Configured welcome channel was not found or is inaccessible', {
            serverId: member.guild.id,
            channelId: w.channelId,
          });
        } else if (!ch.isTextBased() || !('send' in ch)) {
          console.warn('[welcome] Configured welcome channel cannot receive messages', {
            serverId: member.guild.id,
            channelId: w.channelId,
            channelType: ch.type,
          });
        } else {
          try {
            await ch.send({ content: `<@${member.id}>`, embeds: [welcomeEmbed] });
            console.info('[welcome] Welcome message sent', {
              serverId: member.guild.id,
              channelId: w.channelId,
              memberId: member.id,
            });
          } catch (err) {
            console.error('[welcome] Failed to send welcome message; check View Channel, Send Messages and Embed Links permissions', {
              serverId: member.guild.id,
              channelId: w.channelId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      } else {
        console.warn('[welcome] Welcome is enabled but no channel is configured', {
          serverId: member.guild.id,
        });
      }
      if (w.sendDm) {
        await member.send({ embeds: [welcomeEmbed] }).catch((err) => {
          console.warn('[welcome] Could not send welcome DM', {
            memberId: member.id,
            error: err instanceof Error ? err.message : String(err),
          });
          return null;
        });
      }
      if (w.autoRoleId) {
        await member.roles.add(w.autoRoleId).catch((err) => {
          console.warn('[welcome] Could not assign configured auto-role', {
            serverId: member.guild.id,
            roleId: w.autoRoleId,
            error: err instanceof Error ? err.message : String(err),
          });
          return null;
        });
      }
    }
  } catch (err) {
    console.warn('[bot] GuildMemberAdd handler error:', err instanceof Error ? err.message : err);
  }
});

client.login(env.discordBotToken).catch((err) => {
  console.error('[bot] Fatal Discord login error:', err);
  process.exit(1);
});

const shutdown = async () => {
  console.log('[bot] Shutting down Discord bot...');
  stopBotTimers(heartbeatLoop, memoryMonitor);
  currentConnectionState = 'offline';
  currentDisconnectReason = 'Bot process shutting down';
  await apiClient.sendDisconnectHeartbeat(activeServerId, currentDisconnectReason);
  apiClient.close();
  client.destroy();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
