import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest } from '../src/lib/api.js';
import { loadOverviewStatus } from '../src/lib/overviewStatus.js';

test('overview failure returns unknown status', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(null, { status: 503 })
  );
  const result = await loadOverviewStatus(() => apiRequest('/overview'));
  assert.equal(result, null);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('successful overview preserves a confirmed offline status', async () => {
  const result = await loadOverviewStatus(async () => ({
    botStatus: { online: false, latencyMs: null, autoModMode: 'review_required' },
    metrics: { pendingReviews: 2 },
  }));
  assert.equal(result?.online, false);
});
