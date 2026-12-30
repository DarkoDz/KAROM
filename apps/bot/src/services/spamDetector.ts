import { computeTextSimilarity, type SpamSignals } from '@league-mod/shared';

interface UserMsgRecord {
  content: string;
  timestampMs: number;
}

const INVITE_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/[A-Za-z0-9-]+/gi;
const URL_REGEX = /https?:\/\/[^\s<>]+/gi;

export class SpamDetector {
  private readonly history = new Map<string, UserMsgRecord[]>();
  private readonly crossUserHistory = new Map<string, Array<{ userId: string; content: string; timestampMs: number }>>();
  private readonly idleMs = 15 * 60_000;
  private readonly maxStoredContentLength = 500;

  private store<T>(map: Map<string, T[]>, key: string, value: T[], max: number): void {
    map.delete(key);
    map.set(key, value);
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }

  public prune(now = Date.now()): void {
    for (const [key, entries] of this.history) {
      if (!entries.length || now - entries[entries.length - 1].timestampMs >= this.idleMs) this.history.delete(key);
    }
    for (const [key, entries] of this.crossUserHistory) {
      if (!entries.length || now - entries[entries.length - 1].timestampMs >= this.idleMs) this.crossUserHistory.delete(key);
    }
  }

  public sizes(): { users: number; servers: number } {
    return { users: this.history.size, servers: this.crossUserHistory.size };
  }

  public inspect(params: {
    serverId: string;
    userId: string;
    content: string;
    mentionCount: number;
    containsEveryoneOrHere: boolean;
    burstThreshold: number;
    windowSeconds: number;
    duplicateThreshold: number;
    nowMs?: number;
  }): SpamSignals {
    const nowMs = params.nowMs ?? Date.now();
    const key = `${params.serverId}:${params.userId}`;
    const windowMs = Math.max(params.windowSeconds, 2) * 1000;
    const duplicateLookbackMs = Math.max(windowMs * 3, 60_000);

    const boundedContent = params.content.slice(0, this.maxStoredContentLength);
    const existing = this.history.get(key) ?? [];
    const recentForDuplicates = existing.filter((r) => nowMs - r.timestampMs <= duplicateLookbackMs);
    recentForDuplicates.push({ content: boundedContent, timestampMs: nowMs });
    if (recentForDuplicates.length > 25) {
      recentForDuplicates.splice(0, recentForDuplicates.length - 25);
    }
    this.store(this.history, key, recentForDuplicates, 5000);

    const burstCount = recentForDuplicates.filter((r) => nowMs - r.timestampMs <= windowMs).length;

    let duplicateCount = 0;
    if (boundedContent.trim().length > 0) {
      for (const item of recentForDuplicates) {
        if (computeTextSimilarity(item.content, boundedContent) >= 0.85) {
          duplicateCount++;
        }
      }
    }

    const inviteMatches = params.content.match(INVITE_REGEX) ?? [];
    const urlMatches = params.content.match(URL_REGEX) ?? [];

    // Coordinated spam across multiple distinct users sending similar content quickly
    let coordinatedDistinctUsers = 1;
    const trimmed = boundedContent.trim();
    if (trimmed.length >= 10) {
      const serverHist = (this.crossUserHistory.get(params.serverId) ?? []).filter(
        (r) => nowMs - r.timestampMs <= 30_000
      );
      serverHist.push({ userId: params.userId, content: trimmed, timestampMs: nowMs });
      if (serverHist.length > 60) {
        serverHist.splice(0, serverHist.length - 60);
      }
      this.store(this.crossUserHistory, params.serverId, serverHist, 500);

      const matchingUsers = new Set<string>();
      for (const rec of serverHist) {
        if (computeTextSimilarity(rec.content, trimmed) >= 0.85) {
          matchingUsers.add(rec.userId);
        }
      }
      coordinatedDistinctUsers = matchingUsers.size;
    }

    const reasons: string[] = [];
    if (burstCount >= params.burstThreshold) {
      reasons.push(`burst_messages:${burstCount}_in_${params.windowSeconds}s`);
    }
    if (duplicateCount >= params.duplicateThreshold) {
      reasons.push(`repeated_similar_messages:${duplicateCount}`);
    }
    if (coordinatedDistinctUsers >= 3) {
      reasons.push(`coordinated_spam_across_users:${coordinatedDistinctUsers}`);
    }
    if (params.containsEveryoneOrHere) {
      reasons.push('mass_everyone_or_here_mention');
    }
    if (params.mentionCount >= 5) {
      reasons.push(`excessive_mentions:${params.mentionCount}`);
    }
    if (inviteMatches.length > 0) {
      reasons.push(`discord_invite_links:${inviteMatches.length}`);
    }

    return {
      burstCount,
      burstWindowSeconds: params.windowSeconds,
      duplicateCount,
      mentionCount: params.mentionCount,
      containsEveryoneOrHere: params.containsEveryoneOrHere,
      inviteLinkCount: inviteMatches.length,
      urlCount: urlMatches.length,
      isSuspiciousSpam: reasons.length > 0,
      reasons,
    };
  }
}
