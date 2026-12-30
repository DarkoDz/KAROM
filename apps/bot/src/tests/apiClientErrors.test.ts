import test from 'node:test';
import assert from 'node:assert/strict';
import { BackendApiClient } from '../services/apiClient.js';

function createClient() {
  return new BackendApiClient('http://example.invalid', 'ws://example.invalid', 'test', async () => {});
}

test('action result reports HTTP failures to the caller and logs them', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(null, { status: 503, statusText: 'Unavailable' })
  );
  const log = t.mock.method(console, 'error', () => {});
  await assert.rejects(createClient().reportActionResult('a', { success: false }), /HTTP 503/);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 1);
});

test('command result propagates and logs network failures', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const log = t.mock.method(console, 'error', () => {});
  await assert.rejects(createClient().reportCommandResult('c', { status: 'FAILED' }), /offline/);
  assert.equal(log.mock.callCount(), 1);
});

test('successful result reporting resolves without error logging', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));
  const log = t.mock.method(console, 'error', () => {});
  await createClient().reportActionResult('a', { success: true });
  assert.equal(log.mock.callCount(), 0);
});
