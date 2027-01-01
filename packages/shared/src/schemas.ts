import { z } from 'zod';

export const adminRoleSchema = z.enum(['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER']);

export const ruleSeveritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const punishmentActionTypeSchema = z.enum([
  'WARNING',
  'DELETE_MESSAGE',
  'TIMEOUT',
  'KICK',
  'TEMP_BAN',
  'PERMANENT_BAN',
]);

export const SEVERE_ACTIONS = new Set(['KICK', 'TEMP_BAN', 'PERMANENT_BAN']);

export const caseStatusSchema = z.enum([
  'PENDING',
  'PENDING_REVIEW',
  'AUTO_EXECUTED',
  'APPROVED',
  'EXECUTED',
  'REJECTED',
  'REVERSED',
  'FAILED',
]);

export const systemLanguageSchema = z.enum(['ar', 'en']);

export const referencePunishmentTierSchema = z.object({
  conditionAr: z.string().trim().min(1).max(300),
  conditionEn: z.string().trim().max(300).default(''),
  punishmentAr: z.string().trim().min(1).max(300),
  punishmentEn: z.string().trim().max(300).default(''),
  recommendedAction: punishmentActionTypeSchema.default('TIMEOUT'),
  recommendedDurationMinutes: z.number().int().min(1).max(525600).nullable().default(null),
  advisoryOnly: z.boolean().default(true),
});

export const autoModModeSchema = z.enum([
  'off',
  'monitor_only',
  'review_required',
  'auto_enforce',
]);

export const aiProviderSchema = z.enum(['openai', 'gemini', 'anthropic', 'groq', 'custom']);
export const detectionLanguageSchema = z.enum(['auto', 'bilingual_ar_en', 'en', 'ar']);
export const evaluationScopeSchema = z.enum(['all_messages', 'smart_prefilter']);

export const escalationStepSchema = z.object({
  offenseCount: z.number().int().min(1).max(50),
  actionType: punishmentActionTypeSchema,
  durationMinutes: z.number().int().min(1).max(40320).nullable(), // Max 28 days for Discord timeout; bans can also use null/higher if needed
  deleteMessage: z.boolean().default(false),
  notifyUserDm: z.boolean().default(true),
  requiresApproval: z.boolean().default(false),
});

export const createPunishmentPolicySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).default(''),
  baseActionType: punishmentActionTypeSchema,
  durationMinutes: z.number().int().min(1).max(525600).nullable().default(null),
  deleteMessage: z.boolean().default(false),
  notifyUserDm: z.boolean().default(true),
  autoExecuteEligible: z.boolean().default(false),
  escalationEnabled: z.boolean().default(false),
  escalationWindowHours: z.number().int().min(1).max(8760).default(168),
  escalationSteps: z.array(escalationStepSchema).max(10).default([]),
});

export const updatePunishmentPolicySchema = createPunishmentPolicySchema.partial();

export const createRuleSchema = z.object({
  ruleCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Rule ID must contain only letters, numbers, dashes, or underscores'),
  name: z.string().trim().min(2).max(160),
  nameAr: z.string().trim().max(160).default(''),
  description: z.string().trim().min(5).max(3000),
  descriptionAr: z.string().trim().max(3000).default(''),
  category: z.string().trim().min(2).max(80),
  examplesViolation: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
  examplesNonViolation: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
  referencePunishments: z.array(referencePunishmentTierSchema).max(12).default([]),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  enabled: z.boolean().default(true),
  severity: ruleSeveritySchema.default('MEDIUM'),
  punishmentPolicyId: z.string().trim().min(1),
  aiInstructions: z.string().trim().max(2000).default(''),
  requireHumanReview: z.boolean().default(true),
});

export const updateRuleSchema = createRuleSchema.partial();

export const reviewCaseSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  overrideActionType: punishmentActionTypeSchema.optional(),
  overrideDurationMinutes: z.number().int().min(1).max(525600).nullable().optional(),
  reviewNote: z.string().trim().max(1000).default(''),
});

export const reverseCaseSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const createCaseNoteSchema = z.object({
  note: z.string().trim().min(1).max(2000),
});

