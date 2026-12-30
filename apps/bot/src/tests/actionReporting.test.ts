import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCommandOnce,
  runAndReportAction,
  sendOptionalNotice,
  type ActionOutcome,
} from '../services/apiClient.js';

test('reports successful execution to both endpoints', async (t) => {
  const client = {
    reportActionResult: t.mock.fn(async () => {}),
    reportCommandResult: t.mock.fn(async () => {}),
  };
  const outcome: ActionOutcome = { success: true, discordReferenceId: 'ref' };
  const result = await runAndReportAction({ client, actionId: 'a', commandId: 'c', execute: async () => outcome });
  assert.deepEqual(result, outcome);
  assert.deepEqual(client.reportActionResult.mock.calls[0].arguments, ['a', outcome]);
  assert.deepEqual(client.reportCommandResult.mock.calls[0].arguments, [
    'c', { status: 'COMPLETED', result: outcome, errorMessage: null },
  ]);
});

test('reports an unsuccessful outcome without converting it to success', async (t) => {
  const client = {
    reportActionResult: t.mock.fn(async () => {}),
    reportCommandResult: t.mock.fn(async () => {}),
  };
  const outcome = { success: false, errorMessage: 'failed' };
  await runAndReportAction({ client, actionId: 'a', commandId: 'c', execute: async () => outcome });
  assert.deepEqual(client.reportActionResult.mock.calls[0].arguments, ['a', outcome]);
  assert.deepEqual(client.reportCommandResult.mock.calls[0].arguments, [
    'c', { status: 'FAILED', result: outcome, errorMessage: 'failed' },
  ]);
});

test('execution exception is reported as an action failure', async (t) => {
  t.mock.method(console, 'error', () => {});
  const client = {
    reportActionResult: t.mock.fn(async () => {}),
    reportCommandResult: t.mock.fn(async () => {}),
  };
  const result = await runAndReportAction({
    client, actionId: 'a', commandId: 'c', execute: async () => { throw new Error('execution failed'); },
  });
  assert.deepEqual(result, { success: false, errorMessage: 'execution failed' });
  assert.deepEqual(client.reportActionResult.mock.calls[0].arguments, ['a', result]);
  assert.equal(client.reportCommandResult.mock.callCount(), 1);
});

test('reporting failure does not rerun execution or skip command reporting', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const execute = t.mock.fn(async () => ({ success: true }));
  const client = {
    reportActionResult: t.mock.fn(async () => { throw new Error('network failure'); }),
    reportCommandResult: t.mock.fn(async () => {}),
  };
  const result = await runAndReportAction({ client, actionId: 'a', commandId: 'c', execute });
  assert.equal(result.success, true);
  assert.equal(execute.mock.callCount(), 1);
  assert.equal(client.reportActionResult.mock.callCount(), 1);
  assert.equal(client.reportCommandResult.mock.callCount(), 1);
  assert.deepEqual(client.reportCommandResult.mock.calls[0].arguments, [
    'c', {
      status: 'FAILED',
      result: { success: true },
      errorMessage: 'Action result reporting unconfirmed: network failure',
    },
  ]);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls[0].arguments[1], { actionId: 'a', commandId: 'c' });
});

test('command reporting failure does not replace a successful action result', async (t) => {
  t.mock.method(console, 'error', () => {});
  const client = {
    reportActionResult: t.mock.fn(async () => {}),
    reportCommandResult: t.mock.fn(async () => { throw new Error('HTTP 503'); }),
  };
  const result = await runAndReportAction({
    client, actionId: 'a', commandId: 'c', execute: async () => ({ success: true }),
  });
  assert.equal(result.success, true);
  assert.equal(client.reportActionResult.mock.callCount(), 1);
});

test('optional log failure leaves the successful result unchanged', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const client = {
    reportActionResult: t.mock.fn(async () => {}),
    reportCommandResult: t.mock.fn(async () => {}),
  };
  const result = await runAndReportAction({
    client, actionId: 'a', commandId: 'c', execute: async () => ({ success: true }),
  });
  await sendOptionalNotice(async () => { throw new Error('log unavailable'); });
  assert.equal(result.success, true);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(client.reportActionResult.mock.callCount(), 1);
  assert.equal(client.reportCommandResult.mock.callCount(), 1);
  assert.deepEqual(client.reportCommandResult.mock.calls[0].arguments, [
    'c', { status: 'COMPLETED', result: { success: true }, errorMessage: null },
  ]);
});

test('duplicate command after reporting failure does not execute or report again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const once = createCommandOnce();
  const execute = t.mock.fn(async () => ({ success: true }));
  const client = {
    reportActionResult: t.mock.fn(async () => { throw new Error('offline'); }),
    reportCommandResult: t.mock.fn(async () => {}),
  };
  const run = async () => {
    await runAndReportAction({ client, actionId: 'a', commandId: 'c', execute });
  };
  await Promise.all([once('c', run), once('c', run)]);
  await once('c', run);
  assert.equal(execute.mock.callCount(), 1);
  assert.equal(client.reportActionResult.mock.callCount(), 1);
  assert.equal(client.reportCommandResult.mock.callCount(), 1);
  await once('new-command', async () => { await execute(); });
  assert.equal(execute.mock.callCount(), 2);
});
