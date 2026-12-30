interface JoinRecord {
  userId: string;
  timestampMs: number;
}

export class RaidDetectorService {
  private readonly joinsByServer = new Map<string, JoinRecord[]>();
  private readonly lastAlertByServer = new Map<string, number>();

  public recordMemberJoin(params: {
    serverId: string;
    userId: string;
    joinThreshold: number;
    joinWindowSeconds: number;
    nowMs?: number;
  }): { isRaidDetected: boolean; joinCount: number; windowSeconds: number } {
    const nowMs = params.nowMs ?? Date.now();
    const windowMs = Math.max(params.joinWindowSeconds, 5) * 1000;

    const existing = this.joinsByServer.get(params.serverId) ?? [];
    const recent = existing.filter((j) => nowMs - j.timestampMs <= windowMs);
    if (!recent.some((j) => j.userId === params.userId && nowMs - j.timestampMs < 2000)) {
      recent.push({ userId: params.userId, timestampMs: nowMs });
    }
    this.joinsByServer.set(params.serverId, recent);

    const joinCount = recent.length;
    if (joinCount < params.joinThreshold) {
      return {
        isRaidDetected: false,
        joinCount,
        windowSeconds: params.joinWindowSeconds,
      };
    }

    // Cooldown of 60s between repeated raid alert records for the same burst
    const lastAlert = this.lastAlertByServer.get(params.serverId) ?? 0;
    if (nowMs - lastAlert < 60_000) {
      return {
        isRaidDetected: false,
        joinCount,
        windowSeconds: params.joinWindowSeconds,
      };
    }

    this.lastAlertByServer.set(params.serverId, nowMs);
    return {
      isRaidDetected: true,
      joinCount,
      windowSeconds: params.joinWindowSeconds,
    };
  }
}
