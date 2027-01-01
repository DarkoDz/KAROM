import {
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  escapeMarkdown,
  type Guild,
  type GuildMember,
} from 'discord.js';
import {
  renderEmbedTemplate,
  translate,
  type BotConfiguration,
  type DailyReport,
  type DiscordChannelInfo,
  type DiscordRoleInfo,
  type EmbedTemplate,
  type EmbedTemplateVariables,
  type SystemLanguage,
  type TranslationKey,
} from '@league-mod/shared';

const MAX_TIMEOUT_MINUTES = 40320; // Discord limit: 28 days
export const ADMIN_NOTIFY_ROLE_ID = '1564696681725825054';

export function buildAdminPunishmentDmEmbed(params: {
  discordUsername: string;
  discordUserId: string;
  caseNumber: string;
  actionType: string;
  reason: string;
  durationMinutes?: number | null;
  moderatorName: string;
  caseUrl?: string | null;
}): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0xef4444)
    .setTitle(`🛡️ إشعار عقوبة إداري معتمدة · ${params.caseNumber}`)
    .setDescription(
      `تم اعتماد وتوثيق قضية تخص عضوًا يمتلك صلاحية **Administrator** في السيرفر.`
    )
    .addFields(
      { name: 'الإداري المستهدف', value: params.discordUsername || 'Unknown', inline: true },
      { name: 'Discord ID', value: `\`${params.discordUserId}\``, inline: true },
      { name: 'رقم القضية', value: params.caseNumber, inline: true },
      { name: 'نوع العقوبة المسجلة', value: params.actionType, inline: true },
      { name: 'المشرف المعتمد', value: params.moderatorName, inline: true }
    )
    .setTimestamp();

  if (params.durationMinutes !== null && params.durationMinutes !== undefined && params.durationMinutes > 0) {
    embed.addFields({ name: 'المدة', value: `${params.durationMinutes} دقيقة`, inline: true });
  }
  embed.addFields({
    name: 'سبب العقوبة',
    value: (params.reason || '—').slice(0, 1024),
    inline: false,
  });
  if (params.caseUrl) {
    embed.addFields({ name: 'رابط القضية', value: params.caseUrl, inline: false });
  }
  return embed;
}

