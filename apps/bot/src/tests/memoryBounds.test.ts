import test from 'node:test';
import assert from 'node:assert/strict';
import { BackendApiClient, createCommandOnce } from '../services/apiClient.js';
import { ChannelContextBuffer } from '../services/contextBuffer.js';
import { SpamDetector } from '../services/spamDetector.js';

test('Gemini 429 response cools down message requests without retrying', async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(console, 'warn', () => {});
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ error: 'Gemini API error (429)' }), { status: 500 })
  );
  const client = new BackendApiClient('http://example.invalid', 'ws://example.invalid', 'test', async () => {});
  await assert.rejects(client.submitMessageEvent({}), /rate limited/);
  assert.equal(client.isAnalysisCoolingDown(), true);
  await assert.rejects(client.submitMessageEvent({}), /cooling down/);
  assert.equal(fetchMock.mock.callCount(), 1);
  now += 30_000;
  assert.equal(client.isAnalysisCoolingDown(), false);
});

test('message request aborts on timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })
  );
  const client = new BackendApiClient('http://example.invalid', 'ws://example.invalid', 'test', async () => {});
  const request = client.submitMessageEvent({});
  const rejected = assert.rejects(request, /aborted/);
  t.mock.timers.tick(25_000);
  await rejected;
});

test('context and user maps have caps and expire idle entries', (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const context = new ChannelContextBuffer();
  for (let i = 0; i < 501; i++) context.seedChannel(String(i), []);
  assert.equal(context.size(), 500);
  assert.equal(context.hasChannel('0'), false);
  const spam = new SpamDetector();
  for (let i = 0; i < 5001; i++) {
    spam.inspect({
      serverId: 's', userId: String(i), content: '', mentionCount: 0,
      containsEveryoneOrHere: false, burstThreshold: 5, windowSeconds: 10, duplicateThreshold: 3,
    });
  }
  assert.equal(spam.sizes().users, 5000);
  now += 60 * 60_000;
  context.prune();
  spam.prune();
  assert.equal(context.size(), 0);
  assert.equal(spam.sizes().users, 0);
});

test('command cleanup never evicts in-flight work', async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const once = createCommandOnce();
  let finish!: () => void;
  const run = t.mock.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const first = once('pending', run);
  await Promise.resolve();
  now += 700_000;
  once.prune();
  assert.equal(once('pending', run), first);
  assert.equal(run.mock.callCount(), 1);
  finish();
  await first;
  now += 600_000;
  once.prune();
  assert.equal(once.size(), 0);
});

test('command capacity rejects new work without evicting active commands', async () => {
  const once = createCommandOnce();
  const finishes: Array<() => void> = [];
  const pending = Array.from({ length: 128 }, (_, i) =>
    once(String(i), () => new Promise<void>((resolve) => { finishes.push(resolve); }))
  );
  await Promise.resolve();
  await assert.rejects(once('overflow', async () => {}), /capacity/);
  assert.equal(once('0', async () => {}), pending[0]);
  for (const finish of finishes) finish();
  await Promise.all(pending);
});
