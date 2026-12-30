import { z } from 'zod';
import {
  computeTextSimilarity,
  sanitizeUntrustedContent,
  type AdminRole,
  type AiChatToolCallRecord,
  type AiConfiguration,
} from '@league-mod/shared';
import type { AiCompletionClient } from './providers.js';
import { ProviderNotConfiguredError } from './providers.js';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { CaseRepository } from '../db/repositories/caseRepo.js';
import type { CommunityRepository } from '../db/repositories/communityRepo.js';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import type { FeedbackRepository } from '../db/repositories/feedbackRepo.js';
import type { MemberRepository } from '../db/repositories/memberRepo.js';
import type { ReportRepository } from '../db/repositories/reportRepo.js';
import type { RuleRepository } from '../db/repositories/ruleRepo.js';
import { formatDateInTimezone } from '../utils/timeUtils.js';

export const AUTHORIZED_ADMIN_TOOLS = [
  'get_server_overview',
  'get_recent_cases',
  'get_pending_cases',
  'get_member_profile',
  'get_top_violated_rules',
  'get_repeat_offenders',
  'get_raid_and_health_status',
  'get_ai_feedback_stats',
  'get_rule_recommendations',
  'generate_daily_report_preview',
] as const;

export type AuthorizedToolName = (typeof AUTHORIZED_ADMIN_TOOLS)[number];

const toolPlanSchema = z.object({
  tools: z
    .array(
      z.object({
        name: z.string(),
        args: z.record(z.unknown()).optional().default({}),
      })
    )
    .max(4)
    .default([]),
});

export interface AdminBrainDeps {
  aiClient: AiCompletionClient;
  authRepo: AuthRepository;
  configRepo: ConfigRepository;
  ruleRepo: RuleRepository;
  caseRepo: CaseRepository;
  reportRepo: ReportRepository;
  feedbackRepo: FeedbackRepository;
  memberRepo: MemberRepository;
  communityRepo: CommunityRepository;
}

const TOOL_MIN_ROLES: Record<AuthorizedToolName, AdminRole[]> = {
  get_server_overview: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_recent_cases: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_pending_cases: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_member_profile: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_top_violated_rules: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_repeat_offenders: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_raid_and_health_status: ['OWNER', 'ADMIN', 'MODERATOR', 'VIEWER'],
  get_ai_feedback_stats: ['OWNER', 'ADMIN', 'MODERATOR'],
  get_rule_recommendations: ['OWNER', 'ADMIN'],
  generate_daily_report_preview: ['OWNER', 'ADMIN', 'MODERATOR'],
};

function selectDeterministicTools(prompt: string): Array<{ name: AuthorizedToolName; args: Record<string, unknown> }> {
  const lower = prompt.toLowerCase();
  const picks: Array<{ name: AuthorizedToolName; args: Record<string, unknown> }> = [];

  if (/pending|معلقة|قيد المراجعة|review/.test(lower)) {
    picks.push({ name: 'get_pending_cases', args: { limit: 10 } });
  }
  if (/repeat|offender|مكرر|تكرار/.test(lower)) {
    picks.push({ name: 'get_repeat_offenders', args: {} });
  }
  if (/raid|suspicious|lockdown|هجوم|مشبوه|حالة|health/.test(lower)) {
    picks.push({ name: 'get_raid_and_health_status', args: {} });
  }
  if (/rule|قانون|قوانين|recommend|تحسين|violated/.test(lower)) {
    picks.push({ name: 'get_top_violated_rules', args: {} });
    picks.push({ name: 'get_rule_recommendations', args: {} });
  }
  if (/feedback|accuracy|false positive|دقة|ملاحظات|أخطاء/.test(lower)) {
    picks.push({ name: 'get_ai_feedback_stats', args: {} });
  }
  if (/report|summary|24|today|اليوم|تقرير|ملخص/.test(lower)) {
    picks.push({ name: 'generate_daily_report_preview', args: {} });
  }
  const snowflake = prompt.match(/\b(\d{15,22})\b/);
  if (snowflake) {
    picks.push({ name: 'get_member_profile', args: { discordUserId: snowflake[1] } });
  }
  if (picks.length === 0) {
    picks.push({ name: 'get_server_overview', args: {} });
    picks.push({ name: 'get_recent_cases', args: { limit: 8 } });
  }
  return picks.slice(0, 4);
}

