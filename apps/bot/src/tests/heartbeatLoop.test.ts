import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeartbeatLoop, stopBotTimers } from '../services/heartbeatLoop.js';
import { BackendApiClient, createCommandOnce, createNonActionCommandRunner } from '../services/apiClient.js';

test('heartbeat ticks do not overlap and resume after failure', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let rejectFirst!: (err: Error) => void;
  let calls = 0;
  const run = t.mock.fn(async () => {
    if (++calls === 1) {
      await new Promise<void>((_resolve, reject) => { rejectFirst = reject; });
    }
  });
  const errors = t.mock.fn();
  const loop = createHeartbeatLoop(run, errors);
  loop.start();
  loop.start();
  t.mock.timers.tick(45_000);
  assert.equal(run.mock.callCount(), 1);
  rejectFirst(new Error('offline'));
  await Promise.resolve();
  await Promise.resolve();
  t.mock.timers.tick(15_000);
  assert.equal(run.mock.callCount(), 2);
  assert.equal(errors.mock.callCount(), 1);
  loop.stop();
});

test('shutdown clears both timers and aborts in-flight heartbeat', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let signal: AbortSignal | undefined;
  const run = t.mock.fn(async (_metadata: boolean, current: AbortSignal) => {
    signal = current;
    await new Promise<void>((resolve) => current.addEventListener('abort', () => resolve(), { once: true }));
  });
  const monitor = t.mock.fn();
  const monitorTimer = setInterval(monitor, 60_000);
  const loop = createHeartbeatLoop(run, () => {});
  loop.start();
  stopBotTimers(loop, monitorTimer);
  assert.equal(signal?.aborted, true);
  await Promise.resolve();
  t.mock.timers.tick(120_000);
  assert.equal(run.mock.callCount(), 1);
  assert.equal(monitor.mock.callCount(), 0);
});

test('heartbeat request aborts after its timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })
  );
  const client = new BackendApiClient('http://example.invalid', 'ws://example.invalid', 'test', async () => {});
  const request = client.sendHeartbeat({
    serverId: 's', botOnline: true, botLatencyMs: null, botUsername: null, guildName: null,
  });
  const rejected = assert.rejects(request, /aborted/);
  t.mock.timers.tick(10_000);
  await rejected;
});

test('heartbeat continues ticking while a slow non-blocking command runs and deduplicates by id', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const once = createCommandOnce();
  let releaseSlow!: () => void;
  let slowExecutions = 0;

  const dispatchNonBlocking = (cmdId: string) => {
    void once(cmdId, async () => {
      slowExecutions++;
      await new Promise<void>((resolve) => {
        releaseSlow = resolve;
      });
    });
  };

  let ticks = 0;
  const loop = createHeartbeatLoop(async () => {
    ticks++;
    dispatchNonBlocking('slow-cmd-1');
  }, () => {});

  loop.start();
  await Promise.resolve();
  t.mock.timers.tick(15_000);
  await Promise.resolve();
  t.mock.timers.tick(15_000);
  await Promise.resolve();

  assert.equal(ticks, 3);
  assert.equal(slowExecutions, 1);

  releaseSlow();
  await Promise.resolve();
  loop.stop();
});

test('BackendApiClient reconnect backoff schedules and cleans up timer on close', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const client = new BackendApiClient('http://example.invalid', 'ws://example.invalid', 'test', async () => {});
  const internal = client as unknown as {
    scheduleReconnect: (serverId: string) => void;
    reconnectAttempts: number;
    reconnectTimer: NodeJS.Timeout | null;
  };
  internal.scheduleReconnect('srv-1');
  assert.equal(internal.reconnectAttempts, 1);
  assert.ok(internal.reconnectTimer);
  // Second call while timer pending does not create concurrent timer
  internal.scheduleReconnect('srv-1');
  assert.equal(internal.reconnectAttempts, 1);
  client.close();
  assert.equal(internal.reconnectTimer, null);
});

test('non-action command runner caps concurrency at 32, leaves excess unexecuted, and releases on failure', async () => {
  const runner = createNonActionCommandRunner(32);
  const releases: Array<() => void> = [];
  let executed = 0;

  for (let i = 0; i < 32; i++) {
    void runner(`cmd-${i}`, () => {
      executed++;
      return new Promise<void>((resolve) => releases.push(resolve));
    });
  }
  assert.equal(runner.inFlightCount(), 32);

  // Duplicate in-flight id and 33rd command are skipped (remain PENDING)
  await runner('cmd-0', async () => { executed++; });
  await runner('cmd-32', async () => { executed++; });
  assert.equal(executed, 32);

  // Release all 32; cmd-32 can now run, and a failing task still releases inFlight
  for (const rel of releases) rel();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(runner.inFlightCount(), 0);

  await assert.rejects(
    runner('cmd-fail', async () => { throw new Error('boom'); }),
    /boom/
  );
  assert.equal(runner.inFlightCount(), 0);

  await runner('cmd-32', async () => { executed++; });
  assert.equal(executed, 33);
});