export async function notifyRoleOnAdminPunishment(
  guild: Guild,
  params: { caseId: string; discordUserId: string },
  notifyClient: {
    claimAdminNotification: (
      caseId: string,
      roleId: string
    ) => Promise<{
      shouldNotify: boolean;
      reason?: string;
      caseData?: {
        caseId: string;
        caseNumber: string;
        discordUserId: string;
        discordUsername: string;
        actionType: string;
        reason: string;
        durationMinutes: number | null;
        moderatorName: string;
        caseUrl?: string | null;
      };
    }>;
    reportAdminNotificationResult: (
      caseId: string,
      payload: {
        status: 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_RECIPIENTS';
        recipientsCount: number;
        deliveredCount: number;
        errors: Array<{ userId: string; error: string }>;
      }
    ) => Promise<void>;
  }
): Promise<{ notified: boolean; reason?: string; deliveredCount: number; recipientsCount: number }> {
  const targetMember = await guild.members.fetch(params.discordUserId).catch(() => null);
  if (!targetMember || !targetMember.permissions.has(PermissionFlagsBits.Administrator)) {
    return { notified: false, reason: 'TARGET_NOT_ADMIN', deliveredCount: 0, recipientsCount: 0 };
  }

  const claim = await notifyClient.claimAdminNotification(params.caseId, ADMIN_NOTIFY_ROLE_ID);
  if (!claim.shouldNotify || !claim.caseData) {
    return {
      notified: false,
      reason: claim.reason ?? 'NOT_ELIGIBLE',
      deliveredCount: 0,
      recipientsCount: 0,
    };
  }

  await guild.members.fetch().catch(() => null);
  const recipients = Array.from(guild.members.cache.values()).filter(
    (m) => !m.user.bot && m.roles.cache.has(ADMIN_NOTIFY_ROLE_ID)
  );

  if (recipients.length === 0) {
    await notifyClient
      .reportAdminNotificationResult(params.caseId, {
        status: 'NO_RECIPIENTS',
        recipientsCount: 0,
        deliveredCount: 0,
        errors: [],
      })
      .catch(() => {});
    return { notified: false, reason: 'NO_RECIPIENTS', deliveredCount: 0, recipientsCount: 0 };
  }

  const embed = buildAdminPunishmentDmEmbed(claim.caseData);
  let deliveredCount = 0;
  const errors: Array<{ userId: string; error: string }> = [];

  for (const recipient of recipients) {
    try {
      await recipient.send({ embeds: [embed] });
      deliveredCount++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[bot] Failed to send Admin DM to ${recipient.id}:`, msg);
      errors.push({ userId: recipient.id, error: msg.slice(0, 300) });
    }
  }

  const status =
    deliveredCount === recipients.length
      ? 'SENT'
      : deliveredCount > 0
        ? 'PARTIAL'
        : 'FAILED';

  await notifyClient
    .reportAdminNotificationResult(params.caseId, {
      status,
      recipientsCount: recipients.length,
      deliveredCount,
      errors,
    })
    .catch((err) => {
      console.warn('[bot] Failed to record admin notification result:', err);
    });

  return { notified: deliveredCount > 0, deliveredCount, recipientsCount: recipients.length };
}


export async function notifyRoleOnAdminPunishmentFailure(
  guild: Guild,
  params: {
    discordUserId: string;
    discordUsername: string;
    caseNumber: string;
    ruleCode: string;
    ruleName: string;
    reason: string;
    actionType: string;
    errorMessage: string;
    channelId: string;
    caseUrl?: string | null;
  }
): Promise<{ notified: boolean; deliveredCount: number; recipientsCount: number }> {
  const targetMember = await guild.members.fetch(params.discordUserId).catch(() => null);
  if (!targetMember || !targetMember.permissions.has(PermissionFlagsBits.Administrator)) {
    return { notified: false, deliveredCount: 0, recipientsCount: 0 };
  }

  await guild.members.fetch().catch(() => null);
  const recipients = Array.from(guild.members.cache.values()).filter(
    (member) => !member.user.bot && member.roles.cache.has(ADMIN_NOTIFY_ROLE_ID)
  );
  if (recipients.length === 0) {
    console.warn('[bot] No members found for admin-failure notification role', {
      roleId: ADMIN_NOTIFY_ROLE_ID,
      guildId: guild.id,
    });
    return { notified: false, deliveredCount: 0, recipientsCount: 0 };
  }

  const embed = new EmbedBuilder()
    .setColor(0xef4444)
    .setTitle(`⚠️ تعذّر تنفيذ عقوبة على إداري · ${params.caseNumber}`)
    .setDescription('اكتشف KAROM مخالفة من عضو يمتلك صلاحية Administrator، لكن Discord رفض تنفيذ العقوبة عليه. يلزم تدخل الإدارة.')
    .addFields(
      { name: 'العضو المستهدف', value: `<@${params.discordUserId}> (${params.discordUsername})`, inline: true },
      { name: 'القانون', value: `${params.ruleCode} — ${params.ruleName}`, inline: true },
      { name: 'العقوبة المطلوبة', value: params.actionType, inline: true },
      { name: 'سبب تعذّر التنفيذ', value: (params.errorMessage || 'سبب غير محدد').slice(0, 900), inline: false },
      { name: 'تفاصيل المخالفة', value: (params.reason || '—').slice(0, 900), inline: false },
      { name: 'القناة', value: `<#${params.channelId}>`, inline: true }
    )
    .setTimestamp();

  if (params.caseUrl) {
    embed.addFields({ name: 'رابط القضية', value: params.caseUrl.slice(0, 1000), inline: false });
  }

  let deliveredCount = 0;
  for (const recipient of recipients) {
    try {
      await recipient.send({ embeds: [embed] });
      deliveredCount++;
    } catch (err) {
      console.warn(`[bot] Failed to send admin enforcement-failure DM to ${recipient.id}:`, err instanceof Error ? err.message : String(err));
    }
  }

  return { notified: deliveredCount > 0, deliveredCount, recipientsCount: recipients.length };
}

const ACTION_LABEL_KEYS: Record<string, TranslationKey> = {
  WARNING: 'bot.action.WARNING',
  DELETE_MESSAGE: 'bot.action.DELETE_MESSAGE',
  TIMEOUT: 'bot.action.TIMEOUT',
  KICK: 'bot.action.KICK',
  TEMP_BAN: 'bot.action.TEMP_BAN',
  PERMANENT_BAN: 'bot.action.PERMANENT_BAN',
  REVERSAL: 'bot.action.REVERSAL',
};

const PUBLIC_ACTION_COLORS: Record<string, number> = {
  WARNING: 0xf59e0b,
  DELETE_MESSAGE: 0xf97316,
  TIMEOUT: 0xeab308,
  KICK: 0xef4444,
  TEMP_BAN: 0xdc2626,
  PERMANENT_BAN: 0x991b1b,
  REVERSAL: 0x10b981,
};

const sentPublicNotices = new Set<string>();

function getActionLabel(actionType: string, language: SystemLanguage): string {
  const key = ACTION_LABEL_KEYS[actionType];
  return key ? translate(language, key) : actionType;
}

function formatDuration(minutes: number, language: SystemLanguage): string {
  if (language === 'en') {
    if (minutes <= 0) return `${minutes}m`;
    if (minutes % 1440 === 0) {
      const days = minutes / 1440;
      return days === 1 ? '1 day' : `${days} days`;
    }
    if (minutes % 60 === 0) {
      const hours = minutes / 60;
      return hours === 1 ? '1 hour' : `${hours} hours`;
    }
    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  }
  if (minutes <= 0) return `${minutes} دقيقة`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? 'يوم واحد' : `${days} يوم`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? 'ساعة واحدة' : `${hours} ساعة`;
  }
  return minutes === 1 ? 'دقيقة واحدة' : `${minutes} دقيقة`;
}

function normalizeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildCustomTemplateDiscordEmbed(
  template: EmbedTemplate,
  vars: EmbedTemplateVariables
): { content?: string; embed: EmbedBuilder } {
  const rendered = renderEmbedTemplate(template, vars);
  const colorInt = Number.parseInt(rendered.colorHex.replace('#', ''), 16);
  const embed = new EmbedBuilder()
    .setColor(Number.isFinite(colorInt) ? colorInt : 0xf59e0b)
    .setTimestamp();

  if (rendered.title) embed.setTitle(rendered.title.slice(0, 256));
  if (rendered.description) embed.setDescription(rendered.description.slice(0, 4096));
  if (rendered.footerText) {
    embed.setFooter({
      text: rendered.footerText.slice(0, 2048),
      iconURL: normalizeHttpUrl(rendered.botAvatarUrl) ?? undefined,
    });
  }
  if (rendered.botName) {
    embed.setAuthor({
      name: rendered.botName.slice(0, 256),
      iconURL: normalizeHttpUrl(rendered.botAvatarUrl) ?? undefined,
    });
  }
  const safeImage = normalizeHttpUrl(rendered.imageUrl);
  if (safeImage) embed.setImage(safeImage);
  const safeThumb = normalizeHttpUrl(rendered.thumbnailUrl);
  if (safeThumb) embed.setThumbnail(safeThumb);

  if (rendered.fields.length > 0) {
    embed.addFields(
      rendered.fields.slice(0, 15).map((f) => ({
        name: (f.name || '—').slice(0, 256),
        value: (f.value || '—').slice(0, 1024),
        inline: Boolean(f.inline),
      }))
    );
  }

  return {
    content: rendered.contentText ? rendered.contentText.slice(0, 2000) : undefined,
    embed,
  };
}

export function buildPublicModerationCard(params: {
  discordUserId: string;
  discordUsername?: string | null;
  actionType: string;
  reason: string;
  ruleName?: string | null;
  durationMinutes?: number | null;
  caseNumber?: string | null;
  timestamp?: Date;
  language?: SystemLanguage;
}): ContainerBuilder {
  const language: SystemLanguage = params.language === 'en' ? 'en' : 'ar';
  const actionLabel = getActionLabel(params.actionType, language);
  const color = PUBLIC_ACTION_COLORS[params.actionType] ?? 0xef4444;
  const now = params.timestamp ?? new Date();
  const unixSeconds = Math.floor(now.getTime() / 1000);

  const duration =
    params.durationMinutes !== null &&
    params.durationMinutes !== undefined &&
    params.durationMinutes > 0 &&
    (params.actionType === 'TIMEOUT' || params.actionType === 'TEMP_BAN')
      ? formatDuration(params.durationMinutes, language)
      : null;

  const memberName = params.discordUsername ? ` · ${escapeMarkdown(params.discordUsername)}` : '';
  const memberHeading = translate(language, 'bot.embed.member');
  const actionHeading = language === 'en' ? 'Action' : 'الإجراء';
  const reasonHeading = language === 'en' ? 'Reason' : 'السبب';
  const noticeHeading = translate(language, 'bot.embed.publicTitle').replace(/^🛡️\s*/, '');
  const defaultReason = language === 'en' ? 'Server rule violation' : 'مخالفة قوانين السيرفر';

  const details = [
    `**${memberHeading}**\n<@${params.discordUserId}>${memberName}`,
    `**${actionHeading}**\n${actionLabel}${duration ? ` · ${duration}` : ''}`,
  ].join('\n\n');

  const caseLabel = language === 'en' ? 'Case' : 'الحالة';
  const footer = [
    params.caseNumber ? `${caseLabel} ${escapeMarkdown(params.caseNumber)}` : null,
    `<t:${unixSeconds}:F>`,
  ]
    .filter(Boolean)
    .join('  •  ');

  return new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# LEAGUE  /  MODERATION\n## ${noticeHeading}\n**${actionLabel}**`)
    )
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(details))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**${reasonHeading}**\n${escapeMarkdown((params.ruleName?.trim() || params.reason || defaultReason).slice(0, 500))}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
}

