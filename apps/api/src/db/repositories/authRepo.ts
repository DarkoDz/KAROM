import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  Administrator,
  AdminRole,
  AdminUiPreferences,
  AuditLog,
  BotCommandType,
  ServerSummary,
} from '@league-mod/shared';

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function parseUiPreferences(raw: unknown): AdminUiPreferences {
  try {
    const parsed = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : {};
    const allowedColors = ['blue', 'purple', 'red', 'emerald', 'amber', 'cyan', 'custom'];
    const allowedPresets = ['futuristic-dark', 'obsidian', 'midnight', 'blue', 'purple', 'red', 'emerald', 'cyan', 'custom'];
    const allowedAppearances = ['glass', 'solid', 'elevated'];
    const isHex = (v: unknown) => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);
    const numInRange = (v: unknown, min: number, max: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;

    return {
      accentColor: allowedColors.includes(parsed.accentColor) ? parsed.accentColor : 'blue',
      themePreset: allowedPresets.includes(parsed.themePreset) ? parsed.themePreset : 'blue',
      ...(isHex(parsed.primaryColor) ? { primaryColor: parsed.primaryColor } : {}),
      ...(isHex(parsed.secondaryColor) ? { secondaryColor: parsed.secondaryColor } : {}),
      ...(isHex(parsed.backgroundColor) ? { backgroundColor: parsed.backgroundColor } : {}),
      ...(isHex(parsed.cardColor) ? { cardColor: parsed.cardColor } : {}),
      ...(isHex(parsed.borderColor) ? { borderColor: parsed.borderColor } : {}),
      ...(isHex(parsed.textColor) ? { textColor: parsed.textColor } : {}),
      ...(isHex(parsed.iconColor) ? { iconColor: parsed.iconColor } : {}),
      ...(isHex(parsed.gradientColor) ? { gradientColor: parsed.gradientColor } : {}),
      ...(numInRange(parsed.glowIntensity, 0, 100) !== undefined ? { glowIntensity: parsed.glowIntensity } : {}),
      ...(numInRange(parsed.cardRadius, 0, 24) !== undefined ? { cardRadius: parsed.cardRadius } : {}),
      ...(numInRange(parsed.borderRadius, 0, 24) !== undefined ? { borderRadius: parsed.borderRadius } : {}),
      ...(numInRange(parsed.borderThickness, 1, 4) !== undefined ? { borderThickness: parsed.borderThickness } : {}),
      ...(allowedAppearances.includes(parsed.cardAppearance) ? { cardAppearance: parsed.cardAppearance } : {}),
      ...(numInRange(parsed.shadowIntensity, 0, 100) !== undefined ? { shadowIntensity: parsed.shadowIntensity } : {}),
      ...(numInRange(parsed.transparency, 50, 100) !== undefined ? { transparency: parsed.transparency } : {}),
    };
  } catch {
    return { accentColor: 'blue', themePreset: 'blue' };
  }
}

