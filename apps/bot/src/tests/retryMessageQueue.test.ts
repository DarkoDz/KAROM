import test from 'node:test';
import assert from 'node:assert/strict';
import { RetryMessageQueue } from '../services/retryMessageQueue.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('processes accepted items in FIFO order', async () => {
  const seen: number[] = [];
  const queue = new RetryMessageQueue<number>(async (value) => { seen.push(value); });
  assert.equal(queue.enqueue(1), true);
  assert.equal(queue.enqueue(2), true);
  assert.equal(queue.enqueue(3), true);
  await wait(30);
  assert.deepEqual(seen, [1, 2, 3]);
  assert.equal(queue.stats().queued, 0);
});

test('retries a failed item and does not lose following items', async () => {
  const seen: number[] = [];
  let firstAttempts = 0;
  const queue = new RetryMessageQueue<number>(async (value) => {
    seen.push(value);
    if (value === 1 && firstAttempts++ === 0) throw new Error('temporary provider failure');
  }, { baseDelayMs: 5, maxDelayMs: 10 });
  queue.enqueue(1);
  queue.enqueue(2);
  await wait(60);
  assert.deepEqual(seen, [1, 1, 2]);
  assert.equal(queue.stats().queued, 0);
  assert.equal(queue.stats().totalRetried, 1);
});

test('rejects new items when bounded capacity is full', async () => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const queue = new RetryMessageQueue<number>(async () => blocked, { maxQueued: 1 });
  assert.equal(queue.enqueue(1), true);
  assert.equal(queue.enqueue(2), false);
  release();
  await wait(20);
  assert.equal(queue.stats().queued, 0);
});
