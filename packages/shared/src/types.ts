export type AdminRole = 'OWNER' | 'ADMIN' | 'MODERATOR' | 'VIEWER';

export type RuleSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type PunishmentActionType =
  | 'WARNING'
  | 'DELETE_MESSAGE'
  | 'TIMEOUT'
  | 'KICK'
  | 'TEMP_BAN'
  | 'PERMANENT_BAN';

export type CaseStatus =
  | 'PENDING'
  | 'PENDING_REVIEW'
  | 'AUTO_EXECUTED'
  | 'APPROVED'
  | 'EXECUTED'
  | 'REJECTED'
  | 'REVERSED'
  | 'FAILED';

export type BotConnectionState = 'online' | 'offline' | 'reconnecting' | 'unknown';
export type SystemLanguage = 'ar' | 'en';

export interface ReferencePunishmentTier {
  conditionAr: string;
  conditionEn: string;
  punishmentAr: string;
  punishmentEn: string;
  recommendedAction: PunishmentActionType;
  recommendedDurationMinutes: number | null;
  advisoryOnly: boolean;
}

export type AutoModMode =
  | 'off'
  | 'monitor_only'
  | 'review_required'
  | 'auto_enforce';

export type AiProvider = 'openai' | 'gemini' | 'anthropic' | 'groq' | 'custom';

export type DetectionLanguage = 'auto' | 'bilingual_ar_en' | 'en' | 'ar';

export type EvaluationScope = 'all_messages' | 'smart_prefilter';

export type BotCommandType =
  | 'SYNC_CONFIG'
  | 'EXECUTE_ACTION'
  | 'REVERSE_ACTION'
  | 'PUBLISH_DAILY_REPORT'
  | 'PUBLISH_PERIOD_REPORT'
  | 'TICKET_CHANNEL_MESSAGE'
  | 'FETCH_GUILD_METADATA'
  | 'LOCKDOWN_TOGGLE';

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
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Rule {
  id: string;
  serverId: string;
  ruleCode: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  category: string;
  examplesViolation: string[];
  examplesNonViolation: string[];
  referencePunishments: ReferencePunishmentTier[];
  sortOrder: number;
  isOfficialDefault: boolean;
  enabled: boolean;
  severity: RuleSeverity;
  punishmentPolicyId: string;
  aiInstructions: string;
  requireHumanReview: boolean;
  version: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  punishmentPolicy?: PunishmentPolicy;
}

export interface ContextMessage {
  messageId: string;
  authorId: string;
  authorUsername: string;
  content: string;
  timestamp: string;
  isReplyToMessageId?: string | null;
}

export interface SpamSignals {
  burstCount: number;
  burstWindowSeconds: number;
  duplicateCount: number;
  mentionCount: number;
  containsEveryoneOrHere: boolean;
  inviteLinkCount: number;
  urlCount: number;
  isSuspiciousSpam: boolean;
  reasons: string[];
}