const discordSnowflakeRegex = /^\d{15,22}$/;

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const updateBotConfigSchema = z.object({
  serverId: z.string().trim().regex(discordSnowflakeRegex).optional(),
  guildName: z.string().trim().max(120).nullable().optional(),
  monitoringEnabled: z.boolean().optional(),
  monitorAllChannelsExceptExcluded: z.boolean().optional(),
  monitoredChannelIds: z.array(z.string().trim().regex(discordSnowflakeRegex)).max(200).optional(),
  excludedChannelIds: z.array(z.string().trim().regex(discordSnowflakeRegex)).max(200).optional(),
  modLogChannelId: z.string().trim().regex(discordSnowflakeRegex).nullable().optional(),
  dailyReportChannelId: z.string().trim().regex(discordSnowflakeRegex).nullable().optional(),
  immuneRoleIds: z.array(z.string().trim().regex(discordSnowflakeRegex)).max(100).optional(),
  sendDmOnPunishment: z.boolean().optional(),
  logPendingReviewsToModChannel: z.boolean().optional(),
  spamProtectionEnabled: z.boolean().optional(),
  spamBurstThreshold: z.number().int().min(2).max(50).optional(),
  spamWindowSeconds: z.number().int().min(2).max(120).optional(),
  spamDuplicateThreshold: z.number().int().min(2).max(20).optional(),
  autoModMode: autoModModeSchema.optional(),
  dailyReportEnabled: z.boolean().optional(),
  dailyReportTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Report time must be HH:MM (24-hour format)')
    .optional(),
  dailyReportTimezone: z
    .string()
    .trim()
    .refine(isValidTimezone, 'Invalid IANA timezone')
    .optional(),
  messageRetentionDays: z.number().int().min(1).max(3650).optional(),
  systemLanguage: systemLanguageSchema.optional(),
  resultGifEnabled: z.boolean().optional(),
  resultGifUrl: z
    .string()
    .trim()
    .url('GIF URL must be a valid http/https URL')
    .refine((u) => /^https?:\/\//i.test(u), 'GIF URL must start with http:// or https://')
    .nullable()
    .optional(),
});

export const updateLanguageSchema = z.object({
  systemLanguage: systemLanguageSchema,
});

export const updateResultGifSchema = z.object({
  resultGifEnabled: z.boolean(),
  resultGifUrl: z
    .string()
    .trim()
    .url('GIF URL must be a valid http/https URL')
    .refine((u) => /^https?:\/\//i.test(u), 'GIF URL must start with http:// or https://')
    .nullable(),
});

export const reorderRulesSchema = z.object({
  ruleIds: z.array(z.string().trim().min(1)).min(1).max(200),
});

export const updateAiConfigSchema = z
  .object({
    provider: aiProviderSchema.optional(),
    model: z.string().trim().min(2).max(120).optional(),
    customBaseUrl: z.string().trim().url().nullable().optional(),
    autoActionMinConfidence: z.number().min(0.5).max(1).optional(),
    reviewMinConfidence: z.number().min(0.1).max(0.99).optional(),
    autoModMode: autoModModeSchema.optional(),
    contextWindowSize: z.number().int().min(1).max(30).optional(),
    detectionLanguage: detectionLanguageSchema.optional(),
    evaluationScope: evaluationScopeSchema.optional(),
    requireReviewForFirstOffense: z.boolean().optional(),
    requireReviewForHighSeverity: z.boolean().optional(),
  })
  .refine(
    (val) =>
      val.autoActionMinConfidence === undefined ||
      val.reviewMinConfidence === undefined ||
      val.autoActionMinConfidence >= val.reviewMinConfidence,
    { message: 'autoActionMinConfidence must be >= reviewMinConfidence' }
  );

export const botIncomingMessageSchema = z.object({
  serverId: z.string().trim().min(1).max(32),
  channelId: z.string().trim().min(1).max(32),
  channelName: z.string().trim().min(1).max(120),
  messageId: z.string().trim().min(1).max(32),
  discordUserId: z.string().trim().min(1).max(32),
  discordUsername: z.string().trim().min(1).max(120),
  discordDisplayName: z.string().trim().max(120).nullable().optional(),
  avatarUrl: z.string().trim().max(500).nullable().optional(),
  content: z.string().max(4000),
  createdAt: z.string().trim().optional(),
  contextMessages: z
    .array(
      z.object({
        messageId: z.string(),
        authorId: z.string(),
        authorUsername: z.string(),
        content: z.string().max(2000),
        timestamp: z.string(),
        isReplyToMessageId: z.string().nullable().optional(),
      })
    )
    .max(30)
    .default([]),
  spamSignals: z
    .object({
      burstCount: z.number().int().min(0),
      burstWindowSeconds: z.number().int().min(1),
      duplicateCount: z.number().int().min(0),
      mentionCount: z.number().int().min(0),
      containsEveryoneOrHere: z.boolean(),
      inviteLinkCount: z.number().int().min(0),
      urlCount: z.number().int().min(0),
      isSuspiciousSpam: z.boolean(),
      reasons: z.array(z.string()),
    })
    .optional(),
  attachments: z
    .array(
      z.object({
        filename: z.string().max(260),
        contentType: z.string().max(120).nullable().optional(),
      })
    )
    .max(15)
    .optional(),
});

export const aiSandboxTestSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  authorUsername: z.string().trim().min(1).max(80).default('SandboxPlayer'),
  channelName: z.string().trim().min(1).max(80).default('general-chat'),
  contextMessages: z
    .array(
      z.object({
        authorUsername: z.string().trim().min(1).max(80),
        content: z.string().trim().min(1).max(1000),
      })
    )
    .max(15)
    .default([]),
});