export class AiAdminBrainService {
  constructor(private readonly deps: AdminBrainDeps) {}

  /**
   * Executes a single strictly authorized read-only tool scoped strictly to `serverId`.
   * Checks caller role, logs every invocation in `audit_logs`, and rejects unknown tools.
   */
  public executeTool(params: {
    serverId: string;
    adminId: string;
    adminUsername: string;
    adminRole: AdminRole;
    toolName: string;
    args: Record<string, unknown>;
  }): { record: AiChatToolCallRecord; data: unknown } {
    if (!(AUTHORIZED_ADMIN_TOOLS as readonly string[]).includes(params.toolName)) {
      this.deps.authRepo.writeAuditLog({
        serverId: params.serverId,
        adminId: params.adminId,
        actorUsername: params.adminUsername,
        actorType: 'ADMIN',
        action: 'AI_TOOL_DENIED',
        entityType: 'ai_tool',
        entityId: params.toolName,
        afterData: { reason: 'unauthorized_tool_name' },
      });
      return {
        record: {
          toolName: params.toolName,
          args: params.args,
          status: 'DENIED',
          summary: `Blocked: "${params.toolName}" is not an authorized tool.`,
        },
        data: null,
      };
    }

    const name = params.toolName as AuthorizedToolName;
    const allowedRoles = TOOL_MIN_ROLES[name];
    if (!allowedRoles.includes(params.adminRole)) {
      this.deps.authRepo.writeAuditLog({
        serverId: params.serverId,
        adminId: params.adminId,
        actorUsername: params.adminUsername,
        actorType: 'ADMIN',
        action: 'AI_TOOL_DENIED',
        entityType: 'ai_tool',
        entityId: name,
        afterData: { role: params.adminRole, required: allowedRoles },
      });
      return {
        record: {
          toolName: name,
          args: params.args,
          status: 'DENIED',
          summary: `Insufficient role (${params.adminRole}) for tool ${name}.`,
        },
        data: null,
      };
    }

    let data: unknown = null;
    let summary = '';

    switch (name) {
      case 'get_server_overview': {
        const botCfg = this.deps.configRepo.getBotConfig(params.serverId);
        const metrics = this.deps.reportRepo.getOverviewMetrics(params.serverId);
        data = {
          serverId: params.serverId,
          guildName: botCfg?.guildName,
          botOnline: botCfg?.botOnline ?? false,
          autoModMode: botCfg?.autoModMode,
          ...metrics,
        };
        summary = `${metrics.totalMessagesMonitored} msgs, ${metrics.totalViolationsDetected} violations, ${metrics.pendingReviews} pending.`;
        break;
      }
      case 'get_recent_cases': {
        const limit = Math.min(Math.max(Number(params.args.limit ?? 10), 1), 25);
        const res = this.deps.caseRepo.listCases(params.serverId, { limit, offset: 0 });
        data = res.cases.map((c) => ({
          caseNumber: c.caseNumber,
          username: c.discordUsername,
          userId: c.discordUserId,
          channel: c.channelName,
          ruleCode: c.ruleCodeSnapshot,
          ruleName: c.ruleNameSnapshot,
          status: c.status,
          actionTaken: c.actionTaken,
          confidence: c.confidenceScore,
          explanation: c.aiExplanation,
          createdAt: c.createdAt,
        }));
        summary = `Fetched ${res.cases.length} recent case(s).`;
        break;
      }
      case 'get_pending_cases': {
        const limit = Math.min(Math.max(Number(params.args.limit ?? 15), 1), 25);
        const res = this.deps.caseRepo.listCases(params.serverId, {
          status: 'PENDING_REVIEW',
          limit,
          offset: 0,
        });
        data = res.cases.map((c) => ({
          caseNumber: c.caseNumber,
          username: c.discordUsername,
          ruleCode: c.ruleCodeSnapshot,
          recommendedAction: c.recommendedAction,
          confidence: c.confidenceScore,
          requiresAdminApproval: c.requiresAdminApproval,
          createdAt: c.createdAt,
        }));
        summary = `Found ${res.cases.length} pending case(s).`;
        break;
      }
      case 'get_member_profile': {
        const uid = String(params.args.discordUserId ?? '').trim();
        const profile = uid
          ? this.deps.memberRepo.getMemberProfile(params.serverId, uid)
          : null;
        data = profile
          ? {
              discordUserId: profile.discordUserId,
              username: profile.username,
              totalMessages: profile.totalMessages,
              confirmedViolations: profile.confirmedViolations,
              pendingCases: profile.pendingCases,
              falsePositiveCount: profile.falsePositiveCount,
              warningCount: profile.warningCount,
              totalTimeouts: profile.totalTimeouts,
              factualSummary: profile.factualSummary,
            }
          : { error: 'Member not found in this server.' };
        summary = profile ? `Loaded factual profile for ${profile.username}.` : 'Member not found.';
        break;
      }
      case 'get_top_violated_rules': {
        const metrics = this.deps.reportRepo.getOverviewMetrics(params.serverId);
        data = metrics.mostViolatedRules;
        summary = `Retrieved top ${metrics.mostViolatedRules.length} violated rules.`;
        break;
      }
      case 'get_repeat_offenders': {
        const users = this.deps.reportRepo
          .getUserViolationHistory(params.serverId, 20)
          .filter((u) => u.totalViolations >= 2);
        data = users;
        summary = `Found ${users.length} member(s) with 2+ violations.`;
        break;
      }
      case 'get_raid_and_health_status': {
        const botCfg = this.deps.configRepo.getBotConfig(params.serverId);
        const raidCfg = this.deps.communityRepo.getRaidConfig(params.serverId);
        const events = this.deps.communityRepo.listRaidEvents(params.serverId, 10);
        data = {
          botOnline: botCfg?.botOnline ?? false,
          botLatencyMs: botCfg?.botLatencyMs ?? null,
          lockdownActive: raidCfg.lockdownActive,
          lockdownReason: raidCfg.lockdownReason,
          recentRaidEvents: events,
        };
        summary = `Bot ${botCfg?.botOnline ? 'online' : 'offline'}, lockdown ${
          raidCfg.lockdownActive ? 'ACTIVE' : 'off'
        }, ${events.length} recent event(s).`;
        break;
      }
      case 'get_ai_feedback_stats': {
        const stats = this.deps.feedbackRepo.getStats(params.serverId);
        data = stats;
        summary = `${stats.totalFeedback} feedback item(s), accuracy est. ${stats.accuracyEstimate}%.`;
        break;
      }
      case 'get_rule_recommendations': {
        const fbStats = this.deps.feedbackRepo.getStats(params.serverId);
        const rules = this.deps.ruleRepo.list(params.serverId);
        const recommendations = fbStats.byRule
          .filter((r) => r.falsePositives > 0 || r.overrides > 0)
          .map((r) => ({
            ruleCode: r.ruleCode,
            issue: `${r.falsePositives} false positive(s), ${r.overrides} override(s)`,
            suggestion:
              'Add clearer non-violation (banter/context) examples and tighten AI detection instructions.',
          }));
        data = { totalRules: rules.length, recommendations };
        summary = `Generated ${recommendations.length} data-backed rule improvement suggestion(s).`;
        break;
      }
      case 'generate_daily_report_preview': {
        const botCfg = this.deps.configRepo.getBotConfig(params.serverId);
        const tz = botCfg?.dailyReportTimezone ?? 'UTC';
        const today = formatDateInTimezone(new Date(), tz);
        const preview = this.deps.reportRepo.buildSummaryForRange({
          serverId: params.serverId,
          reportDate: today,
          timezone: tz,
          days: 1,
        });
        data = preview;
        summary = `Prepared daily report preview for ${today} (${tz}).`;
        break;
      }
    }

    this.deps.authRepo.writeAuditLog({
      serverId: params.serverId,
      adminId: params.adminId,
      actorUsername: params.adminUsername,
      actorType: 'ADMIN',
      action: 'AI_TOOL_EXECUTED',
      entityType: 'ai_tool',
      entityId: name,
      afterData: { summary },
    });

    return {
      record: { toolName: name, args: params.args, status: 'OK', summary },
      data,
    };
  }