export async function sendPublicModerationNotice(
  guild: Guild,
  me: GuildMember,
  params: {
    channelId: string;
    messageId?: string;
    discordUserId: string;
    discordUsername?: string | null;
    actionType: string;
    reason: string;
    ruleName?: string | null;
    durationMinutes?: number | null;
    caseNumber?: string | null;
    moderatorName?: string | null;
    embedTemplate?: EmbedTemplate | null;
    language?: SystemLanguage;
  }
): Promise<boolean> {
  if (!params.channelId) return false;
  if (!(params.actionType in ACTION_LABEL_KEYS) || params.actionType === 'REVERSAL') return false;

  // Deduplicate public notices per (guild, channel, case/message, action)
  const dedupeKey = `${guild.id}:${params.channelId}:${params.caseNumber || params.messageId || params.discordUserId}:${params.actionType}`;
  if (sentPublicNotices.has(dedupeKey)) {
    return false;
  }

  try {
    const ch = await guild.channels.fetch(params.channelId).catch(() => null);
    if (!ch || !ch.isTextBased() || ch.isDMBased() || !('send' in ch) || typeof ch.send !== 'function') {
      console.warn(
        `[bot] Cannot send public moderation embed: channel ${params.channelId} not found or not a guild text channel.`
      );
      return false;
    }

    const perms = me.permissionsIn(ch);
    if (
      !perms.has(PermissionFlagsBits.ViewChannel) ||
      !perms.has(PermissionFlagsBits.SendMessages) ||
      !perms.has(PermissionFlagsBits.EmbedLinks)
    ) {
      console.warn(
        `[bot] Missing permissions (ViewChannel/SendMessages/EmbedLinks) to send public moderation embed in channel ${params.channelId}.`
      );
      return false;
    }

    const template = params.embedTemplate;
    if (template?.enabled && (params.actionType === 'WARNING' || params.actionType === 'TIMEOUT')) {
      const duration =
        params.durationMinutes && params.durationMinutes > 0
          ? formatDuration(params.durationMinutes, params.language === 'en' ? 'en' : 'ar')
          : '';
      const custom = buildCustomTemplateDiscordEmbed(template, {
        user: params.discordUsername ? `<@${params.discordUserId}> (${params.discordUsername})` : `<@${params.discordUserId}>`,
        case_number: params.caseNumber ?? '',
        // [reason] in the public embed should show the configured RULES name.
        // The actual moderation/audit reason remains unchanged.
        reason: params.ruleName?.trim() || params.reason,
        admin: params.moderatorName ?? '',
        server: guild.name,
        duration,
      });
      await (ch as unknown as { send: (payload: unknown) => Promise<unknown> }).send({
        content: custom.content,
        embeds: [custom.embed],
        allowedMentions: { parse: [] },
      });
    } else {
      const card = buildPublicModerationCard({
        discordUserId: params.discordUserId,
        discordUsername: params.discordUsername,
        actionType: params.actionType,
        reason: params.reason,
        durationMinutes: params.durationMinutes,
        caseNumber: params.caseNumber,
        language: params.language,
      });
      await (ch as unknown as { send: (payload: unknown) => Promise<unknown> }).send({
        components: [card],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
      });
    }
    sentPublicNotices.add(dedupeKey);
    if (sentPublicNotices.size > 500) {
      const oldest = sentPublicNotices.values().next().value;
      if (oldest) sentPublicNotices.delete(oldest);
    }
    return true;
  } catch (err) {
    console.warn(
      `[bot] Failed to send public moderation embed in channel ${params.channelId}:`,
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

export function shouldMonitorChannel(botConfig: BotConfiguration, channelId: string): boolean {
  if (!botConfig.monitoringEnabled) return false;
  if (botConfig.excludedChannelIds.includes(channelId)) return false;
  if (botConfig.monitorAllChannelsExceptExcluded) return true;
  return botConfig.monitoredChannelIds.includes(channelId);
}

export function memberHasImmuneRole(memberRoleIds: string[], immuneRoleIds: string[]): boolean {
  if (immuneRoleIds.length === 0) return false;
  const immuneSet = new Set(immuneRoleIds);
  return memberRoleIds.some((id) => immuneSet.has(id));
}

export function extractGuildMetadata(guild: Guild): {
  channels: DiscordChannelInfo[];
  roles: DiscordRoleInfo[];
} {
  const channels: DiscordChannelInfo[] = [];
  for (const ch of guild.channels.cache.values()) {
    if (
      ch.type === ChannelType.GuildText ||
      ch.type === ChannelType.GuildAnnouncement ||
      ch.type === ChannelType.GuildForum
    ) {
      channels.push({
        id: ch.id,
        name: ch.name,
        type: ch.type,
        parentName: ch.parent?.name ?? null,
      });
    }
  }
  channels.sort((a, b) => a.name.localeCompare(b.name));

  const roles: DiscordRoleInfo[] = [];
  for (const r of guild.roles.cache.values()) {
    if (r.id === guild.id) continue; // skip @everyone
    roles.push({
      id: r.id,
      name: r.name,
      color: r.color,
      position: r.position,
    });
  }
  roles.sort((a, b) => b.position - a.position);

  return { channels, roles };
}

export async function executeDiscordPunishment(
  guild: Guild,
  params: {
    discordUserId: string;
    channelId: string;
    messageId: string;
    actionType: string;
    durationMinutes: number | null;
    deleteMessage: boolean;
    notifyUserDm: boolean;
    reason: string;
    caseNumber?: string;
    ruleName?: string;
    moderatorName?: string | null;
    embedTemplate?: EmbedTemplate | null;
    language?: SystemLanguage;
  }
): Promise<{ success: boolean; discordReferenceId?: string | null; errorMessage?: string }> {
  const language: SystemLanguage = params.language === 'en' ? 'en' : 'ar';
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me) {
    return { success: false, errorMessage: 'Unable to resolve bot member in target guild.' };
  }

  // Optional offending message deletion
  if (params.deleteMessage && params.channelId && params.messageId) {
    try {
      const ch = await guild.channels.fetch(params.channelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased()) {
        if (me.permissionsIn(ch).has(PermissionFlagsBits.ManageMessages)) {
          await ch.messages.delete(params.messageId).catch(() => null);
        }
      }
    } catch {
      // Non-fatal if message already deleted
    }
  }

  const member = await guild.members.fetch(params.discordUserId).catch(() => null);

  // Notify user via DM (localized according to system language) if configured
  if (params.notifyUserDm && member) {
    const durationText =
      params.durationMinutes && params.durationMinutes > 0
        ? ` (${formatDuration(params.durationMinutes, language)})`
        : '';
    const actionLabel = getActionLabel(params.actionType, language);
    const dmEmbed = new EmbedBuilder()
      .setColor(0xf59e0b)
      .setTitle(
        language === 'en'
          ? `League Moderation Notice (${params.caseNumber || 'Case'})`
          : `إشعار إداري من السيرفر (${params.caseNumber || 'قضية'})`
      )
      .setDescription(
        [
          `**${language === 'en' ? 'Server' : 'السيرفر'}:** ${guild.name}`,
          `**${language === 'en' ? 'Action' : 'الإجراء'}:** ${actionLabel}${durationText}`,
          params.ruleName ? `**${translate(language, 'bot.embed.rule')}:** ${params.ruleName}` : null,
          `**${language === 'en' ? 'Reason' : 'السبب'}:** ${params.reason}`,
          '',
          language === 'en'
            ? 'This action was recorded in accordance with server rules. If you believe an error occurred, please contact server administration.'
            : 'تم اتخاذ هذا الإجراء وفقاً لقوانين السيرفر المعتمدة. إذا كنت تعتقد أن هناك خطأ، يرجى التواصل مع الإدارة.',
        ]
          .filter(Boolean)
          .join('\n')
      )
      .setTimestamp();

    await member.send({ embeds: [dmEmbed] }).catch(() => null);
  }

  let outcome: { success: boolean; discordReferenceId?: string | null; errorMessage?: string };

  try {
    if (params.actionType === 'WARNING' || params.actionType === 'DELETE_MESSAGE') {
      outcome = { success: true, discordReferenceId: params.messageId };
    } else if (params.actionType === 'TIMEOUT') {
      if (!member) {
        return { success: false, errorMessage: 'User is no longer a member of the Discord server.' };
      }
      if (!me.permissions.has(PermissionFlagsBits.ModerateMembers)) {
        return { success: false, errorMessage: 'Bot lacks MODERATE_MEMBERS permission.' };
      }
      if (!member.moderatable) {
        return {
          success: false,
          errorMessage: 'Cannot timeout member due to Discord role hierarchy or administrator status.',
        };
      }
      const mins = Math.min(Math.max(params.durationMinutes ?? 10, 1), MAX_TIMEOUT_MINUTES);
      await member.timeout(mins * 60_000, params.reason.slice(0, 500));
      outcome = { success: true, discordReferenceId: member.id };
    } else if (params.actionType === 'KICK') {
      if (!member) {
        return { success: false, errorMessage: 'User is no longer in the Discord server.' };
      }
      if (!me.permissions.has(PermissionFlagsBits.KickMembers) || !member.kickable) {
        return { success: false, errorMessage: 'Bot lacks KICK_MEMBERS permission or hierarchy.' };
      }
      await member.kick(params.reason.slice(0, 500));
      outcome = { success: true, discordReferenceId: member.id };
    } else if (params.actionType === 'TEMP_BAN' || params.actionType === 'PERMANENT_BAN') {
      if (!me.permissions.has(PermissionFlagsBits.BanMembers)) {
        return { success: false, errorMessage: 'Bot lacks BAN_MEMBERS permission.' };
      }
      if (member && !member.bannable) {
        return {
          success: false,
          errorMessage: 'Cannot ban member due to Discord role hierarchy.',
        };
      }
      await guild.members.ban(params.discordUserId, {
        reason: params.reason.slice(0, 500),
        deleteMessageSeconds: params.deleteMessage ? 3600 : 0,
      });
      outcome = { success: true, discordReferenceId: params.discordUserId };
    } else {
      return { success: false, errorMessage: `Unsupported action type: ${params.actionType}` };
    }
  } catch (err) {
    return {
      success: false,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }

  // Send public localized moderation Embed in the violation channel ONLY after action succeeds
  if (outcome.success) {
    await sendPublicModerationNotice(guild, me, {
      channelId: params.channelId,
      messageId: params.messageId,
      discordUserId: params.discordUserId,
      discordUsername: member?.user?.username ?? null,
      actionType: params.actionType,
      reason: params.reason,
      ruleName: params.ruleName ?? null,
      durationMinutes: params.durationMinutes,
      caseNumber: params.caseNumber,
      moderatorName: params.moderatorName,
      embedTemplate: params.embedTemplate,
      language,
    });
  }

  return outcome;
}

export async function reverseDiscordPunishment(
  guild: Guild,
  params: {
    discordUserId: string;
    originalActionType: string;
    reason: string;
  }
): Promise<{ success: boolean; errorMessage?: string }> {
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me) return { success: false, errorMessage: 'Unable to resolve bot member' };

  if (params.originalActionType === 'TIMEOUT') {
    const member = await guild.members.fetch(params.discordUserId).catch(() => null);
    if (!member) return { success: true };
    if (!me.permissions.has(PermissionFlagsBits.ModerateMembers) || !member.moderatable) {
      return { success: false, errorMessage: 'Bot lacks permission to clear member timeout.' };
    }
    await member.timeout(null, params.reason.slice(0, 500));
    return { success: true };
  }

  if (params.originalActionType === 'TEMP_BAN' || params.originalActionType === 'PERMANENT_BAN') {
    if (!me.permissions.has(PermissionFlagsBits.BanMembers)) {
      return { success: false, errorMessage: 'Bot lacks BAN_MEMBERS permission to unban.' };
    }
    await guild.bans.remove(params.discordUserId, params.reason.slice(0, 500)).catch(() => null);
    return { success: true };
  }

  return { success: true };
}

export function buildModerationResultEmbed(params: {
  language?: SystemLanguage;
  caseNumber: string;
  discordUsername?: string | null;
  discordUserId: string;
  ruleCode?: string | null;
  ruleName?: string | null;
  summary: string;
  actionType: string;
  durationMinutes?: number | null;
  resultStatus: 'EXECUTED' | 'FAILED' | 'PENDING' | 'REVERSED';
  moderatorName?: string | null;
  caseUrl?: string | null;
  resultGifEnabled?: boolean;
  resultGifUrl?: string | null;
  errorMessage?: string | null;
  timestamp?: Date;
}): EmbedBuilder {
  const language: SystemLanguage = params.language === 'en' ? 'en' : 'ar';
  const now = params.timestamp ?? new Date();
  const unixSeconds = Math.floor(now.getTime() / 1000);

  const actionLabel = getActionLabel(params.actionType, language);
  const statusKey = `bot.result.${params.resultStatus}` as TranslationKey;
  const statusLabel = translate(language, statusKey);
  const durationText =
    params.durationMinutes && params.durationMinutes > 0
      ? ` (${formatDuration(params.durationMinutes, language)})`
      : '';

  const color =
    params.resultStatus === 'REVERSED'
      ? 0x10b981
      : params.resultStatus === 'FAILED'
        ? 0xef4444
        : params.resultStatus === 'PENDING'
          ? 0xf59e0b
          : PUBLIC_ACTION_COLORS[params.actionType] ?? 0x3b82f6;

  const memberValue = params.discordUsername
    ? `<@${params.discordUserId}> (\`${escapeMarkdown(params.discordUsername)}\`)`
    : `<@${params.discordUserId}>`;

  const ruleValue = [params.ruleCode, params.ruleName].filter(Boolean).join(' — ');
  const summaryClean = (params.summary || '').trim().slice(0, 500) || (language === 'en' ? 'No details provided.' : 'لا يوجد وصف إضافي.');

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${translate(language, 'bot.embed.resultTitle')} — ${params.caseNumber}`)
    .addFields(
      {
        name: translate(language, 'bot.embed.member'),
        value: memberValue,
        inline: true,
      },
      {
        name: translate(language, 'bot.embed.caseNumber'),
        value: `\`${params.caseNumber}\``,
        inline: true,
      },
      {
        name: translate(language, 'bot.embed.resultStatus'),
        value: `${actionLabel}${durationText} — **${statusLabel}**`,
        inline: true,
      }
    );

  if (ruleValue) {
    embed.addFields({
      name: translate(language, 'bot.embed.rule'),
      value: escapeMarkdown(ruleValue).slice(0, 256),
      inline: true,
    });
  }

  if (params.moderatorName) {
    embed.addFields({
      name: translate(language, 'bot.embed.moderator'),
      value: escapeMarkdown(params.moderatorName).slice(0, 128),
      inline: true,
    });
  }

  embed.addFields(
    {
      name: translate(language, 'bot.embed.timestamp'),
      value: `<t:${unixSeconds}:F>`,
      inline: true,
    },
    {
      name: translate(language, 'bot.embed.description'),
      value: escapeMarkdown(summaryClean),
    }
  );

  if (params.resultStatus === 'FAILED' && params.errorMessage) {
    embed.addFields({
      name: translate(language, 'cases.failureReason'),
      value: `\`${params.errorMessage.slice(0, 400)}\``,
    });
  }

  const safeCaseUrl = normalizeHttpUrl(params.caseUrl);
  if (safeCaseUrl) {
    embed.addFields({
      name: translate(language, 'bot.embed.caseLink'),
      value: `[${translate(language, 'bot.embed.openCase')}](${safeCaseUrl})`,
      inline: true,
    });
  }

  const safeGifUrl = params.resultGifEnabled ? normalizeHttpUrl(params.resultGifUrl) : null;
  if (safeGifUrl) {
    embed.setImage(safeGifUrl);
  }

  return embed.setTimestamp(now);
}

