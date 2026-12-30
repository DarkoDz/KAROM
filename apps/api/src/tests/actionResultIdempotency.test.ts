import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CaseRepository } from '../db/repositories/caseRepo.js';

test('duplicate result does not update counters or overwrite a terminal result', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE administrators (id TEXT, username TEXT);
    CREATE TABLE moderation_actions (
      id TEXT PRIMARY KEY, case_id TEXT, server_id TEXT, discord_user_id TEXT,
      action_type TEXT, duration_minutes INTEGER, reason TEXT, status TEXT,
      discord_reference_id TEXT, executed_by_type TEXT, executed_by_admin_id TEXT,
      error_message TEXT, updated_at TEXT
    );
    CREATE TABLE moderation_cases (id TEXT PRIMARY KEY, action_taken TEXT, status TEXT, updated_at TEXT);
    CREATE TABLE server_daily_metrics (
      id TEXT PRIMARY KEY, server_id TEXT, metric_date TEXT, warnings_issued INTEGER,
      timeouts_issued INTEGER, updated_at TEXT, UNIQUE(server_id, metric_date)
    );
    INSERT INTO moderation_actions (id, case_id, server_id, discord_user_id, action_type, status, executed_by_type)
      VALUES ('a', 'c', 's', 'u', 'WARNING', 'PENDING', 'ADMIN');
    INSERT INTO moderation_cases (id, status) VALUES ('c', 'APPROVED');
  `);
  const repo = new CaseRepository(db);
  const result = { actionId: 'a', success: true, discordReferenceId: 'ref', timezone: 'UTC' };
  assert.equal(repo.markActionExecuted(result), 'RECORDED');
  assert.equal(repo.markActionExecuted(result), 'DUPLICATE');
  assert.equal(repo.markActionExecuted({ ...result, success: false }), 'CONFLICT');
  assert.equal(repo.markActionExecuted({ ...result, discordReferenceId: 'other' }), 'CONFLICT');
  assert.equal(repo.markActionExecuted({ ...result, actionId: 'missing' }), 'NOT_FOUND');
  assert.equal(db.prepare('SELECT warnings_issued FROM server_daily_metrics').get()?.warnings_issued, 1);
  assert.equal(db.prepare('SELECT status FROM moderation_actions WHERE id = ?').get('a')?.status, 'EXECUTED');
});