export const createAdminSchema = z.object({
  discordUserId: z.string().trim().regex(discordSnowflakeRegex, 'Invalid Discord User ID'),
  username: z.string().trim().min(1).max(100),
  displayName: z.string().trim().max(100).nullable().optional(),
  role: adminRoleSchema,
});

export const updateAdminSchema = z.object({
  role: adminRoleSchema.optional(),
  isActive: z.boolean().optional(),
});

// --- Phase 2 Schemas ---

export const feedbackTypeSchema = z.enum([
  'APPROVED',
  'REJECTED',
  'OVERRIDDEN',
  'FALSE_POSITIVE',
  'CONFIRMED_VIOLATION',
]);

export const updateFeedbackSchema = z.object({
  useAsGuidance: z.boolean().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const aiAdminChatRequestSchema = z.object({
  sessionId: z.string().trim().optional(),
  message: z.string().trim().min(1).max(2000),
});

export const welcomeConfigSchema = z.object({
  enabled: z.boolean().optional(),
  channelId: z.string().trim().regex(discordSnowflakeRegex).nullable().optional(),
  messageEn: z.string().trim().min(1).max(1500).optional(),
  messageAr: z.string().trim().min(1).max(1500).optional(),
  embedTitle: z.string().trim().max(256).optional(),
  embedDescription: z.string().trim().max(4096).optional(),
  embedColor: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  imageUrl: z.string().trim().url().max(500).nullable().optional(),
  thumbnailUrl: z.string().trim().url().max(500).nullable().optional(),
  sendDm: z.boolean().optional(),
  autoRoleId: z.string().trim().regex(discordSnowflakeRegex).nullable().optional(),
});

export const createFaqSchema = z.object({
  question: z.string().trim().min(3).max(300),
  answerEn: z.string().trim().min(2).max(2000),
  answerAr: z.string().trim().max(2000).default(''),
  keywords: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  enabled: z.boolean().default(true),
});

export const updateFaqSchema = createFaqSchema.partial();

export const askFaqSchema = z.object({
  question: z.string().trim().min(2).max(500),
  language: z.enum(['auto', 'ar', 'en']).default('auto'),
});

export const raidConfigSchema = z.object({
  enabled: z.boolean().optional(),
  joinThreshold: z.number().int().min(2).max(100).optional(),
  joinWindowSeconds: z.number().int().min(5).max(300).optional(),
  activityBurstThreshold: z.number().int().min(5).max(500).optional(),
  alertChannelId: z.string().trim().regex(discordSnowflakeRegex).nullable().optional(),
  autoAlertEnabled: z.boolean().optional(),
});

export const lockdownToggleSchema = z.object({
  active: z.boolean(),
  reason: z.string().trim().min(3).max(400),
});

export const ticketStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_USER', 'CLOSED']);
export const ticketPrioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

export const createTicketSchema = z.object({
  discordUserId: z.string().trim().min(1).max(32),
  discordUsername: z.string().trim().min(1).max(120),
  channelId: z.string().trim().max(32).nullable().optional(),
  subject: z.string().trim().min(3).max(200),
  category: z.string().trim().min(2).max(80).default('General'),
  initialMessage: z.string().trim().min(2).max(3000),
  priority: ticketPrioritySchema.default('NORMAL'),
});

export const updateTicketSchema = z.object({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  category: z.string().trim().min(2).max(80).optional(),
  claim: z.boolean().optional(),
});

export const createTicketMessageSchema = z.object({
  content: z.string().trim().min(1).max(3000),
});

export const createMemberNoteSchema = z.object({
  note: z.string().trim().min(1).max(2000),
});

export const createServerSchema = z.object({
  id: z.string().trim().regex(discordSnowflakeRegex, 'Server ID must be a valid Discord Snowflake'),
  name: z.string().trim().min(2).max(120),
});

export const grantServerMembershipSchema = z.object({
  adminId: z.string().trim().min(1),
  role: adminRoleSchema,
});

export const botMemberJoinSchema = z.object({
  serverId: z.string().trim().min(1).max(32),
  discordUserId: z.string().trim().min(1).max(32),
  discordUsername: z.string().trim().min(1).max(120),
  discordDisplayName: z.string().trim().max(120).nullable().optional(),
  avatarUrl: z.string().trim().max(500).nullable().optional(),
  accountCreatedAt: z.string().trim().optional(),
});

export const uiAccentColorSchema = z.enum(['blue', 'purple', 'red', 'emerald', 'amber', 'cyan', 'custom']);

const hexColorSchema = z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/);

export const adminUiPreferencesSchema = z.object({
  accentColor: uiAccentColorSchema.default('blue'),
  themePreset: z
    .enum(['futuristic-dark', 'obsidian', 'midnight', 'blue', 'purple', 'red', 'emerald', 'cyan', 'custom'])
    .default('blue'),
  primaryColor: hexColorSchema.optional(),
  secondaryColor: hexColorSchema.optional(),
  backgroundColor: hexColorSchema.optional(),
  cardColor: hexColorSchema.optional(),
  borderColor: hexColorSchema.optional(),
  textColor: hexColorSchema.optional(),
  iconColor: hexColorSchema.optional(),
  gradientColor: hexColorSchema.optional(),
  glowIntensity: z.number().min(0).max(100).optional(),
  cardRadius: z.number().min(0).max(24).optional(),
  borderRadius: z.number().min(0).max(24).optional(),
  borderThickness: z.number().min(1).max(4).optional(),
  cardAppearance: z.enum(['glass', 'solid', 'elevated']).optional(),
  shadowIntensity: z.number().min(0).max(100).optional(),
  transparency: z.number().min(50).max(100).optional(),
});

export const embedTemplateFieldSchema = z.object({
  name: z.string().trim().min(1).max(256),
  value: z.string().trim().min(1).max(1024),
  inline: z.boolean().default(false),
});

export const upsertEmbedTemplateSchema = z.object({
  enabled: z.boolean().default(true),
  colorHex: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).default('#f59e0b'),
  contentText: z.string().trim().max(2000).default(''),
  title: z.string().trim().max(256).default(''),
  description: z.string().trim().max(4096).default(''),
  footerText: z.string().trim().max(2048).default(''),
  botName: z.string().trim().max(80).default(''),
  botAvatarUrl: z.string().trim().url().max(500).nullable().optional(),
  imageUrl: z.string().trim().url().max(500).nullable().optional(),
  thumbnailUrl: z.string().trim().url().max(500).nullable().optional(),
  fields: z.array(embedTemplateFieldSchema).max(15).default([]),
});
