import assert from 'node:assert/strict';
import test from 'node:test';
import type { Response } from 'express';
import { BotBridgeService, type BotBridgeDeps } from '../services/botBridge.js';

function makeClient() {
  const writes: string[] = [];
  const client = {
    write(value: string) { writes.push(value); return true; },
    end() {},
    on() { return this; },
  } as unknown as Response;
  return { client, writes };
}

test('dashboard SSE events are delivered only to clients for the matching server', () => {
  const deps = {
    botApiSecret: 'test-secret',
  } as unknown as BotBridgeDeps;
  const bridge = new BotBridgeService(deps);
  const alpha = makeClient();
  const beta = makeClient();

  bridge.addSseClient(alpha.client, 'guild-alpha');
  bridge.addSseClient(beta.client, 'guild-beta');

  bridge.broadcastDashboardEvent('bot_status', { serverId: 'guild-alpha', online: true });

  assert.equal(alpha.writes.length, 1);
  assert.match(alpha.writes[0], /guild-alpha/);
  assert.equal(beta.writes.length, 0);

  bridge.broadcastDashboardEvent('bot_status', { online: false });
  assert.equal(alpha.writes.length, 1);
  assert.equal(beta.writes.length, 0);

  bridge.close();
});
