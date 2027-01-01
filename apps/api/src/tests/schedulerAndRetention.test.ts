import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import type { AppEnv } from '../config/env.js';
import { formatDateInTimezone, formatTimeInTimezone } from '../utils/timeUtils.js';

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'league-mod-sched-'));
  return path.join(dir, 'test.db');
}

function makeScryptHash(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

test('Scheduler generates timezone-aware daily reports once per day and purges expired message records', async () => {
  const dbPath = createTempDbPath();
  const password = 'SuperSecureLeaguePassword!2026';
  const env: AppEnv = {
    nodeEnv: 'test',
    apiPort: 0,
    apiBaseUrl: 'http://127.0.0.1',
    webAppUrl: 'http://127.0.0.1:5173',
    sqliteDbPath: dbPath,
    sessionSecret: 'test-session-secret-0123456789abcdef',
    botApiSecret: 'test-bot-secret-0123456789abcdef',
    discordGuildId: '222222222222222222',
    discordClientId: '',
    discordClientSecret: '',
    discordRedirectUri: 'http://127.0.0.1/api/auth/discord/callback',
    bootstrapOwnerDiscordId: '999999999999999999',
    allowDiscordAdminAutoProvision: false,
    localAdminUsername: 'league_owner',
    localAdminPasswordHash: makeScryptHash(password),
    openaiApiKey: '',
    geminiApiKey: '',
    anthropicApiKey: '',
    groqApiKey: '',
    customAiApiKey: '',
    customAiBaseUrl: '',
  };

  const instance = createApp({ env, startScheduler: false });

  try {
    await new Promise<void>((resolve) => {
      instance.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = instance.server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Test scrypt local admin login + wrong password rejection
    const badLogin = await fetch(`${baseUrl}/api/auth/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'league_owner', password: 'wrong-password' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${baseUrl}/api/auth/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'league_owner', password }),
    });
    assert.equal(goodLogin.status, 200);
    const loginData = (await goodLogin.json()) as {
      admin: { role: string };
      csrfToken: string;
    };
    assert.equal(loginData.admin.role, 'OWNER');
    const setCookie = goodLogin.headers.get('set-cookie')!.split(';')[0];

    // 2. Configure timezone (Asia/Riyadh) and test automatic ReportScheduler tick
    const now = new Date('2026-12-22T20:00:00.000Z');
    const riyadhDate = formatDateInTimezone(now, 'Asia/Riyadh');
    const riyadhTime = formatTimeInTimezone(now, 'Asia/Riyadh'); // 23:00

    instance.repos.configRepo.updateBotConfig(env.discordGuildId, {
      dailyReportEnabled: true,
      dailyReportTimezone: 'Asia/Riyadh',
      dailyReportTime: riyadhTime,
      dailyReportChannelId: '333333333333333333',
      messageRetentionDays: 7,
    });

    await instance.reportScheduler.tick(now);
    const report1 = instance.repos.reportRepo.getByDate(env.discordGuildId, riyadhDate);
    assert.ok(report1, 'Scheduler should have generated daily report for Riyadh local date');

    // Second tick on same date must NOT duplicate or overwrite
    await instance.reportScheduler.tick(new Date(now.getTime() + 60_000));
    const reports = instance.repos.reportRepo.listDailyReports(env.discordGuildId, 10);
    assert.equal(reports.length, 1);

    // 3. Test data retention purge on old message_records & closed moderation_cases
    instance.db.sqlite
      .prepare(
        `INSERT INTO message_records (id, server_id, channel_id, discord_message_id, discord_user_id, username, content_excerpt, was_flagged, created_at)
         VALUES ('old-msg', ?, 'ch1', 'm1', 'u1', 'OldUser', 'old excerpt', 0, datetime('now', '-20 days'))`
      )
      .run(env.discordGuildId);

    const purgeRes = await fetch(`${baseUrl}/api/discord-config/purge`, {
      method: 'POST',
      headers: {
        Cookie: setCookie,
        'x-csrf-token': loginData.csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ retentionDays: 7 }),
    });
    assert.equal(purgeRes.status, 200);
    const purgeJson = (await purgeRes.json()) as { deletedRecords: number };
    assert.equal(purgeJson.deletedRecords, 1);

    // 4. Verify audit logs recorded login & purge
    const auditRes = await fetch(`${baseUrl}/api/audit-logs`, {
      headers: { Cookie: setCookie },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { logs: Array<{ action: string }> };
    const actions = auditJson.logs.map((l) => l.action);
    assert.ok(actions.includes('ADMIN_LOGIN_LOCAL'));
    assert.ok(actions.includes('MANUAL_RETENTION_PURGE'));
  } finally {
    await instance.close();
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});
