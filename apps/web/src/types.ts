export type RuleSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type PunishmentActionType =
  | 'WARNING'
  | 'DELETE_MESSAGE'
  | 'TIMEOUT'
  | 'KICK'
  | 'TEMP_BAN'
  | 'PERMANENT_BAN';

export type CaseStatus =
  | 'PENDING_REVIEW'
  | 'AUTO_EXECUTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVERSED'
  | 'FAILED';

export type BotConnectionState = 'online' | 'offline' | 'reconnecting' | 'unknown';
export type SystemLanguage = 'ar' | 'en';

export type AutoModMode = 'off' | 'monitor_only' | 'review_required' | 'auto_enforce';
export type AiProvider = 'openai' | 'gemini' | 'anthropic' | 'groq' | 'custom';

export interface EscalationStep {
  offenseCount: number;
  actionType: PunishmentActionType;
  durationMinutes: number | null;
  deleteMessage: boolean;
  notifyUserDm: boolean;
  requiresApproval: boolean;
}

export interface PunishmentPolicy {
  id: string;
  serverId: string;
  name: string;
  description: string;
  baseActionType: PunishmentActionType;
  durationMinutes: number | null;
  deleteMessage: boolean;
  notifyUserDm: boolean;
  autoExecuteEligible: boolean;
  escalationEnabled: boolean;
  escalationWindowHours: number;
  escalationSteps: EscalationStep[];
  createdAt: string;
  updatedAt: string;
}

export interface Rule {
  id: string;
  serverId: string;
  ruleCode: string;
  name: string;
  nameAr?: string;
  description: string;
  descriptionAr?: string;
  category: string;
  examplesViolation: string[];
  examplesNonViolation: string[];
  referencePunishments?: Array<{ offense: string; action: string; duration?: string }>;
  sortOrder?: number;
  isOfficialDefault?: boolean;
  enabled: boolean;
  severity: RuleSeverity;
  punishmentPolicyId: string;
  aiInstructions: string;
  requireHumanReview: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  punishmentPolicy?: PunishmentPolicy;
}

export interface ModerationCase {
  id: string;
  caseNumber: string;
  serverId: string;
  discordUserId: string;
  discordUsername: string;
  discordDisplayName: string | null;
  channelId: string;
  channelName: string;
  messageId: string;
  originalMessage: string;
  contextSnapshot: Array<{
    messageId: string;
    authorId: string;
    authorUsername: string;
    content: string;
    timestamp: string;
  }>;
  evasionSignals: {
    normalizedText: string;
    compactText: string;
    detectedScript: string;
    evasionIndicators: string[];
    obfuscationScore: number;
  } | null;
  spamSignals: {
    burstCount: number;
    burstWindowSeconds: number;
    duplicateCount: number;
    mentionCount: number;
    containsEveryoneOrHere: boolean;
    inviteLinkCount: number;
    urlCount: number;
    isSuspiciousSpam: boolean;
    reasons: string[];
  } | null;
  ruleId: string | null;
  ruleCodeSnapshot: string;
  ruleNameSnapshot: string;
  ruleSnapshot: Record<string, unknown>;
  punishmentPolicyId: string | null;
  configuredPunishmentSnapshot: Record<string, unknown>;
  escalationLevel: number;
  recommendedAction: PunishmentActionType;
  recommendedDurationMinutes: number | null;
  actionTaken: string;
  status: CaseStatus;
  confidenceScore: number;
  aiExplanation: string;
  aiProvider: string;
  aiModel: string;
  detectedLanguage: string;
  requiresAdminApproval: boolean;
  reviewedByAdminId: string | null;
  reviewedByUsername?: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationAction {
  id: string;
  caseId: string;
  actionType: string;
  durationMinutes: number | null;
  reason: string;
  status: string;
  discordReferenceId: string | null;
  executedByType: string;
  executedByUsername?: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface CaseNote {
  id: string;
  caseId: string;
  adminId: string;
  adminUsername: string;
  note: string;
  createdAt: string;
}

export interface DiscordChannelInfo {
  id: string;
  name: string;
  type: number;
  parentName?: string | null;
}

export interface DiscordRoleInfo {
  id: string;
  name: string;
  color: number;
  position: number;
}

export interface BotConfiguration {
  serverId: string;
  guildName: string | null;
  monitoringEnabled: boolean;
  monitorAllChannelsExceptExcluded: boolean;
  monitoredChannelIds: string[];
  excludedChannelIds: string[];
  modLogChannelId: string | null;
  dailyReportChannelId: string | null;
  immuneRoleIds: string[];
  sendDmOnPunishment: boolean;
  logPendingReviewsToModChannel: boolean;
  spamProtectionEnabled: boolean;
  spamBurstThreshold: number;
  spamWindowSeconds: number;
  spamDuplicateThreshold: number;
  autoModMode: AutoModMode;
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  dailyReportTimezone: string;
  messageRetentionDays: number;
  botOnline: boolean;
  connectionState?: BotConnectionState;
  disconnectReason?: string | null;
  lastActivityAt?: string | null;
  systemLanguage?: SystemLanguage;
  resultGifEnabled?: boolean;
  resultGifUrl?: string | null;
  botLatencyMs: number | null;
  botUsername: string | null;
  lastHeartbeatAt: string | null;
  guildChannels: DiscordChannelInfo[];
  guildRoles: DiscordRoleInfo[];
  updatedAt: string;
}

export interface AiConfiguration {
  serverId: string;
  provider: AiProvider;
  model: string;
  customBaseUrl: string | null;
  autoActionMinConfidence: number;
  reviewMinConfidence: number;
  autoModMode: AutoModMode;
  contextWindowSize: number;
  detectionLanguage: 'auto' | 'bilingual_ar_en' | 'en' | 'ar';
  evaluationScope: 'all_messages' | 'smart_prefilter';
  requireReviewForFirstOffense: boolean;
  requireReviewForHighSeverity: boolean;
  providerApiKeyConfigured?: boolean;
  providerStatusMap?: Record<AiProvider, boolean>;
  updatedAt: string;
}

export interface DailyReportSummary {
  reportDate: string;
  timezone: string;
  serverId: string;
  totalMessagesMonitored: number;
  totalViolationsDetected: number;
  totalTimeoutsIssued: number;
  totalWarningsIssued: number;
  totalBansPendingOrIssued: number;
  pendingModerationCases: number;
  actionsRequiringAdminReview: number;
  mostViolatedRules: Array<{ ruleCode: string; ruleName: string; count: number }>;
  repeatOffenders: Array<{
    discordUserId: string;
    discordUsername: string;
    violationCount: number;
  }>;
  importantEvents: Array<{
    caseNumber: string;
    discordUsername: string;
    ruleCode: string;
    actionTaken: string;
    status: CaseStatus;
    createdAt: string;
  }>;
  aiStats: {
    averageConfidence: number;
    autoExecutedCount: number;
    humanApprovedCount: number;
    rejectedFalsePositiveCount: number;
    reversedCount: number;
  };
}

export interface DailyReport {
  id: string;
  serverId: string;
  reportDate: string;
  timezone: string;
  summary: DailyReportSummary;
  discordChannelId: string | null;
  discordMessageId: string | null;
  deliveryStatus: 'PENDING' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  deliveryError: string | null;
  generatedAt: string;
  publishedAt: string | null;
}

export interface AuditLog {
  id: string;
  serverId: string | null;
  actorUsername: string;
  actorType: string;
  action: string;
  entityType: string;
  entityId: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}
