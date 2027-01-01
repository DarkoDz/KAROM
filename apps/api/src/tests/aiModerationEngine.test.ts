import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiConfiguration, BotConfiguration, PunishmentPolicy, Rule } from '@league-mod/shared';
import { AiModerationEngine } from '../ai/moderationEngine.js';
import type { AiCompletionClient } from '../ai/providers.js';

const mockBotConfig: BotConfiguration = {
  serverId: '111111111111111111',
  guildName: 'Test League',
  monitoringEnabled: true,
  monitorAllChannelsExceptExcluded: true,
  monitoredChannelIds: [],
  excludedChannelIds: [],
  modLogChannelId: '222222222222222222',
  dailyReportChannelId: '333333333333333333',
  immuneRoleIds: [],
  sendDmOnPunishment: true,
  logPendingReviewsToModChannel: true,
  spamProtectionEnabled: true,
  spamBurstThreshold: 5,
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
  botLatencyMs: 25,
  botUsername: 'SentinelBot',
  lastHeartbeatAt: null,
  lastActivityAt: null,
  systemLanguage: 'ar',
  resultGifEnabled: false,
  resultGifUrl: null,
  guildChannels: [],
  guildRoles: [],
  updatedAt: new Date().toISOString(),
};

const mockAiConfig: AiConfiguration = {
  serverId: '111111111111111111',
  provider: 'openai',
  model: 'gpt-4o-mini',
  customBaseUrl: null,
  autoActionMinConfidence: 0.85,
  reviewMinConfidence: 0.55,
  autoModMode: 'auto_enforce',
  contextWindowSize: 10,
  detectionLanguage: 'bilingual_ar_en',
  evaluationScope: 'all_messages',
  requireReviewForFirstOffense: false,
  requireReviewForHighSeverity: false,
  updatedAt: new Date().toISOString(),
};