export interface EvasionAnalysis {
  originalText: string;
  normalizedText: string;
  compactText: string;
  detectedScript: 'ar' | 'en' | 'mixed' | 'other';
  evasionIndicators: string[];
  obfuscationScore: number;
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
  contextSnapshot: ContextMessage[];
  evasionSignals: EvasionAnalysis | null;
  spamSignals: SpamSignals | null;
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
  latestActionStatus?: 'PENDING' | 'EXECUTED' | 'FAILED' | 'REVERSED' | null;
  latestActionError?: string | null;
  latestActionUpdatedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationAction {
  id: string;
  caseId: string;
  serverId: string;
  discordUserId: string;
  actionType: PunishmentActionType | 'REVERSAL';
  durationMinutes: number | null;
  reason: string;
  status: 'PENDING' | 'EXECUTED' | 'FAILED' | 'REVERSED';
  discordReferenceId: string | null;
  executedByType: 'AI_BOT' | 'ADMIN';
  executedByAdminId: string | null;
  executedByUsername?: string | null;
  reversedAt: string | null;
  reversedByAdminId: string | null;
  reversalReason: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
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
  weeklyReportEnabled?: boolean;
  monthlyReportEnabled?: boolean;
  dailyReportTime: string; // HH:MM
  dailyReportTimezone: string;
  messageRetentionDays: number;
  botOnline: boolean;
  connectionState: BotConnectionState;
  disconnectReason: string | null;
  botLatencyMs: number | null;
  botUsername: string | null;
  lastHeartbeatAt: string | null;
  lastActivityAt: string | null;
  systemLanguage: SystemLanguage;
  resultGifEnabled: boolean;
  resultGifUrl: string | null;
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
  detectionLanguage: DetectionLanguage;
  evaluationScope: EvaluationScope;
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
  mostViolatedRules: Array<{
    ruleCode: string;
    ruleName: string;
    count: number;
  }>;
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

export type UiAccentColor = 'blue' | 'purple' | 'red' | 'emerald' | 'amber' | 'cyan' | 'custom';

export interface AdminUiPreferences {
  accentColor: UiAccentColor;
  themePreset: 'futuristic-dark' | 'obsidian' | 'midnight' | 'blue' | 'purple' | 'red' | 'emerald' | 'cyan' | 'custom';
  primaryColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  cardColor?: string;
  borderColor?: string;
  textColor?: string;
  iconColor?: string;
  gradientColor?: string;
  glowIntensity?: number;
  cardRadius?: number;
  borderRadius?: number;
  borderThickness?: number;
  cardAppearance?: 'glass' | 'solid' | 'elevated';
  shadowIntensity?: number;
  transparency?: number;
}

export interface Administrator {
  id: string;
  discordUserId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: AdminRole;
  isActive: boolean;
  uiPreferences?: AdminUiPreferences;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  serverId: string | null;
  adminId: string | null;
  actorUsername: string;
  actorType: 'ADMIN' | 'BOT' | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

// --- Phase 2 Domain Types ---

export type FeedbackType =
  | 'APPROVED'
  | 'REJECTED'
  | 'OVERRIDDEN'
  | 'FALSE_POSITIVE'
  | 'CONFIRMED_VIOLATION';

export interface AiFeedback {
  id: string;
  serverId: string;
  caseId: string;
  caseNumber?: string;
  ruleId: string | null;
  ruleCodeSnapshot: string;
  adminId: string | null;
  adminUsername?: string | null;
  feedbackType: FeedbackType;
  originalAction: string;
  finalAction: string;
  originalConfidence: number;
  aiProvider: string;
  aiModel: string;
  promptVersion: string;
  notes: string;
  useAsGuidance: boolean;
  messageExcerpt: string;
  createdAt: string;
}

export interface AiFeedbackStats {
  totalFeedback: number;
  approvedCount: number;
  rejectedCount: number;
  overriddenCount: number;
  falsePositiveCount: number;
  confirmedViolationCount: number;
  guidanceEnabledCount: number;
  accuracyEstimate: number;
  byPromptVersion: Array<{ promptVersion: string; total: number; falsePositives: number }>;
  byRule: Array<{ ruleCode: string; total: number; falsePositives: number; overrides: number }>;
}

export interface AiChatToolCallRecord {
  toolName: string;
  args: Record<string, unknown>;
  status: 'OK' | 'DENIED' | 'ERROR';
  summary: string;
}

export interface AiChatSession {
  id: string;
  serverId: string;
  adminId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiChatMessage {
  id: string;
  sessionId: string;
  serverId: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: AiChatToolCallRecord[];
  createdAt: string;
}

export interface WelcomeConfiguration {
  serverId: string;
  enabled: boolean;
  channelId: string | null;
  messageEn: string;
  messageAr: string;
  embedTitle: string;
  embedDescription: string;
  embedColor: string;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  sendDm: boolean;
  autoRoleId: string | null;
  updatedAt: string;
}

export interface FaqEntry {
  id: string;
  serverId: string;
  question: string;
  answerEn: string;
  answerAr: string;
  keywords: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RaidConfiguration {
  serverId: string;
  enabled: boolean;
  joinThreshold: number;
  joinWindowSeconds: number;
  activityBurstThreshold: number;
  alertChannelId: string | null;
  autoAlertEnabled: boolean;
  lockdownActive: boolean;
  lockdownReason: string | null;
  lockdownStartedAt: string | null;
  updatedAt: string;
}

export interface RaidEvent {
  id: string;
  serverId: string;
  eventType: 'JOIN_BURST' | 'ACTIVITY_BURST' | 'LOCKDOWN_ENABLED' | 'LOCKDOWN_DISABLED';
  severity: RuleSeverity;
  memberCount: number;
  windowSeconds: number;
  details: Record<string, unknown>;
  resolvedAt: string | null;
  createdAt: string;
}

export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'CLOSED';
export type TicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  serverId: string;
  discordUserId: string;
  discordUsername: string;
  channelId: string | null;
  subject: string;
  category: string;
  status: TicketStatus;
  priority: TicketPriority;
  summary: string;
  suggestedReply: string;
  claimedByAdminId: string | null;
  claimedByUsername?: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  authorType: 'USER' | 'ADMIN' | 'AI';
  authorId: string;
  authorUsername: string;
  content: string;
  createdAt: string;
}

export type PeriodReportType = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface PeriodReportSummary {
  reportType: PeriodReportType;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  timezone: string;
  serverId: string;
  totalCases: number;
  approvedCases: number;
  pendingCases: number;
  rejectedCases: number;
  punishmentsByType: Array<{ actionType: string; count: number }>;
  topViolatedRules: Array<{ ruleCode: string; ruleName: string; count: number }>;
  adminActivity: Array<{ adminUsername: string; reviewsCount: number }>;
  previousPeriod: {
    hasData: boolean;
    totalCases: number;
    approvedCases: number;
    deltaCases: number;
  };
  generatedAt: string;
}

export interface TicketPanelConfig {
  serverId: string;
  channelId: string | null;
  messageId: string | null;
  customMessage: string | null;
  updatedAt: string;
}

export interface MemberUsernameHistoryEntry {
  id: string;
  username: string;
  displayName: string | null;
  observedAt: string;
}

export interface MemberAdminNote {
  id: string;
  serverId: string;
  discordUserId: string;
  adminId: string;
  adminUsername: string;
  note: string;
  createdAt: string;
}

export interface MemberIntelligenceProfile {
  serverId: string;
  discordUserId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  totalMessages: number;
  totalViolations: number;
  confirmedViolations: number;
  pendingCases: number;
  falsePositiveCount: number;
  warningCount: number;
  totalTimeouts: number;
  activeTimeoutUntil: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  usernameHistory: MemberUsernameHistoryEntry[];
  recentCases: ModerationCase[];
  adminNotes: MemberAdminNote[];
  factualSummary: string;
}

export interface ServerSummary {
  id: string;
  name: string | null;
  iconUrl: string | null;
  isActive: boolean;
  userRole: AdminRole;
}

