import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../app.js';
import type { AppEnv } from '../config/env.js';
import type { AiCompletionClient } from '../ai/providers.js';
import type { DiscordOAuthClient } from '../routes/authRoutes.js';

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'league-mod-test-'));
  return path.join(dir, 'test.db');
}

function makeTestEnv(dbPath: string): AppEnv {
  return {
    nodeEnv: 'test',
    apiPort: 0,
    apiBaseUrl: 'http://127.0.0.1',
    webAppUrl: 'http://127.0.0.1:5173',
    sqliteDbPath: dbPath,
    sessionSecret: 'test-session-secret-0123456789abcdef',
    botApiSecret: 'test-bot-secret-0123456789abcdef',
    discordGuildId: '123456789012345678',
    discordClientId: 'discord-client-id',
    discordClientSecret: 'discord-client-secret',
    discordRedirectUri: 'http://127.0.0.1/api/auth/discord/callback',
    bootstrapOwnerDiscordId: '999888777666555444',
    allowDiscordAdminAutoProvision: false,
    localAdminUsername: '',
    localAdminPasswordHash: '',
    openaiApiKey: 'sk-test-never-leaked-secret',
    geminiApiKey: '',
    anthropicApiKey: '',
    groqApiKey: '',
    customAiApiKey: '',
    customAiBaseUrl: '',
  };
}

class CookieJar {
  private cookies = new Map<string, string>();

  public ingest(res: Response): void {
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : [];
    for (const raw of setCookies) {
      const firstPart = raw.split(';')[0];
      const idx = firstPart.indexOf('=');
      if (idx > 0) {
        this.cookies.set(firstPart.slice(0, idx).trim(), firstPart.slice(idx + 1).trim());
      }
    }
  }