const timeoutPolicy: PunishmentPolicy = {
  id: 'policy-timeout',
  serverId: '111111111111111111',
  name: 'Timeout Escalation',
  description: 'Escalates 15m -> 120m',
  baseActionType: 'TIMEOUT',
  durationMinutes: 15,
  deleteMessage: true,
  notifyUserDm: true,
  autoExecuteEligible: true,
  escalationEnabled: true,
  escalationWindowHours: 168,
  escalationSteps: [
    {
      offenseCount: 1,
      actionType: 'TIMEOUT',
      durationMinutes: 15,
      deleteMessage: true,
      notifyUserDm: true,
      requiresApproval: false,
    },
    {
      offenseCount: 2,
      actionType: 'TIMEOUT',
      durationMinutes: 120,
      deleteMessage: true,
      notifyUserDm: true,
      requiresApproval: false,
    },
  ],
  archivedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const banPolicy: PunishmentPolicy = {
  id: 'policy-ban',
  serverId: '111111111111111111',
  name: 'Severe Ban Policy',
  description: 'Always requires admin approval',
  baseActionType: 'PERMANENT_BAN',
  durationMinutes: null,
  deleteMessage: true,
  notifyUserDm: false,
  autoExecuteEligible: false,
  escalationEnabled: false,
  escalationWindowHours: 720,
  escalationSteps: [],
  archivedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const activeRules: Rule[] = [
  {
    id: 'rule-1',
    serverId: '111111111111111111',
    ruleCode: 'R-001',
    name: 'Harassment',
    nameAr: 'التحرش',
    description: 'Targeted abuse or insults in English or Arabic',
    descriptionAr: 'الإساءة أو الشتم المباشر',
    category: 'Harassment',
    examplesViolation: ['Direct insult'],
    examplesNonViolation: ['Gameplay banter'],
    enabled: true,
    severity: 'HIGH',
    punishmentPolicyId: timeoutPolicy.id,
    aiInstructions: 'Differentiate sports banter from genuine insults',
    requireHumanReview: false,
    referencePunishments: [],
    sortOrder: 1,
    isOfficialDefault: false,
    version: 1,
    archivedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    punishmentPolicy: timeoutPolicy,
  },
  {
    id: 'rule-2',
    serverId: '111111111111111111',
    ruleCode: 'R-002',
    name: 'Hate Speech',
    nameAr: 'خطاب الكراهية',
    description: 'Severe slurs and hate speech',
    descriptionAr: 'الألفاظ العنصرية أو الكراهية',
    category: 'Hate Speech',
    examplesViolation: ['Slurs'],
    examplesNonViolation: ['Discussing rules'],
    enabled: true,
    severity: 'CRITICAL',
    punishmentPolicyId: banPolicy.id,
    aiInstructions: '',
    requireHumanReview: true,
    referencePunishments: [],
    sortOrder: 2,
    isOfficialDefault: false,
    version: 1,
    archivedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    punishmentPolicy: banPolicy,
  },
];

function stubClient(jsonPayload: unknown): AiCompletionClient {
  return {
    async completeJson() {
      return JSON.stringify(jsonPayload);
    },
  };
}

test('AI Engine auto-executes timeout on high-confidence Arabic violation and applies escalation', async () => {
  const engine = new AiModerationEngine(
    stubClient({
      isViolation: true,
      violatedRuleCode: 'R-001',
      confidence: 0.94,
      detectedLanguage: 'ar',
      explanation: 'Direct Arabic personal insult with tatweel obfuscation.',
      contextAssessment: 'Hostile attack, not friendly banter.',
      isLikelyJokeOrBanter: false,
      evasionDetected: true,
    })
  );

  // Prior offense count = 1 => escalation tier 2 (120 min timeout)
  const result = await engine.evaluateMessage({
    serverId: '111111111111111111',
    discordUserId: '999',
    discordUsername: 'ToxicPlayer',
    channelId: 'ch-1',
    channelName: 'match-chat',
    messageId: 'msg-1',
    content: 'أنت كَـلْـبٌ وغبي',
    contextMessages: [],
    aiConfig: mockAiConfig,
    botConfig: mockBotConfig,
    activeRules,
    countRecentViolations: () => 1,
  });

  assert.equal(result.outcome, 'VIOLATION_DETECTED');
  assert.ok(result.decision);
  assert.equal(result.decision.rule.ruleCode, 'R-001');
  assert.equal(result.decision.escalationLevel, 2);
  assert.equal(result.decision.effectiveAction, 'TIMEOUT');
  assert.equal(result.decision.effectiveDurationMinutes, 120);
  assert.equal(result.decision.shouldAutoExecute, true);
  assert.equal(result.decision.caseStatus, 'AUTO_EXECUTED');
});

test('AI Engine handles false positives / friendly league banter cleanly', async () => {
  const engine = new AiModerationEngine(
    stubClient({
      isViolation: false,
      violatedRuleCode: null,
      confidence: 0.92,
      detectedLanguage: 'en',
      explanation: 'Friendly post-match Roblox league banter between teammates.',
      contextAssessment: 'Both players laughing after a scrim.',
      isLikelyJokeOrBanter: true,
      evasionDetected: false,
    })
  );

  const result = await engine.evaluateMessage({
    serverId: '111111111111111111',
    discordUserId: '888',
    discordUsername: 'Striker09',
    channelId: 'ch-1',
    channelName: 'match-chat',
    messageId: 'msg-2',
    content: 'bro I cooked you on that goal haha gg',
    contextMessages: [],
    aiConfig: mockAiConfig,
    botConfig: mockBotConfig,
    activeRules,
    countRecentViolations: () => 0,
  });

  assert.equal(result.outcome, 'NO_VIOLATION');
});

test('AI Engine sends uncertain cases to human review instead of auto-punishing', async () => {
  const engine = new AiModerationEngine(
    stubClient({
      isViolation: true,
      violatedRuleCode: 'R-001',
      confidence: 0.68, // Below 0.85 autoActionMinConfidence, above 0.55 reviewMinConfidence
      detectedLanguage: 'en',
      explanation: 'Borderline aggressive remark; context unclear whether playful or hostile.',
    })
  );

  const result = await engine.evaluateMessage({
    serverId: '111111111111111111',
    discordUserId: '777',
    discordUsername: 'Midfielder',
    channelId: 'ch-1',
    channelName: 'match-chat',
    messageId: 'msg-3',
    content: 'stop throwing the game idiot',
    contextMessages: [],
    aiConfig: mockAiConfig,
    botConfig: mockBotConfig,
    activeRules,
    countRecentViolations: () => 0,
  });

  assert.equal(result.outcome, 'VIOLATION_DETECTED');
  assert.equal(result.decision?.shouldAutoExecute, false);
  assert.equal(result.decision?.requiresAdminApproval, true);
  assert.equal(result.decision?.caseStatus, 'PENDING_REVIEW');
});

test('AI Engine NEVER auto-executes severe actions (PERMANENT_BAN) even at 0.99 confidence', async () => {
  const engine = new AiModerationEngine(
    stubClient({
      isViolation: true,
      violatedRuleCode: 'R-002',
      confidence: 0.99,
      detectedLanguage: 'en',
      explanation: 'Severe racial slur detected.',
    })
  );

  const result = await engine.evaluateMessage({
    serverId: '111111111111111111',
    discordUserId: '666',
    discordUsername: 'BadActor',
    channelId: 'ch-1',
    channelName: 'match-chat',
    messageId: 'msg-4',
    content: 'severe slur text',
    contextMessages: [],
    aiConfig: mockAiConfig,
    botConfig: mockBotConfig,
    activeRules,
    countRecentViolations: () => 0,
  });

  assert.equal(result.outcome, 'VIOLATION_DETECTED');
  assert.equal(result.decision?.effectiveAction, 'PERMANENT_BAN');
  assert.equal(result.decision?.shouldAutoExecute, false);
  assert.equal(result.decision?.requiresAdminApproval, true);
  assert.equal(result.decision?.caseStatus, 'PENDING_REVIEW');
});

test('AI Engine rejects hallucinated rule IDs not present in configured server rules', async () => {
  const engine = new AiModerationEngine(
    stubClient({
      isViolation: true,
      violatedRuleCode: 'R-999-INVENTED',
      confidence: 0.95,
      detectedLanguage: 'en',
      explanation: 'Invented rule check',
    })
  );

  const result = await engine.evaluateMessage({
    serverId: '111111111111111111',
    discordUserId: '555',
    discordUsername: 'Player555',
    channelId: 'ch-1',
    channelName: 'match-chat',
    messageId: 'msg-5',
    content: 'some message',
    contextMessages: [],
    aiConfig: mockAiConfig,
    botConfig: mockBotConfig,
    activeRules,
    countRecentViolations: () => 0,
  });

  assert.equal(result.outcome, 'NO_VIOLATION');
  assert.ok(result.reason?.includes('rejected by strict policy guard'));
});


test('local exact configured violation example is queued for human review without AI call', async () => {
  const engine = new AiModerationEngine({
    async completeJson() {
      throw new Error('AI provider must not be called for exact local rule example matches');
    },
  });
  const result = await engine.evaluateMessage({
    serverId: '111111111111111111',
    discordUserId: '999',
    discordUsername: 'TestPlayer',
    channelId: 'ch-1',
    channelName: 'match-chat',
    messageId: 'msg-local-1',
    content: 'Direct insult',
    contextMessages: [],
    aiConfig: mockAiConfig,
    botConfig: mockBotConfig,
    activeRules,
    countRecentViolations: () => 0,
  });

  assert.equal(result.outcome, 'VIOLATION_DETECTED');
  assert.ok(result.decision);
  assert.equal(result.decision.rule.ruleCode, 'R-001');
  assert.equal(result.decision.requiresAdminApproval, true);
  assert.equal(result.decision.shouldAutoExecute, false);
  assert.equal(result.decision.caseStatus, 'PENDING_REVIEW');
  assert.equal(result.decision.actionTakenLabel, 'LOCAL_EXAMPLE_MATCH_PENDING_REVIEW');
});