export function buildModerationLogEmbed(params: {
  caseNumber: string;
  discordUsername: string;
  discordUserId: string;
  channelId: string;
  ruleCode: string;
  ruleName: string;
  actionTaken: string;
  status: string;
  confidenceScore: number;
  explanation: string;
  originalMessage: string;
  language?: SystemLanguage;
  caseUrl?: string | null;
  resultGifEnabled?: boolean;
  resultGifUrl?: string | null;
}): EmbedBuilder {
  const language: SystemLanguage = params.language === 'en' ? 'en' : 'ar';
  const isPending = params.status === 'PENDING_REVIEW' || params.status === 'PENDING';
  const isReversed = params.status === 'REVERSED';
  const isFailed = params.status === 'FAILED';
  const color = isReversed ? 0x10b981 : isPending ? 0xf59e0b : isFailed ? 0xdc2626 : 0xef4444;

  const actionLabel = getActionLabel(params.actionTaken, language);
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${params.caseNumber} — ${params.ruleCode}: ${params.ruleName}`)
    .addFields(
      {
        name: translate(language, 'bot.embed.member'),
        value: `<@${params.discordUserId}> (\`${escapeMarkdown(params.discordUsername)}\`)`,
        inline: true,
      },
      { name: language === 'en' ? 'Channel' : 'القناة', value: `<#${params.channelId}>`, inline: true },
      {
        name: translate(language, 'cases.confidence'),
        value: `${(params.confidenceScore * 100).toFixed(1)}%`,
        inline: true,
      },
      { name: translate(language, 'cases.status'), value: params.status, inline: true },
      { name: translate(language, 'bot.embed.resultStatus'), value: actionLabel, inline: true },
      {
        name: translate(language, 'cases.message'),
        value: `\`\`\`${params.originalMessage.slice(0, 350).replace(/```/g, "'''")}\`\`\``,
      },
      { name: language === 'en' ? 'AI Assessment' : 'تقييم الذكاء الاصطناعي', value: params.explanation.slice(0, 800) }
    );

  const safeCaseUrl = normalizeHttpUrl(params.caseUrl);
  if (safeCaseUrl) {
    embed.addFields({
      name: translate(language, 'bot.embed.caseLink'),
      value: `[${translate(language, 'bot.embed.openCase')}](${safeCaseUrl})`,
      inline: true,
    });
  }

  const safeGifUrl = params.resultGifEnabled ? normalizeHttpUrl(params.resultGifUrl) : null;
  if (safeGifUrl && (params.status === 'EXECUTED' || params.status === 'AUTO_EXECUTED')) {
    embed.setImage(safeGifUrl);
  }

  return embed.setTimestamp();
}