  public async handleAdminChat(params: {
    serverId: string;
    adminId: string;
    adminUsername: string;
    adminRole: AdminRole;
    aiConfig: AiConfiguration;
    userMessage: string;
    conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<{ reply: string; toolCalls: AiChatToolCallRecord[] }> {
    const safeQuestion = sanitizeUntrustedContent(params.userMessage, 1500);
    const isArabic = /[\u0600-\u06FF]/.test(safeQuestion);

    // Step 1: Select authorized read-only tools (try LLM planner if configured, else deterministic planner)
    let plannedTools: Array<{ name: string; args: Record<string, unknown> }> =
      selectDeterministicTools(safeQuestion);

    try {
      const planRaw = await this.deps.aiClient.completeJson({
        provider: params.aiConfig.provider,
        model: params.aiConfig.model,
        customBaseUrl: params.aiConfig.customBaseUrl,
        systemPrompt: [
          'You are the tool planner for League Sentinel AI Administrator.',
          `Select up to 4 authorized read-only tools from: ${AUTHORIZED_ADMIN_TOOLS.join(', ')}.`,
          'Never invent tools, SQL, shell commands, or server IDs.',
          'Respond strictly as JSON: { "tools": [{ "name": string, "args": object }] }',
        ].join('\n'),
        userPrompt: safeQuestion,
        timeoutMs: 12_000,
      });
      const parsed = toolPlanSchema.safeParse(JSON.parse(planRaw));
      if (parsed.success && parsed.data.tools.length > 0) {
        plannedTools = parsed.data.tools;
      }
    } catch {
      // Fallback safely to deterministic tool routing if planner fails or key missing
    }

    // Step 2: Execute tools strictly under serverId isolation & caller RBAC
    const toolCalls: AiChatToolCallRecord[] = [];
    const toolResults: Record<string, unknown> = {};

    for (const call of plannedTools) {
      const { record, data } = this.executeTool({
        serverId: params.serverId,
        adminId: params.adminId,
        adminUsername: params.adminUsername,
        adminRole: params.adminRole,
        toolName: call.name,
        args: call.args ?? {},
      });
      toolCalls.push(record);
      if (record.status === 'OK') {
        toolResults[record.toolName] = data;
      }
    }

    // Step 3: Synthesize grounded response from real tool results
    try {
      const synthRaw = await this.deps.aiClient.completeJson({
        provider: params.aiConfig.provider,
        model: params.aiConfig.model,
        customBaseUrl: params.aiConfig.customBaseUrl,
        systemPrompt: [
          'You are League Sentinel, the bilingual (Arabic + English) AI Discord Administrator assistant.',
          `Answer the server administrator strictly in ${isArabic ? 'Arabic' : 'the same language as the question (Arabic or English)'}.`,
          'CRITICAL: Use ONLY the real database facts returned in TOOL_RESULTS below. Never invent statistics, usernames, punishments, or policies.',
          'Never claim you executed a ban, kick, or config change directly — direct admins to the dashboard review controls for sensitive actions.',
          'Respond strictly as JSON: { "reply": string }',
        ].join('\n'),
        userPrompt: JSON.stringify({
          question: safeQuestion,
          history: params.conversationHistory.slice(-6),
          TOOL_RESULTS: toolResults,
        }),
        timeoutMs: 15_000,
      });
      const parsed = JSON.parse(synthRaw) as { reply?: string };
      if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
        return { reply: parsed.reply.trim(), toolCalls };
      }
    } catch (err) {
      if (!(err instanceof ProviderNotConfiguredError)) {
        // Fall through to structured real-data summary
      }
    }

    // Deterministic real-data summary when LLM API key is not configured
    const lines = [
      isArabic
        ? 'تم جمع البيانات الفعلية من قاعدة البيانات بنجاح (ملاحظة: مزوّد الذكاء الاصطناعي غير مضبوط لصياغة حرة):'
        : 'Real server data retrieved from the database (note: AI provider API key is not configured for freeform synthesis):',
      '',
    ];
    for (const tc of toolCalls) {
      lines.push(`• **${tc.toolName}** [${tc.status}]: ${tc.summary}`);
    }
    return { reply: lines.join('\n'), toolCalls };
  }

  /**
   * Answers member questions strictly using approved server FAQ entries & active rules.
   * Escalates uncertain questions to human administrators instead of inventing policies.
   */
  public async answerFaqQuestion(params: {
    serverId: string;
    question: string;
    language: 'auto' | 'ar' | 'en';
  }): Promise<{
    answered: boolean;
    escalateToAdmin: boolean;
    confidence: number;
    answer: string;
    matchedFaqId: string | null;
    matchedRuleCode: string | null;
  }> {
    const q = sanitizeUntrustedContent(params.question, 500).trim();
    const isArabic =
      params.language === 'ar' ||
      (params.language === 'auto' && /[\u0600-\u06FF]/.test(q));

    const faqs = this.deps.communityRepo.listFaqs(params.serverId, true);
    const rules = this.deps.ruleRepo.list(params.serverId, { onlyEnabled: true });

    let bestFaq: { faq: (typeof faqs)[number]; score: number } | null = null;
    const lowerQ = q.toLowerCase();

    for (const faq of faqs) {
      let score = computeTextSimilarity(q, faq.question);
      const keywordHits = faq.keywords.filter((k) => lowerQ.includes(k.toLowerCase())).length;
      if (keywordHits > 0) {
        score = Math.min(1, score + keywordHits * 0.35);
      }
      if (!bestFaq || score > bestFaq.score) {
        bestFaq = { faq, score };
      }
    }

    if (bestFaq && bestFaq.score >= 0.35) {
      const answer =
        isArabic && bestFaq.faq.answerAr.trim()
          ? bestFaq.faq.answerAr
          : bestFaq.faq.answerEn;
      return {
        answered: true,
        escalateToAdmin: false,
        confidence: Number(bestFaq.score.toFixed(2)),
        answer,
        matchedFaqId: bestFaq.faq.id,
        matchedRuleCode: null,
      };
    }

    // Check active server rules for direct policy lookup
    let bestRule: { rule: (typeof rules)[number]; score: number } | null = null;
    for (const r of rules) {
      const combined = `${r.ruleCode} ${r.name} ${r.description}`;
      let score = computeTextSimilarity(q, combined);
      if (lowerQ.includes(r.ruleCode.toLowerCase()) || lowerQ.includes(r.name.toLowerCase())) {
        score = Math.max(score, 0.72);
      }
      if (!bestRule || score > bestRule.score) {
        bestRule = { rule: r, score };
      }
    }

    if (bestRule && bestRule.score >= 0.4) {
      const r = bestRule.rule;
      return {
        answered: true,
        escalateToAdmin: false,
        confidence: Number(bestRule.score.toFixed(2)),
        answer: isArabic
          ? `وفقاً للقانون **${r.ruleCode} (${r.name})**: ${r.description}`
          : `Per server rule **${r.ruleCode} (${r.name})**: ${r.description}`,
        matchedFaqId: null,
        matchedRuleCode: r.ruleCode,
      };
    }

    return {
      answered: false,
      escalateToAdmin: true,
      confidence: 0,
      answer: isArabic
        ? 'لا توجد إجابة معتمدة لهذا السؤال في قوانين السيرفر أو الأسئلة الشائعة. تم تصعيد السؤال إلى الإدارة.'
        : 'No approved FAQ entry or server rule directly answers this question. Please escalate to a human administrator.',
      matchedFaqId: null,
      matchedRuleCode: null,
    };
  }

  /**
   * Categorizes, summarizes, and suggests a neutral draft reply for a support ticket.
   */
  public analyzeTicket(params: {
    serverId: string;
    subject: string;
    messages: Array<{ authorUsername: string; content: string }>;
  }): { category: string; summary: string; suggestedReply: string } {
    const combined = `${params.subject} ${params.messages.map((m) => m.content).join(' ')}`.toLowerCase();

    let category = 'General Support';
    if (/ban|timeout|mute|appeal|ظلم|حظر|تايم|اعتراض/.test(combined)) {
      category = 'Moderation Appeal';
    } else if (/report|cheat|hack|toxic|بلاغ|هاك|غش/.test(combined)) {
      category = 'Player Report';
    } else if (/match|scrim|roster|team|مباراة|فريق|جدول/.test(combined)) {
      category = 'League Operations';
    } else if (/role|verify|permission|رتبة|توثيق/.test(combined)) {
      category = 'Roles & Verification';
    }

    const firstMsg = sanitizeUntrustedContent(params.messages[0]?.content ?? '', 240);
    const summary = `Ticket (${params.messages.length} message(s)) categorized as ${category}. Initial request: "${firstMsg}"`;

    const suggestedReply =
      category === 'Moderation Appeal'
        ? 'Thank you for submitting an appeal. A league administrator will review your moderation case history and respond shortly.'
        : category === 'Player Report'
        ? 'Thank you for the report. Please ensure you have shared any relevant match IDs or message links so staff can verify it.'
        : 'Thank you for contacting League Sentinel support. A staff member has received your ticket and will assist you shortly.';

    return { category, summary, suggestedReply };
  }
}