function mapAdminRow(row: Record<string, unknown>): Administrator {
  return {
    id: String(row.id),
    discordUserId: String(row.discord_user_id),
    username: String(row.username),
    displayName: (row.display_name as string | null) ?? null,
    avatarUrl: (row.avatar_url as string | null) ?? null,
    role: row.role as AdminRole,
    isActive: Boolean(row.is_active),
    uiPreferences: parseUiPreferences(row.ui_preferences_json),
    lastLoginAt: (row.last_login_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export class AuthRepository {
  constructor(private readonly db: DatabaseSync) {}

  public findAdminByDiscordId(discordUserId: string): Administrator | null {
    const row = this.db
      .prepare('SELECT * FROM administrators WHERE discord_user_id = ?')
      .get(discordUserId) as Record<string, unknown> | undefined;
    return row ? mapAdminRow(row) : null;
  }

  public findAdminById(id: string): Administrator | null {
    const row = this.db
      .prepare('SELECT * FROM administrators WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapAdminRow(row) : null;
  }

  public updateAdminUiPreferences(adminId: string, prefs: AdminUiPreferences): Administrator | null {
    this.db
      .prepare(
        `UPDATE administrators
         SET ui_preferences_json = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(JSON.stringify(prefs), adminId);
    return this.findAdminById(adminId);
  }

  public listAdmins(): Administrator[] {
    const rows = this.db
      .prepare('SELECT * FROM administrators ORDER BY created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(mapAdminRow);
  }

  public upsertAdmin(input: {
    discordUserId: string;
    username: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    role: AdminRole;
    updateLoginTimestamp?: boolean;
  }): Administrator {
    const existing = this.findAdminByDiscordId(input.discordUserId);
    if (existing) {
      this.db
        .prepare(
          `UPDATE administrators SET
            username = ?,
            display_name = COALESCE(?, display_name),
            avatar_url = COALESCE(?, avatar_url),
            last_login_at = CASE WHEN ? = 1 THEN datetime('now') ELSE last_login_at END,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          input.username,
          input.displayName ?? null,
          input.avatarUrl ?? null,
          input.updateLoginTimestamp ? 1 : 0,
          existing.id
        );
      return this.findAdminById(existing.id)!;
    }

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO administrators (
          id, discord_user_id, username, display_name, avatar_url, role, is_active, last_login_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END)`
      )
      .run(
        id,
        input.discordUserId,
        input.username,
        input.displayName ?? null,
        input.avatarUrl ?? null,
        input.role,
        input.updateLoginTimestamp ? 1 : 0
      );
    return this.findAdminById(id)!;
  }

  public updateAdmin(
    id: string,
    patch: { role?: AdminRole; isActive?: boolean }
  ): Administrator | null {
    const existing = this.findAdminById(id);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE administrators SET
          role = ?,
          is_active = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(
        patch.role ?? existing.role,
        patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        id
      );

    if (patch.isActive === false) {
      this.db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
    }

    return this.findAdminById(id);
  }

  public createSession(
    adminId: string,
    ipAddress: string | null,
    userAgent: string | null,
    ttlHours = 24
  ): { rawToken: string; csrfToken: string; expiresAt: string } {
    const rawToken = randomBytes(32).toString('hex');
    const csrfToken = randomBytes(24).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlHours * 3600_000).toISOString();

    this.db
      .prepare(
        `INSERT INTO sessions (id, token_hash, admin_id, csrf_token, ip_address, user_agent, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(randomUUID(), tokenHash, adminId, csrfToken, ipAddress, userAgent, expiresAt);

    return { rawToken, csrfToken, expiresAt };
  }

  public getSession(rawToken: string): {
    admin: Administrator;
    csrfToken: string;
    expiresAt: string;
  } | null {
    const tokenHash = hashToken(rawToken);
    const row = this.db
      .prepare(
        `SELECT s.csrf_token, s.expires_at, a.*
         FROM sessions s
         JOIN administrators a ON s.admin_id = a.id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!row) return null;
    const expiresAt = String(row.expires_at);
    if (new Date(expiresAt).getTime() <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }

    const admin = mapAdminRow(row);
    if (!admin.isActive) return null;

    return {
      admin,
      csrfToken: String(row.csrf_token),
      expiresAt,
    };
  }

  public deleteSession(rawToken: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
  }

  public writeAuditLog(input: {
    serverId?: string | null;
    adminId?: string | null;
    actorUsername: string;
    actorType: 'ADMIN' | 'BOT' | 'SYSTEM';
    action: string;
    entityType: string;
    entityId?: string | null;
    beforeData?: Record<string, unknown> | null;
    afterData?: Record<string, unknown> | null;
    ipAddress?: string | null;
  }): void {
    this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, server_id, admin_id, actor_username, actor_type, action, entity_type, entity_id,
          before_json, after_json, ip_address
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        randomUUID(),
        input.serverId ?? null,
        input.adminId ?? null,
        input.actorUsername,
        input.actorType,
        input.action,
        input.entityType,
        input.entityId ?? null,
        input.beforeData ? JSON.stringify(input.beforeData) : null,
        input.afterData ? JSON.stringify(input.afterData) : null,
        input.ipAddress ?? null
      );
  }

  public listAuditLogs(serverId: string | null, limit = 100): AuditLog[] {
    const rows = serverId
      ? (this.db
          .prepare(
            `SELECT * FROM audit_logs WHERE server_id = ? OR server_id IS NULL ORDER BY created_at DESC LIMIT ?`
          )
          .all(serverId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      serverId: (r.server_id as string | null) ?? null,
      adminId: (r.admin_id as string | null) ?? null,
      actorUsername: String(r.actor_username),
      actorType: r.actor_type as AuditLog['actorType'],
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: (r.entity_id as string | null) ?? null,
      beforeData: r.before_json ? (JSON.parse(String(r.before_json)) as Record<string, unknown>) : null,
      afterData: r.after_json ? (JSON.parse(String(r.after_json)) as Record<string, unknown>) : null,
      ipAddress: (r.ip_address as string | null) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  public enqueueBotCommand(
    serverId: string,
    commandType: BotCommandType,
    payload: Record<string, unknown>
  ): { id: string; serverId: string; commandType: BotCommandType; payload: Record<string, unknown> } {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO bot_commands (id, server_id, command_type, payload_json, status)
         VALUES (?, ?, ?, ?, 'PENDING')`
      )
      .run(id, serverId, commandType, JSON.stringify(payload));
    return { id, serverId, commandType, payload };
  }

  public listPendingBotCommands(serverId: string): Array<{
    id: string;
    serverId: string;
    commandType: BotCommandType;
    payload: Record<string, unknown>;
  }> {
    // Never automatically replay old stale EXECUTE_ACTION / REVERSE_ACTION commands (>10m old)
    const rows = this.db
      .prepare(
        `SELECT id, server_id, command_type, payload_json FROM bot_commands
         WHERE server_id = ?
           AND status = 'PENDING'
           AND (
             command_type NOT IN ('EXECUTE_ACTION', 'REVERSE_ACTION')
             OR datetime(created_at) >= datetime('now', '-10 minutes')
           )
         ORDER BY created_at ASC LIMIT 25`
      )
      .all(serverId) as Array<{
      id: string;
      server_id: string;
      command_type: BotCommandType;
      payload_json: string;
    }>;

    // Deduplicate redundant SYNC_CONFIG commands so reconnects only trigger one sync
    let seenSync = false;
    const result: Array<{
      id: string;
      serverId: string;
      commandType: BotCommandType;
      payload: Record<string, unknown>;
    }> = [];

    for (const r of rows) {
      if (r.command_type === 'SYNC_CONFIG') {
        if (seenSync) continue;
        seenSync = true;
      }
      result.push({
        id: r.id,
        serverId: r.server_id,
        commandType: r.command_type,
        payload: JSON.parse(r.payload_json) as Record<string, unknown>,
      });
    }

    return result;
  }

  public completeBotCommand(
    commandId: string,
    status: 'COMPLETED' | 'FAILED',
    result?: Record<string, unknown> | null,
    errorMessage?: string | null
  ): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare('SELECT rowid, server_id, command_type FROM bot_commands WHERE id = ?')
        .get(commandId) as { rowid: number; server_id: string; command_type: string } | undefined;

      this.db
        .prepare(
          `UPDATE bot_commands SET
            status = ?,
            result_json = ?,
            error_message = ?,
            completed_at = datetime('now')
           WHERE id = ?`
        )
        .run(status, result ? JSON.stringify(result) : null, errorMessage ?? null, commandId);

      if (status === 'COMPLETED' && row?.command_type === 'SYNC_CONFIG') {
        this.db
          .prepare(
            `UPDATE bot_commands SET
              status = 'COMPLETED',
              result_json = '{"superseded":true}',
              completed_at = datetime('now')
             WHERE server_id = ?
               AND command_type = 'SYNC_CONFIG'
               AND status = 'PENDING'
               AND rowid <= ?
               AND id != ?`
          )
          .run(row.server_id, row.rowid, commandId);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // --- Administrator Punishment Notification Idempotency & Log ---

  public claimAdminPunishmentNotification(params: {
    caseId: string;
    serverId: string;
    targetDiscordUserId: string;
    targetUsername: string;
    roleId: string;
  }): boolean {
    const id = randomUUID();
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO admin_punishment_notifications (
          id, case_id, server_id, target_discord_user_id, target_username, role_id, status
        ) VALUES (?, ?, ?, ?, ?, ?, 'CLAIMED')`
      )
      .run(
        id,
        params.caseId,
        params.serverId,
        params.targetDiscordUserId,
        params.targetUsername,
        params.roleId
      );
    return Number(res.changes ?? 0) > 0;
  }

  public recordAdminPunishmentNotificationResult(params: {
    caseId: string;
    status: 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_RECIPIENTS';
    recipientsCount: number;
    deliveredCount: number;
    errors: Array<{ userId: string; error: string }>;
  }): void {
    this.db
      .prepare(
        `UPDATE admin_punishment_notifications SET
          status = ?,
          recipients_count = ?,
          delivered_count = ?,
          errors_json = ?,
          updated_at = datetime('now')
         WHERE case_id = ?`
      )
      .run(
        params.status,
        params.recipientsCount,
        params.deliveredCount,
        JSON.stringify(params.errors ?? []),
        params.caseId
      );
  }

  public getAdminPunishmentNotification(caseId: string): Record<string, unknown> | null {
    const row = this.db
      .prepare('SELECT * FROM admin_punishment_notifications WHERE case_id = ?')
      .get(caseId) as Record<string, unknown> | undefined;
    return row ?? null;
  }

  // --- Multi-Server RBAC Memberships ---

  public grantServerAccess(adminId: string, serverId: string, role: AdminRole): void {
    this.db
      .prepare(
        `INSERT INTO admin_server_memberships (id, admin_id, server_id, role, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(admin_id, server_id) DO UPDATE SET
           role = excluded.role,
           updated_at = datetime('now')`
      )
      .run(randomUUID(), adminId, serverId, role);
  }

  public getRoleForServer(admin: Administrator, serverId: string): AdminRole | null {
    // Global OWNER has full access across managed servers
    if (admin.role === 'OWNER') return 'OWNER';

    const row = this.db
      .prepare(
        `SELECT role FROM admin_server_memberships WHERE admin_id = ? AND server_id = ?`
      )
      .get(admin.id, serverId) as { role: AdminRole } | undefined;

    if (row) return row.role;

    // Backward-compatible fallback: if admin has zero explicit memberships anywhere yet,
    // honor their global role ONLY on the single primary active server.
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS count FROM admin_server_memberships WHERE admin_id = ?')
      .get(admin.id) as { count: number };

    if (countRow.count === 0) {
      const primary = this.db
        .prepare('SELECT id FROM discord_servers WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1')
        .get() as { id: string } | undefined;
      if (primary && primary.id === serverId) {
        return admin.role;
      }
    }

    return null;
  }

  public listAccessibleServers(admin: Administrator): ServerSummary[] {
    if (admin.role === 'OWNER') {
      const rows = this.db
        .prepare('SELECT id, name, icon_url, is_active FROM discord_servers ORDER BY is_active DESC, created_at ASC')
        .all() as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id),
        name: (r.name as string | null) ?? null,
        iconUrl: (r.icon_url as string | null) ?? null,
        isActive: Boolean(r.is_active),
        userRole: 'OWNER',
      }));
    }

    const rows = this.db
      .prepare(
        `SELECT s.id, s.name, s.icon_url, s.is_active, m.role
         FROM admin_server_memberships m
         JOIN discord_servers s ON m.server_id = s.id
         WHERE m.admin_id = ?
         ORDER BY s.is_active DESC, s.created_at ASC`
      )
      .all(admin.id) as Array<Record<string, unknown>>;

    if (rows.length > 0) {
      return rows.map((r) => ({
        id: String(r.id),
        name: (r.name as string | null) ?? null,
        iconUrl: (r.icon_url as string | null) ?? null,
        isActive: Boolean(r.is_active),
        userRole: r.role as AdminRole,
      }));
    }

    // Legacy fallback to primary server if no explicit memberships exist
    const primary = this.db
      .prepare('SELECT id, name, icon_url, is_active FROM discord_servers WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1')
      .get() as Record<string, unknown> | undefined;

    if (!primary) return [];
    return [
      {
        id: String(primary.id),
        name: (primary.name as string | null) ?? null,
        iconUrl: (primary.icon_url as string | null) ?? null,
        isActive: Boolean(primary.is_active),
        userRole: admin.role,
      },
    ];
  }
}