  public header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

test('Full end-to-end API, Auth/OAuth2, Rules CRUD, Bot WS Bridge, Cases & Daily Reports flow', async () => {
  const dbPath = createTempDbPath();
  const env = makeTestEnv(dbPath);

  const mockAiClient: AiCompletionClient = {
    async completeJson(req) {
      const stripped = req.userPrompt
        .replace(/^\s*<untrusted_discord_data>\s*/i, '')
        .replace(/\s*<\/untrusted_discord_data>\s*$/i, '');
      const parsed = JSON.parse(stripped) as { targetMessage: { content: string } };
      const text = parsed.targetMessage.content;
      if (text.includes('slur-severe')) {
        return JSON.stringify({
          isViolation: true,
          violatedRuleCode: 'R-002',
          confidence: 0.96,
          detectedLanguage: 'en',
          explanation: 'Severe hate speech detected.',
        });
      }
      if (text.includes('كلب') || text.includes('insult-auto')) {
        return JSON.stringify({
          isViolation: true,
          violatedRuleCode: 'R-001',
          confidence: 0.95,
          detectedLanguage: text.includes('كلب') ? 'ar' : 'en',
          explanation: 'Direct personal harassment detected in league channel.',
        });
      }
      return JSON.stringify({
        isViolation: false,
        violatedRuleCode: null,
        confidence: 0.91,
        detectedLanguage: 'en',
        explanation: 'Normal Roblox league gameplay discussion.',
      });
    },
  };

  const mockOAuthClient: DiscordOAuthClient = {
    async exchangeCode() {
      return { access_token: 'mock-access-token', token_type: 'Bearer' };
    },
    async fetchUser() {
      return {
        id: env.bootstrapOwnerDiscordId,
        username: 'LeagueOwner',
        global_name: 'League Owner',
        avatar: null,
      };
    },
    async fetchUserGuilds() {
      return [];
    },
  };

  const instance = createApp({
    env,
    aiClient: mockAiClient,
    oauthClient: mockOAuthClient,
    startScheduler: false,
  });

  let ws: WebSocket | null = null;
  try {
    await new Promise<void>((resolve) => {
      instance.server.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = instance.server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws/bot`;

    const jar = new CookieJar();
    let csrfToken = '';

    const wsCommands: Array<{ id: string; commandType: string; payload: Record<string, unknown> }> = [];
    const botWs = new WebSocket(wsUrl, {
      headers: {
        'x-bot-secret': env.botApiSecret,
        'x-server-id': env.discordGuildId,
      },
    });
    ws = botWs;

    await new Promise<void>((resolve, reject) => {
      botWs.on('open', () => resolve());
      botWs.on('error', reject);
    });

    botWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        command?: { id: string; commandType: string; payload: Record<string, unknown> };
      };
      if (msg.type === 'COMMAND' && msg.command) {
        wsCommands.push(msg.command);
      }
    });
    // 1. Security: unauthenticated access must fail with 401
    const unauthOverview = await fetch(`${baseUrl}/api/overview`);
    assert.equal(unauthOverview.status, 401);

    const badBotAuth = await fetch(`${baseUrl}/api/bot/config`, {
      headers: { 'x-bot-secret': 'wrong-secret' },
    });
    assert.equal(badBotAuth.status, 401);

    // 2. Discord OAuth2 flow (bootstrap OWNER)
    const authInit = await fetch(`${baseUrl}/api/auth/discord`, { redirect: 'manual' });
    assert.equal(authInit.status, 302);
    jar.ingest(authInit);
    const location = authInit.headers.get('location')!;
    const state = new URL(location).searchParams.get('state')!;
    assert.ok(state);

    const callbackRes = await fetch(
      `${baseUrl}/api/auth/discord/callback?code=mock-code&state=${state}`,
      { headers: { Cookie: jar.header() }, redirect: 'manual' }
    );
    assert.equal(callbackRes.status, 302);
    jar.ingest(callbackRes);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: jar.header() },
    });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as {
      admin: { username: string; role: string };
      csrfToken: string;
    };
    assert.equal(meJson.admin.username, 'LeagueOwner');
    assert.equal(meJson.admin.role, 'OWNER');
    csrfToken = meJson.csrfToken;

    // 3. CSRF protection on mutating request
    const missingCsrf = await fetch(`${baseUrl}/api/rules`, {
      method: 'POST',
      headers: { Cookie: jar.header(), 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(missingCsrf.status, 403);

    // 4. Secret isolation: AI config never exposes API keys
    const aiCfgRes = await fetch(`${baseUrl}/api/ai-config`, {
      headers: { Cookie: jar.header() },
    });
    const aiCfgText = await aiCfgRes.text();
    assert.ok(!aiCfgText.includes('sk-test-never-leaked-secret'));
    const aiCfg = JSON.parse(aiCfgText) as {
      config: { providerStatusMap: { openai: boolean; gemini: boolean } };
    };
    assert.equal(aiCfg.config.providerStatusMap.openai, true);
    assert.equal(aiCfg.config.providerStatusMap.gemini, false);

    // Enable auto_enforce + allow HIGH severity auto-timeout for test
    const aiUpdateRes = await fetch(`${baseUrl}/api/ai-config`, {
      method: 'PUT',
      headers: {
        Cookie: jar.header(),
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        autoModMode: 'auto_enforce',
        requireReviewForHighSeverity: false,
      }),
    });
    assert.equal(aiUpdateRes.status, 200);

    // 5. Configure Discord channels & daily report channel via Website -> syncs to Bot over WS
    const discordUpdateRes = await fetch(`${baseUrl}/api/discord-config`, {
      method: 'PUT',
      headers: {
        Cookie: jar.header(),
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        monitorAllChannelsExceptExcluded: false,
        monitoredChannelIds: ['555555555555555555'],
        excludedChannelIds: ['666666666666666666'],
        modLogChannelId: '777777777777777777',
        dailyReportChannelId: '888888888888888888',
        autoModMode: 'auto_enforce',
      }),
    });
    assert.equal(discordUpdateRes.status, 200);

    // 6. Punishment Policies & Rules CRUD + Version History
    const policiesRes = await fetch(`${baseUrl}/api/punishments`, {
      headers: { Cookie: jar.header() },
    });
    const policiesJson = (await policiesRes.json()) as { policies: Array<{ id: string }> };
    assert.ok(policiesJson.policies.length >= 3);

    const createRuleRes = await fetch(`${baseUrl}/api/rules`, {
      method: 'POST',
      headers: {
        Cookie: jar.header(),
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ruleCode: 'R-010',
        name: 'Match Fixing Talk',
        description: 'Attempting to bribe or fix Roblox league matches.',
        category: 'Integrity',
        examplesViolation: ['pay you 500 robux to throw the game'],
        examplesNonViolation: ['good match guys'],
        enabled: true,
        severity: 'HIGH',
        punishmentPolicyId: policiesJson.policies[0].id,
        aiInstructions: 'Watch for bribery or intentional throwing offers.',
        requireHumanReview: false,
      }),
    });
    assert.equal(createRuleRes.status, 201);
    const createdRule = (await createRuleRes.json()) as { rule: { id: string; version: number } };
    assert.equal(createdRule.rule.version, 1);

    const updateRuleRes = await fetch(`${baseUrl}/api/rules/${createdRule.rule.id}`, {
      method: 'PATCH',
      headers: {
        Cookie: jar.header(),
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Match Fixing & Bribery' }),
    });
    assert.equal(updateRuleRes.status, 200);
    const updatedRule = (await updateRuleRes.json()) as { rule: { version: number } };
    assert.equal(updatedRule.rule.version, 2);

    const versionsRes = await fetch(`${baseUrl}/api/rules/${createdRule.rule.id}/versions`, {
      headers: { Cookie: jar.header() },
    });
    const versionsJson = (await versionsRes.json()) as { versions: Array<{ version: number }> };
    assert.equal(versionsJson.versions.length, 2);

    // 7. Bot Heartbeat + Ignored Excluded Channel + Arabic Auto-Timeout + Severe Ban Review
    const hbRes = await fetch(`${baseUrl}/api/bot/heartbeat`, {
      method: 'POST',
      headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverId: env.discordGuildId,
        botOnline: true,
        botLatencyMs: 31,
        botUsername: 'SentinelBot#0001',
        guildName: 'Pro Roblox League',
      }),
    });
    assert.equal(hbRes.status, 200);

    // Excluded channel must be ignored
    const excludedRes = await fetch(`${baseUrl}/api/bot/events/message`, {
      method: 'POST',
      headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverId: env.discordGuildId,
        channelId: '666666666666666666',
        channelName: 'staff-private',
        messageId: 'm-excl',
        discordUserId: '101010101010101010',
        discordUsername: 'Ref1',
        content: 'insult-auto',
      }),
    });
    const excludedJson = (await excludedRes.json()) as { processed: boolean; reason: string };
    assert.equal(excludedJson.processed, false);
    assert.equal(excludedJson.reason, 'channel_excluded');

    // Benign Roblox message -> no violation
    const benignRes = await fetch(`${baseUrl}/api/bot/events/message`, {
      method: 'POST',
      headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverId: env.discordGuildId,
        channelId: '555555555555555555',
        channelName: 'general-chat',
        messageId: 'm-ok',
        discordUserId: '202020202020202020',
        discordUsername: 'PlayerBenign',
        content: 'gg nice save keeper!',
      }),
    });
    const benignJson = (await benignRes.json()) as { processed: boolean; violation: boolean };
    assert.equal(benignJson.processed, true);
    assert.equal(benignJson.violation, false);

    // Arabic violation -> auto-timeout queued -> bot reports execution success
    const arViolationRes = await fetch(`${baseUrl}/api/bot/events/message`, {
      method: 'POST',
      headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverId: env.discordGuildId,
        channelId: '555555555555555555',
        channelName: 'general-chat',
        messageId: 'm-ar-bad',
        discordUserId: '303030303030303030',
        discordUsername: 'ArabicOffender',
        content: 'انت كلب ما تعرف تلعب',
      }),
    });
    const arViolationJson = (await arViolationRes.json()) as {
      violation: boolean;
      moderationCase: { id: string; status: string };
      executeAction: { actionId: string; actionType: string; durationMinutes: number } | null;
    };
    assert.equal(arViolationJson.violation, true);
    assert.equal(arViolationJson.moderationCase.status, 'AUTO_EXECUTED');
    assert.equal(arViolationJson.executeAction?.actionType, 'TIMEOUT');
    assert.equal(arViolationJson.executeAction?.durationMinutes, 15);

    // Bot reports action executed
    const reportExecRes = await fetch(
      `${baseUrl}/api/bot/actions/${arViolationJson.executeAction!.actionId}/result`,
      {
        method: 'POST',
        headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
        body: JSON.stringify({ success: true, discordReferenceId: '303030303030303030' }),
      }
    );
    assert.equal(reportExecRes.status, 200);

    // Severe violation -> MUST stay PENDING_REVIEW and require Admin Approval
    const severeRes = await fetch(`${baseUrl}/api/bot/events/message`, {
      method: 'POST',
      headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serverId: env.discordGuildId,
        channelId: '555555555555555555',
        channelName: 'general-chat',
        messageId: 'm-severe',
        discordUserId: '303030303030303030',
        discordUsername: 'ArabicOffender',
        content: 'slur-severe message',
      }),
    });
    const severeJson = (await severeRes.json()) as {
      violation: boolean;
      moderationCase: { id: string; status: string; requiresAdminApproval: boolean };
      executeAction: unknown;
    };
    assert.equal(severeJson.violation, true);
    assert.equal(severeJson.moderationCase.status, 'PENDING_REVIEW');
    assert.equal(severeJson.moderationCase.requiresAdminApproval, true);
    assert.equal(severeJson.executeAction, null);

    // 8. Admin reverses the auto-timeout case -> REVERSE_ACTION pushed over WebSocket
    const reverseRes = await fetch(
      `${baseUrl}/api/cases/${arViolationJson.moderationCase.id}/reverse`,
      {
        method: 'POST',
        headers: {
          Cookie: jar.header(),
          'x-csrf-token': csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: 'Confirmed false context after match review' }),
      }
    );
    assert.equal(reverseRes.status, 200);

    // 9. Daily Report Generation & WebSocket Delivery Verification
    const genReportRes = await fetch(`${baseUrl}/api/reports/daily/generate`, {
      method: 'POST',
      headers: {
        Cookie: jar.header(),
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ publishToDiscord: true }),
    });
    assert.equal(genReportRes.status, 200);
    const genReportJson = (await genReportRes.json()) as {
      report: {
        id: string;
        summary: {
          totalMessagesMonitored: number;
          totalViolationsDetected: number;
          totalTimeoutsIssued: number;
          pendingModerationCases: number;
          repeatOffenders: Array<{ discordUserId: string; violationCount: number }>;
        };
      };
      commandDispatched: boolean;
    };
    assert.equal(genReportJson.commandDispatched, true);
    assert.equal(genReportJson.report.summary.totalMessagesMonitored, 3);
    assert.equal(genReportJson.report.summary.totalViolationsDetected, 2);
    assert.equal(genReportJson.report.summary.totalTimeoutsIssued, 1);
    assert.equal(genReportJson.report.summary.pendingModerationCases, 1);
    assert.equal(genReportJson.report.summary.repeatOffenders[0].violationCount, 2);

    // Wait briefly for WS messages to arrive
    await new Promise((r) => setTimeout(r, 150));
    const commandTypes = wsCommands.map((c) => c.commandType);
    assert.ok(commandTypes.includes('SYNC_CONFIG'));
    assert.ok(commandTypes.includes('REVERSE_ACTION'));
    assert.ok(commandTypes.includes('PUBLISH_DAILY_REPORT'));

    // Bot acknowledges daily report delivery
    const pubCmd = wsCommands.find((c) => c.commandType === 'PUBLISH_DAILY_REPORT')!;
    const cmdAck = await fetch(`${baseUrl}/api/bot/commands/${pubCmd.id}/result`, {
      method: 'POST',
      headers: { 'x-bot-secret': env.botApiSecret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'COMPLETED',
        result: { reportId: genReportJson.report.id, discordMessageId: '9876543210' },
      }),
    });
    assert.equal(cmdAck.status, 200);

    const reportsList = await fetch(`${baseUrl}/api/reports/daily`, {
      headers: { Cookie: jar.header() },
    });
    const reportsJson = (await reportsList.json()) as {
      reports: Array<{ deliveryStatus: string; discordMessageId: string }>;
    };
    assert.equal(reportsJson.reports[0].deliveryStatus, 'SENT');
    assert.equal(reportsJson.reports[0].discordMessageId, '9876543210');

    // 10. RBAC check: Moderator cannot reverse or modify rules
    const modAdmin = instance.repos.authRepo.upsertAdmin({
      discordUserId: '444333222111000999',
      username: 'JuniorMod',
      role: 'MODERATOR',
    });
    const modSession = instance.repos.authRepo.createSession(modAdmin.id, null, null, 1);
    const modCookie = `league_mod_session=${modSession.rawToken}`;

    const modCreateRule = await fetch(`${baseUrl}/api/rules`, {
      method: 'POST',
      headers: {
        Cookie: modCookie,
        'x-csrf-token': modSession.csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(modCreateRule.status, 403);

    const modApproveBan = await fetch(
      `${baseUrl}/api/cases/${severeJson.moderationCase.id}/review`,
      {
        method: 'POST',
        headers: {
          Cookie: modCookie,
          'x-csrf-token': modSession.csrfToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ decision: 'APPROVE', reviewNote: 'Try ban' }),
      }
    );
    assert.equal(modApproveBan.status, 403);
  } finally {
    if (ws) ws.terminate();
    await instance.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});
