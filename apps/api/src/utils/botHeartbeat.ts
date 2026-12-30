import type { BotConnectionState } from '@league-mod/shared';

export const BOT_HEARTBEAT_TTL_MS = 45_000;
export const BOT_RECONNECTING_TTL_MS = 90_000;

export function parseSqliteOrIsoTimestamp(timestamp: string | null | undefined): number | null {
  if (!timestamp) return null;
  // SQLite datetime('now') is UTC and omits the timezone suffix.
  const utc = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(timestamp)
    ? timestamp.replace(' ', 'T') + 'Z'
    : timestamp;
  const time = Date.parse(utc);
  return Number.isFinite(time) ? time : null;
}

export function isBotHeartbeatFresh(timestamp: string | null | undefined, now = Date.now()): boolean {
  const time = parseSqliteOrIsoTimestamp(timestamp);
  if (time === null) return false;
  const age = now - time;
  return age >= 0 && age <= BOT_HEARTBEAT_TTL_MS;
}

export function resolveBotConnectionStatus(
  input: {
    botOnline: boolean;
    connectionState?: BotConnectionState | string | null;
    lastHeartbeatAt: string | null | undefined;
    disconnectReason?: string | null;
  },
  now = Date.now()
): {
  state: BotConnectionState;
  online: boolean;
  disconnectReason: string | null;
} {
  const hbTime = parseSqliteOrIsoTimestamp(input.lastHeartbeatAt);
  if (hbTime === null) {
    return {
      state: 'unknown',
      online: false,
      disconnectReason: input.disconnectReason ?? null,
    };
  }

  const age = now - hbTime;
  if (input.connectionState === 'reconnecting' && age >= 0 && age <= BOT_RECONNECTING_TTL_MS) {
    return {
      state: 'reconnecting',
      online: false,
      disconnectReason: input.disconnectReason ?? 'Reconnecting to Discord Gateway',
    };
  }

  if (input.botOnline && age >= 0 && age <= BOT_HEARTBEAT_TTL_MS) {
    return {
      state: 'online',
      online: true,
      disconnectReason: null,
    };
  }

  return {
    state: 'offline',
    online: false,
    disconnectReason: input.disconnectReason ?? 'Heartbeat expired (>45s without heartbeat)',
  };
}
