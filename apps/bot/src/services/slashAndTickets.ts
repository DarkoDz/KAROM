import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type Interaction,
} from 'discord.js';
import type { PeriodReportSummary, PeriodReportType } from '@league-mod/shared';
import type { BackendApiClient } from './apiClient.js';

export const TICKET_CATEGORY_ID = '1536412938007482450';
const closingTicketsInFlight = new Set<string>();

export function buildBotSlashCommands() {
  const ticketCmd = new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Support ticket system management')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Publish or update the Support Center Create Ticket panel')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Discord channel to publish the ticket panel in')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('message')
            .setDescription('Custom description message for the ticket panel (optional)')
            .setRequired(false)
        )
    );

  const reportsCmd = new SlashCommandBuilder()
    .setName('reports')
    .setDescription('Automated Daily / Weekly / Monthly moderation reports')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Configure report channel, schedules, timezone, and time')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Discord channel to send automated reports to')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
        .addBooleanOption((opt) =>
          opt.setName('daily').setDescription('Enable or disable Daily reports').setRequired(false)
        )
        .addBooleanOption((opt) =>
          opt.setName('weekly').setDescription('Enable or disable Weekly reports').setRequired(false)
        )
        .addBooleanOption((opt) =>
          opt.setName('monthly').setDescription('Enable or disable Monthly reports').setRequired(false)
        )
        .addStringOption((opt) =>
          opt
            .setName('timezone')
            .setDescription('IANA Timezone (default: Africa/Algiers)')
            .setRequired(false)
        )
        .addStringOption((opt) =>
          opt
            .setName('time')
            .setDescription('Report delivery time in HH:MM (24h, e.g. 23:00)')
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('test')
        .setDescription('Generate and send a test report immediately')
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('Report type')
            .setRequired(true)
            .addChoices(
              { name: 'Daily', value: 'DAILY' },
              { name: 'Weekly', value: 'WEEKLY' },
              { name: 'Monthly', value: 'MONTHLY' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('now')
        .setDescription('Generate and send the requested report now')
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('Report type')
            .setRequired(true)
            .addChoices(
              { name: 'Daily', value: 'DAILY' },
              { name: 'Weekly', value: 'WEEKLY' },
              { name: 'Monthly', value: 'MONTHLY' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub.setName('settings').setDescription('Show current automated report settings')
    );

  return [ticketCmd.toJSON(), reportsCmd.toJSON()];
}

export function buildTicketPanelPayload(customMessage?: string | null) {
  const embed = new EmbedBuilder()
    .setColor(0x3b82f6)
    .setTitle('Support Center')
    .setDescription(
      customMessage?.trim() ||
        'Need help? Open a support ticket and our staff team will assist you.'
    )
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket_create')
      .setLabel('Create Ticket')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Primary)
  );

  return { embeds: [embed], components: [row] };
}

const ARABIC_ACTION_LABELS: Record<string, string> = {
  WARNING: 'تحذير',
  DELETE_MESSAGE: 'حذف رسالة',
  TIMEOUT: 'كتم مؤقت',
  KICK: 'طرد',
  TEMP_BAN: 'حظر مؤقت',
  PERMANENT_BAN: 'حظر دائم',
};

function formatArabicAction(actionType: string): string {
  return ARABIC_ACTION_LABELS[actionType] ?? actionType;
}

function formatArabicTimestamp(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('ar-DZ-u-nu-latn', {
      timeZone: timeZone || 'Africa/Algiers',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildPeriodReportEmbeds(
  summary: PeriodReportSummary,
  isTest = false
): EmbedBuilder[] {
  const meta: Record<PeriodReportType, { title: string; color: number }> = {
    DAILY: { title: '📊 التقرير اليومي للإشراف', color: 0x3b82f6 },
    WEEKLY: { title: '📈 التقرير الأسبوعي للإشراف (الإثنين – الأحد)', color: 0xa855f7 },
    MONTHLY: { title: '🗓️ التقرير الشهري للإشراف', color: 0x10b981 },
  };
  const cfg = meta[summary.reportType] ?? meta.DAILY;
  const tz = summary.timezone || 'Africa/Algiers';
  const createdLabel = formatArabicTimestamp(summary.generatedAt, tz);

  const punishmentsText =
    summary.punishmentsByType.length > 0
      ? summary.punishmentsByType
          .map((p) => `• **${formatArabicAction(p.actionType)}**: ${p.count}`)
          .join('\n')
      : 'لا توجد عقوبات مسجلة خلال هذه الفترة.';

  const rulesText =
    summary.topViolatedRules.length > 0
      ? summary.topViolatedRules
          .map((r) => `• \`${r.ruleCode}\` ${r.ruleName}: **${r.count}**`)
          .join('\n')
      : 'لا توجد مخالفات مسجلة خلال هذه الفترة.';

  const adminText =
    summary.adminActivity.length > 0
      ? summary.adminActivity
          .map((a) => `• **${a.adminUsername}**: ${a.reviewsCount} مراجعة`)
          .join('\n')
      : 'لا يوجد نشاط إداري مسجل خلال هذه الفترة.';

  const delta = summary.previousPeriod.deltaCases;
  const comparisonText = summary.previousPeriod.hasData
    ? `الفترة السابقة: **${summary.previousPeriod.totalCases}** قضية (${summary.previousPeriod.approvedCases} معتمدة) | الفارق: **${delta >= 0 ? `+${delta}` : delta}**`
    : 'لا تتوفر بيانات كافية من الفترة السابقة للمقارنة.';

  const primary = new EmbedBuilder()
    .setColor(cfg.color)
    .setTitle(`${isTest ? '[تجريبي] ' : ''}${cfg.title} · ${summary.periodKey}`)
    .setDescription(
      `**الفترة الزمنية:** من \`${summary.periodStart}\` إلى \`${summary.periodEnd}\`\n**المنطقة الزمنية:** \`${tz}\` • **تاريخ الإنشاء:** ${createdLabel}`
    )
    .addFields(
      { name: 'إجمالي القضايا', value: String(summary.totalCases), inline: true },
      { name: 'القضايا المعتمدة', value: String(summary.approvedCases), inline: true },
      { name: 'القضايا المعلقة', value: String(summary.pendingCases), inline: true },
      { name: 'القضايا المرفوضة', value: String(summary.rejectedCases), inline: true },
      { name: 'أنواع العقوبات', value: punishmentsText.slice(0, 1024), inline: false },
      { name: 'أكثر القوانين مخالفة', value: rulesText.slice(0, 1024), inline: false }
    )
    .setFooter({ text: `تقرير إشرافي آلي • ${summary.periodKey}` })
    .setTimestamp(new Date(summary.generatedAt));

  const secondary = new EmbedBuilder()
    .setColor(cfg.color)
    .setTitle(`${cfg.title} · التفاصيل (${summary.periodKey})`)
    .addFields(
      { name: 'نشاط الإداريين', value: adminText.slice(0, 1024), inline: false },
      { name: 'مقارنة بالفترة السابقة', value: comparisonText.slice(0, 1024), inline: false }
    )
    .setFooter({ text: `تقرير إشرافي آلي • ${summary.periodKey}` })
    .setTimestamp(new Date(summary.generatedAt));

  return [primary, secondary];
}

export async function publishPeriodReportToChannel(
  guild: Guild,
  channelId: string,
  summary: PeriodReportSummary,
  isTest = false
): Promise<void> {
  const ch = await guild.channels.fetch(channelId).catch(() => null);
  if (!ch || !ch.isTextBased() || ch.isDMBased()) {
    throw new Error(`Report channel ${channelId} not found or not a guild text channel`);
  }
  const embeds = buildPeriodReportEmbeds(summary, isTest);
  for (const embed of embeds) {
    await ch.send({ embeds: [embed] });
  }
}

export async function handleBotInteraction(
  interaction: Interaction,
  apiClient: BackendApiClient
): Promise<void> {
  if (!interaction.guild) return;

  if (interaction.isChatInputCommand()) {
    await handleSlashCommand(interaction, apiClient);
    return;
  }

  if (interaction.isButton()) {
    await handleButtonInteraction(interaction, apiClient);
  }
}

async function handleSlashCommand(
  interaction: ChatInputCommandInteraction,
  apiClient: BackendApiClient
): Promise<void> {
  const guild = interaction.guild!;
  const memberPerms = interaction.memberPermissions;
  const isAuthorized =
    memberPerms?.has(PermissionFlagsBits.Administrator) ||
    memberPerms?.has(PermissionFlagsBits.ManageGuild);

  if (!isAuthorized) {
    await interaction.reply({
      content: 'You need Administrator or Manage Server permission to run this command.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'ticket' && interaction.options.getSubcommand() === 'setup') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const channel = interaction.options.getChannel('channel', true);
    const customMsg = interaction.options.getString('message');

    const targetCh = await guild.channels.fetch(channel.id).catch(() => null);
    if (!targetCh || !targetCh.isTextBased() || targetCh.isDMBased()) {
      await interaction.editReply('Selected channel is not a valid text channel.');
      return;
    }

    const existingPanel = await apiClient.getTicketPanel(guild.id).catch(() => null);
    const payload = buildTicketPanelPayload(customMsg);

    let messageId: string;
    if (existingPanel?.channelId === targetCh.id && existingPanel.messageId) {
      const oldMsg = await targetCh.messages.fetch(existingPanel.messageId).catch(() => null);
      if (oldMsg) {
        await oldMsg.edit(payload);
        messageId = oldMsg.id;
      } else {
        const sent = await targetCh.send(payload);
        messageId = sent.id;
      }
    } else {
      if (existingPanel?.channelId && existingPanel.messageId) {
        const prevCh = await guild.channels.fetch(existingPanel.channelId).catch(() => null);
        if (prevCh && prevCh.isTextBased()) {
          const prevMsg = await prevCh.messages.fetch(existingPanel.messageId).catch(() => null);
          if (prevMsg) await prevMsg.delete().catch(() => {});
        }
      }
      const sent = await targetCh.send(payload);
      messageId = sent.id;
    }

    await apiClient.saveTicketPanel({
      serverId: guild.id,
      channelId: targetCh.id,
      messageId,
      customMessage: customMsg ?? null,
    });

    await interaction.editReply(`Support Center panel published in <#${targetCh.id}>.`);
    return;
  }

  if (interaction.commandName === 'reports') {
    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === 'setup') {
      const channel = interaction.options.getChannel('channel', true);
      const daily = interaction.options.getBoolean('daily');
      const weekly = interaction.options.getBoolean('weekly');
      const monthly = interaction.options.getBoolean('monthly');
      const timezone = interaction.options.getString('timezone') ?? 'Africa/Algiers';
      const time = interaction.options.getString('time') ?? undefined;

      const updated = await apiClient.setupReports({
        serverId: guild.id,
        channelId: channel.id,
        ...(daily !== null ? { daily } : {}),
        ...(weekly !== null ? { weekly } : {}),
        ...(monthly !== null ? { monthly } : {}),
        timezone,
        ...(time ? { time } : {}),
      });

      await interaction.editReply(
        `Reports configured for <#${updated.channelId}> | Daily: ${updated.daily} | Weekly: ${updated.weekly} | Monthly: ${updated.monthly} | Timezone: \`${updated.timezone}\` | Time: \`${updated.time}\``
      );
      return;
    }

    if (sub === 'settings') {
      const { config, lastSent } = await apiClient.getReportSettings(guild.id);
      await interaction.editReply(
        [
          `**Channel:** ${config.channelId ? `<#${config.channelId}>` : 'Not set'}`,
          `**Daily:** ${config.daily ? 'Enabled' : 'Disabled'} (Last: ${lastSent.DAILY?.periodKey ?? 'Never'})`,
          `**Weekly:** ${config.weekly ? 'Enabled' : 'Disabled'} (Last: ${lastSent.WEEKLY?.periodKey ?? 'Never'})`,
          `**Monthly:** ${config.monthly ? 'Enabled' : 'Disabled'} (Last: ${lastSent.MONTHLY?.periodKey ?? 'Never'})`,
          `**Timezone:** \`${config.timezone}\` | **Time:** \`${config.time}\``,
        ].join('\n')
      );
      return;
    }

    if (sub === 'test' || sub === 'now') {
      const reportType = interaction.options.getString('type', true) as PeriodReportType;
      const isTest = sub === 'test';
      const generated = await apiClient.generatePeriodReport({
        serverId: guild.id,
        reportType,
        isTest,
      });

      const targetChannelId = generated.channelId || interaction.channelId;
      try {
        await publishPeriodReportToChannel(guild, targetChannelId, generated.summary, isTest);
        if (generated.reportId) {
          await apiClient.reportPeriodDelivery(generated.reportId, 'SENT');
        }
        await interaction.editReply(
          `${isTest ? 'Test' : ''} ${reportType} report sent to <#${targetChannelId}>.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (generated.reportId) {
          await apiClient.reportPeriodDelivery(generated.reportId, 'FAILED', msg).catch(() => {});
        }
        await interaction.editReply(`Failed to send report: ${msg}`);
      }
    }
  }
}

async function handleButtonInteraction(
  interaction: ButtonInteraction,
  apiClient: BackendApiClient
): Promise<void> {
  const guild = interaction.guild!;

  if (interaction.customId === 'ticket_create') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const category = await guild.channels.fetch(TICKET_CATEGORY_ID).catch(() => null);
    if (!category || category.guildId !== guild.id || category.type !== ChannelType.GuildCategory) {
      await interaction.editReply(
        `Unable to create ticket: Ticket Category (\`${TICKET_CATEGORY_ID}\`) was not found or is invalid in this server.`
      );
      return;
    }

    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    const safeName = interaction.user.username
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '')
      .slice(0, 16) || 'user';

    const staffOverwrites = Array.from(guild.roles.cache.values())
      .filter(
        (r) =>
          r.id !== guild.id &&
          (r.permissions.has(PermissionFlagsBits.Administrator) ||
            r.permissions.has(PermissionFlagsBits.ManageGuild))
      )
      .map((r) => ({
        id: r.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      }));

    const ticketChannel = await guild.channels.create({
      name: `ticket-${safeName}`,
      type: ChannelType.GuildText,
      parent: category.id,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
          ],
        },
        ...(me
          ? [
              {
                id: me.id,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.SendMessages,
                  PermissionFlagsBits.ReadMessageHistory,
                  PermissionFlagsBits.ManageChannels,
                ],
              },
            ]
          : []),
        ...staffOverwrites,
      ],
    });

    const created = await apiClient.createTicketFromDiscord({
      serverId: guild.id,
      discordUserId: interaction.user.id,
      discordUsername: interaction.user.username,
      channelId: ticketChannel.id,
      subject: `Support Ticket from ${interaction.user.username}`,
      initialMessage: `Ticket opened via Support Center panel by ${interaction.user.tag}`,
    });

    if (!created.created || !created.ticket) {
      await ticketChannel.delete('User already has an open support ticket').catch(() => {});
      const existingCh = created.existingTicket?.channelId
        ? `<#${created.existingTicket.channelId}>`
        : created.existingTicket?.ticketNumber || 'existing ticket';
      await interaction.editReply(
        `You already have an open support ticket (${existingCh}). Please use your existing ticket.`
      );
      return;
    }

    const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket_close:${created.ticket.id}`)
        .setLabel('Close Ticket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger)
    );

    const welcomeEmbed = new EmbedBuilder()
      .setColor(0x3b82f6)
      .setTitle(`Support Ticket · ${created.ticket.ticketNumber}`)
      .setDescription(
        `Hello <@${interaction.user.id}>! Our staff team has been notified and will assist you here.\nYou can also close this ticket using the button below.`
      )
      .setTimestamp();

    await ticketChannel.send({
      content: `<@${interaction.user.id}>`,
      embeds: [welcomeEmbed],
      components: [closeRow],
    });

    await interaction.editReply(
      `Your support ticket **${created.ticket.ticketNumber}** has been created: <#${ticketChannel.id}>`
    );
    return;
  }

  if (interaction.customId.startsWith('ticket_close:')) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const ticketId = interaction.customId.slice('ticket_close:'.length);
    const lockKey = `${guild.id}:${ticketId || interaction.channelId}`;

    if (closingTicketsInFlight.has(lockKey)) {
      await interaction.editReply('Ticket close is already in progress.');
      return;
    }

    closingTicketsInFlight.add(lockKey);
    try {
      const closeRes = await apiClient.closeTicketFromDiscord({
        serverId: guild.id,
        ticketId,
        channelId: interaction.channelId,
        closedById: interaction.user.id,
        closedByUsername: interaction.user.username,
      });

      if (closeRes?.alreadyClosed) {
        await interaction.editReply('This ticket is already closed.');
        return;
      }

      const ch = await guild.channels.fetch(interaction.channelId).catch(() => null);
      if (!ch || !ch.isTextBased() || ch.isDMBased()) {
        await interaction.editReply(
          'Ticket saved as CLOSED in database, but the Discord channel could not be found for deletion.'
        );
        return;
      }

      await ch
        .send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xef4444)
              .setTitle('🔒 تم إغلاق التذكرة')
              .setDescription(
                `تم حفظ التذكرة ورسائلها بحالة **CLOSED** بواسطة <@${interaction.user.id}>. سيتم حذف القناة الآن.`
              )
              .setTimestamp(),
          ],
        })
        .catch(() => {});

      try {
        await ch.delete(`Ticket closed by ${interaction.user.username}`);
        await interaction.editReply('تم إغلاق التذكرة وحفظ السجل وحذف القناة بنجاح.').catch(() => {});
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[bot] Failed to delete ticket channel ${interaction.channelId}:`, msg);
        await interaction.editReply(
          `تم حفظ التذكرة بحالة CLOSED في قاعدة البيانات، لكن فشل حذف قناة Discord: ${msg}`
        );
      }
    } finally {
      closingTicketsInFlight.delete(lockKey);
    }
  }
}