export function buildDailyReportEmbed(report: DailyReport, language: SystemLanguage = 'ar'): EmbedBuilder {
  const s = report.summary;
  const topRulesText =
    s.mostViolatedRules.length > 0
      ? s.mostViolatedRules
          .map((r, i) => `${i + 1}. **${r.ruleCode}** (${r.ruleName}) — ${r.count}`)
          .join('\n')
      : language === 'en'
        ? 'No violations recorded.'
        : 'لا توجد مخالفات مسجلة.';

  const repeatOffendersText =
    s.repeatOffenders.length > 0
      ? s.repeatOffenders
          .map((u) =>
            language === 'en'
              ? `• <@${u.discordUserId}> (\`${u.discordUsername}\`) — **${u.violationCount}** cases`
              : `• <@${u.discordUserId}> (\`${u.discordUsername}\`) — **${u.violationCount}** قضايا`
          )
          .join('\n')
      : language === 'en'
        ? 'None.'
        : 'لا يوجد.';

  const eventsText =
    s.importantEvents.length > 0
      ? s.importantEvents
          .slice(0, 5)
          .map((e) => `• \`${e.caseNumber}\` **${e.discordUsername}** [${e.ruleCode}] → ${e.actionTaken}`)
          .join('\n')
      : language === 'en'
        ? 'No notable moderation events.'
        : 'لا توجد أحداث إشرافية بارزة.';

  return new EmbedBuilder()
    .setColor(0x18181b)
    .setTitle(
      language === 'en'
        ? `Daily Moderation Report — ${s.reportDate}`
        : `التقرير اليومي للإشراف — ${s.reportDate}`
    )
    .setDescription(
      language === 'en'
        ? `Timezone: \`${s.timezone}\` | League Server: \`${s.serverId}\``
        : `المنطقة الزمنية: \`${s.timezone}\` | السيرفر: \`${s.serverId}\``
    )
    .addFields(
      {
        name: translate(language, 'overview.messagesMonitored'),
        value: String(s.totalMessagesMonitored),
        inline: true,
      },
      {
        name: language === 'en' ? 'Violations Detected' : 'المخالفات المكتشفة',
        value: String(s.totalViolationsDetected),
        inline: true,
      },
      {
        name: language === 'en' ? 'Timeouts Issued' : 'حالات الكتم',
        value: String(s.totalTimeoutsIssued),
        inline: true,
      },
      {
        name: language === 'en' ? 'Warnings Issued' : 'التحذيرات',
        value: String(s.totalWarningsIssued),
        inline: true,
      },
      {
        name: translate(language, 'overview.pendingReviews'),
        value: String(s.pendingModerationCases),
        inline: true,
      },
      {
        name: language === 'en' ? 'Admin Approval Needed' : 'بانتظار موافقة الإدارة',
        value: String(s.actionsRequiringAdminReview),
        inline: true,
      },
      { name: translate(language, 'overview.topRules'), value: topRulesText.slice(0, 1000) },
      { name: language === 'en' ? 'Repeat Offenders' : 'التكرار في المخالفات', value: repeatOffendersText.slice(0, 1000) },
      { name: language === 'en' ? 'Important Events' : 'أبرز الأحداث', value: eventsText.slice(0, 1000) }
    )
    .setFooter({
      text:
        language === 'en'
          ? `AI Avg Confidence: ${(s.aiStats.averageConfidence * 100).toFixed(1)}% • Auto: ${s.aiStats.autoExecutedCount} • False Positives: ${s.aiStats.rejectedFalsePositiveCount}`
          : `متوسط ثقة الذكاء: ${(s.aiStats.averageConfidence * 100).toFixed(1)}% • تلقائي: ${s.aiStats.autoExecutedCount} • بلاغات مرفوضة: ${s.aiStats.rejectedFalsePositiveCount}`,
    })
    .setTimestamp();
}
