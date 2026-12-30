import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  MemberAdminNote,
  MemberIntelligenceProfile,
  MemberUsernameHistoryEntry,
  ModerationCase,
} from '@league-mod/shared';
import { CaseRepository } from './caseRepo.js';

export class MemberRepository {
  private readonly caseRepo: CaseRepository;

  constructor(private readonly db: DatabaseSync) {
    this.caseRepo = new CaseRepository(db);
  }

  public recordUsernameIfChanged(
    serverId: string,
    discordUserId: string,
    username: string,
    displayName: string | null
  ): void {
    const latest = this.db
      .prepare(
        `SELECT username, display_name FROM member_username_history
         WHERE server_id = ? AND discord_user_id = ?
         ORDER BY observed_at DESC LIMIT 1`
      )
      .get(serverId, discordUserId) as { username: string; display_name: string | null } | undefined;

    if (
      !latest ||
      latest.username !== username ||
      (displayName && latest.display_name !== displayName)
    ) {
      this.db
        .prepare(
          `INSERT INTO member_username_history (id, server_id, discord_user_id, username, display_name)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(randomUUID(), serverId, discordUserId, username, displayName);
    }
  }

  public upsertMemberSeen(input: {
    serverId: string;
    discordUserId: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  }): void {
    const pk = `${input.serverId}:${input.discordUserId}`;
    this.db
      .prepare(
        `INSERT INTO discord_users (id, server_id, discord_user_id, username, display_name, avatar_url, total_messages, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'))
         ON CONFLICT(server_id, discord_user_id) DO UPDATE SET
           username = excluded.username,
           display_name = COALESCE(excluded.display_name, discord_users.display_name),
           avatar_url = COALESCE(excluded.avatar_url, discord_users.avatar_url),
           last_seen_at = datetime('now')`
      )
      .run(pk, input.serverId, input.discordUserId, input.username, input.displayName, input.avatarUrl);

    this.recordUsernameIfChanged(
      input.serverId,
      input.discordUserId,
      input.username,
      input.displayName
    );
  }

  public listMembers(
    serverId: string,
    search?: string,
    limit = 60
  ): Array<{
    discordUserId: string;
    username: string;
    displayName: string | null;
    totalMessages: number;
    totalViolations: number;
    totalTimeouts: number;
    activeTimeoutUntil: string | null;
    lastSeenAt: string;
  }> {
    const clauses = ['server_id = ?'];
    const params: Array<string | number> = [serverId];

    if (search && search.trim()) {
      clauses.push('(username LIKE ? OR discord_user_id = ? OR display_name LIKE ?)');
      params.push(`%${search.trim()}%`, search.trim(), `%${search.trim()}%`);
    }

    const rows = this.db
      .prepare(
        `SELECT discord_user_id, username, display_name, total_messages, total_violations,
                total_timeouts, active_timeout_until, last_seen_at
         FROM discord_users
         WHERE ${clauses.join(' AND ')}
         ORDER BY total_violations DESC, last_seen_at DESC
         LIMIT ?`
      )
      .all(...params, Math.min(Math.max(limit, 1), 200)) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      discordUserId: String(r.discord_user_id),
      username: String(r.username),
      displayName: (r.display_name as string | null) ?? null,
      totalMessages: Number(r.total_messages),
      totalViolations: Number(r.total_violations),
      totalTimeouts: Number(r.total_timeouts),
      activeTimeoutUntil: (r.active_timeout_until as string | null) ?? null,
      lastSeenAt: String(r.last_seen_at),
    }));
  }

  public addNote(
    serverId: string,
    discordUserId: string,
    adminId: string,
    adminUsername: string,
    note: string
  ): MemberAdminNote {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO member_admin_notes (id, server_id, discord_user_id, admin_id, admin_username, note)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, serverId, discordUserId, adminId, adminUsername, note);

    const row = this.db
      .prepare('SELECT * FROM member_admin_notes WHERE id = ?')
      .get(id) as Record<string, unknown>;

    return {
      id: String(row.id),
      serverId: String(row.server_id),
      discordUserId: String(row.discord_user_id),
      adminId: String(row.admin_id),
      adminUsername: String(row.admin_username),
      note: String(row.note),
      createdAt: String(row.created_at),
    };
  }

  public getMemberProfile(
    serverId: string,
    discordUserId: string
  ): MemberIntelligenceProfile | null {
    const userRow = this.db
      .prepare(
        `SELECT * FROM discord_users WHERE server_id = ? AND discord_user_id = ?`
      )
      .get(serverId, discordUserId) as Record<string, unknown> | undefined;

    if (!userRow) return null;

    const historyRows = this.db
      .prepare(
        `SELECT id, username, display_name, observed_at FROM member_username_history
         WHERE server_id = ? AND discord_user_id = ?
         ORDER BY observed_at DESC LIMIT 25`
      )
      .all(serverId, discordUserId) as Array<Record<string, unknown>>;

    const usernameHistory: MemberUsernameHistoryEntry[] = historyRows.map((h) => ({
      id: String(h.id),
      username: String(h.username),
      displayName: (h.display_name as string | null) ?? null,
      observedAt: String(h.observed_at),
    }));

    const noteRows = this.db
      .prepare(
        `SELECT * FROM member_admin_notes
         WHERE server_id = ? AND discord_user_id = ?
         ORDER BY created_at DESC LIMIT 50`
      )
      .all(serverId, discordUserId) as Array<Record<string, unknown>>;

    const adminNotes: MemberAdminNote[] = noteRows.map((n) => ({
      id: String(n.id),
      serverId: String(n.server_id),
      discordUserId: String(n.discord_user_id),
      adminId: String(n.admin_id),
      adminUsername: String(n.admin_username),
      note: String(n.note),
      createdAt: String(n.created_at),
    }));

    const caseList = this.caseRepo.listCases(serverId, {
      user: discordUserId,
      limit: 50,
      offset: 0,
    });
    const recentCases: ModerationCase[] = caseList.cases.filter(
      (c) => c.discordUserId === discordUserId
    );

    const confirmedViolations = recentCases.filter(
      (c) => c.status === 'AUTO_EXECUTED' || c.status === 'APPROVED'
    ).length;
    const pendingCases = recentCases.filter((c) => c.status === 'PENDING_REVIEW').length;
    const falsePositiveCount = recentCases.filter(
      (c) => c.status === 'REJECTED' || c.status === 'REVERSED'
    ).length;
    const warningCount = recentCases.filter(
      (c) =>
        (c.status === 'AUTO_EXECUTED' || c.status === 'APPROVED') &&
        c.recommendedAction === 'WARNING'
    ).length;

    const factualSummary = buildFactualMemberSummary({
      username: String(userRow.username),
      totalMessages: Number(userRow.total_messages),
      confirmedViolations,
      pendingCases,
      falsePositiveCount,
      warningCount,
      totalTimeouts: Number(userRow.total_timeouts),
    });

    return {
      serverId,
      discordUserId,
      username: String(userRow.username),
      displayName: (userRow.display_name as string | null) ?? null,
      avatarUrl: (userRow.avatar_url as string | null) ?? null,
      totalMessages: Number(userRow.total_messages),
      totalViolations: Number(userRow.total_violations),
      confirmedViolations,
      pendingCases,
      falsePositiveCount,
      warningCount,
      totalTimeouts: Number(userRow.total_timeouts),
      activeTimeoutUntil: (userRow.active_timeout_until as string | null) ?? null,
      firstSeenAt: String(userRow.first_seen_at),
      lastSeenAt: String(userRow.last_seen_at),
      usernameHistory,
      recentCases,
      adminNotes,
      factualSummary,
    };
  }
}

export function buildFactualMemberSummary(stats: {
  username: string;
  totalMessages: number;
  confirmedViolations: number;
  pendingCases: number;
  falsePositiveCount: number;
  warningCount: number;
  totalTimeouts: number;
}): string {
  const parts = [
    `${stats.username} has ${stats.totalMessages} monitored messages recorded.`,
    `Confirmed rule violations: ${stats.confirmedViolations} (${stats.warningCount} warnings, ${stats.totalTimeouts} timeouts).`,
  ];
  if (stats.pendingCases > 0) {
    parts.push(`${stats.pendingCases} unconfirmed case(s) are awaiting administrator review.`);
  }
  if (stats.falsePositiveCount > 0) {
    parts.push(
      `${stats.falsePositiveCount} flagged case(s) were rejected as false positives or reversed.`
    );
  }
  if (stats.confirmedViolations === 0 && stats.pendingCases === 0) {
    parts.push('No confirmed misconduct is on record.');
  }
  return parts.join(' ');
}
