import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  FaqEntry,
  RaidConfiguration,
  RaidEvent,
  RuleSeverity,
  SupportTicket,
  TicketMessage,
  TicketPanelConfig,
  TicketPriority,
  TicketStatus,
  WelcomeConfiguration,
} from '@league-mod/shared';

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export class CommunityRepository {
  constructor(private readonly db: DatabaseSync) {}

  // --- Welcome Configuration ---
  public getWelcomeConfig(serverId: string): WelcomeConfiguration {
    this.db.prepare('INSERT OR IGNORE INTO welcome_configurations (server_id) VALUES (?)').run(serverId);
    const row = this.db
      .prepare('SELECT * FROM welcome_configurations WHERE server_id = ?')
      .get(serverId) as Record<string, unknown>;

    return {
      serverId: String(row.server_id),
      enabled: Boolean(row.enabled),
      channelId: (row.channel_id as string | null) ?? null,
      messageEn: String(row.message_en),
      messageAr: String(row.message_ar),
      embedTitle: String(row.embed_title ?? 'Welcome to [server]!'),
      embedDescription: String(row.embed_description ?? row.message_ar ?? ''),
      embedColor: String(row.embed_color ?? '#3b82f6'),
      imageUrl: (row.image_url as string | null) ?? null,
      thumbnailUrl: (row.thumbnail_url as string | null) ?? null,
      sendDm: Boolean(row.send_dm),
      autoRoleId: (row.auto_role_id as string | null) ?? null,
      updatedAt: String(row.updated_at),
    };
  }

  public updateWelcomeConfig(
    serverId: string,
    patch: Partial<Omit<WelcomeConfiguration, 'serverId' | 'updatedAt'>>
  ): WelcomeConfiguration {
    const current = this.getWelcomeConfig(serverId);
    const next = { ...current, ...patch };
    this.db
      .prepare(
        `UPDATE welcome_configurations SET
          enabled = ?,
          channel_id = ?,
          message_en = ?,
          message_ar = ?,
          embed_title = ?,
          embed_description = ?,
          embed_color = ?,
          image_url = ?,
          thumbnail_url = ?,
          send_dm = ?,
          auto_role_id = ?,
          updated_at = datetime('now')
         WHERE server_id = ?`
      )
      .run(
        next.enabled ? 1 : 0,
        next.channelId,
        next.messageEn,
        next.messageAr,
        next.embedTitle,
        next.embedDescription,
        next.embedColor,
        next.imageUrl ?? null,
        next.thumbnailUrl ?? null,
        next.sendDm ? 1 : 0,
        next.autoRoleId,
        serverId
      );
    return this.getWelcomeConfig(serverId);
  }

  // --- FAQ Entries ---
  public listFaqs(serverId: string, onlyEnabled = false): FaqEntry[] {
    const sql = onlyEnabled
      ? 'SELECT * FROM faq_entries WHERE server_id = ? AND enabled = 1 ORDER BY created_at DESC'
      : 'SELECT * FROM faq_entries WHERE server_id = ? ORDER BY created_at DESC';
    const rows = this.db.prepare(sql).all(serverId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      serverId: String(r.server_id),
      question: String(r.question),
      answerEn: String(r.answer_en),
      answerAr: String(r.answer_ar ?? ''),
      keywords: parseStringArray(r.keywords_json),
      enabled: Boolean(r.enabled),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public createFaq(
    serverId: string,
    input: {
      question: string;
      answerEn: string;
      answerAr: string;
      keywords: string[];
      enabled: boolean;
    },
    adminId: string | null
  ): FaqEntry {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO faq_entries (id, server_id, question, answer_en, answer_ar, keywords_json, enabled, updated_by_admin_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        serverId,
        input.question,
        input.answerEn,
        input.answerAr,
        JSON.stringify(input.keywords),
        input.enabled ? 1 : 0,
        adminId
      );
    return this.listFaqs(serverId).find((f) => f.id === id)!;
  }

  public updateFaq(
    serverId: string,
    id: string,
    patch: Partial<{
      question: string;
      answerEn: string;
      answerAr: string;
      keywords: string[];
      enabled: boolean;
    }>,
    adminId: string | null
  ): FaqEntry | null {
    const existing = this.listFaqs(serverId).find((f) => f.id === id);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    this.db
      .prepare(
        `UPDATE faq_entries SET
          question = ?,
          answer_en = ?,
          answer_ar = ?,
          keywords_json = ?,
          enabled = ?,
          updated_by_admin_id = ?,
          updated_at = datetime('now')
         WHERE id = ? AND server_id = ?`
      )
      .run(
        next.question,
        next.answerEn,
        next.answerAr,
        JSON.stringify(next.keywords),
        next.enabled ? 1 : 0,
        adminId,
        id,
        serverId
      );
    return this.listFaqs(serverId).find((f) => f.id === id) ?? null;
  }

  public deleteFaq(serverId: string, id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM faq_entries WHERE id = ? AND server_id = ?')
      .run(id, serverId);
    return res.changes > 0;
  }

  // --- Raid Detection & Lockdown ---
  public getRaidConfig(serverId: string): RaidConfiguration {
    this.db.prepare('INSERT OR IGNORE INTO raid_configurations (server_id) VALUES (?)').run(serverId);
    const row = this.db
      .prepare('SELECT * FROM raid_configurations WHERE server_id = ?')
      .get(serverId) as Record<string, unknown>;

    return {
      serverId: String(row.server_id),
      enabled: Boolean(row.enabled),
      joinThreshold: Number(row.join_threshold),
      joinWindowSeconds: Number(row.join_window_seconds),
      activityBurstThreshold: Number(row.activity_burst_threshold),
      alertChannelId: (row.alert_channel_id as string | null) ?? null,
      autoAlertEnabled: Boolean(row.auto_alert_enabled),
      lockdownActive: Boolean(row.lockdown_active),
      lockdownReason: (row.lockdown_reason as string | null) ?? null,
      lockdownStartedAt: (row.lockdown_started_at as string | null) ?? null,
      updatedAt: String(row.updated_at),
    };
  }

  public updateRaidConfig(
    serverId: string,
    patch: Partial<
      Omit<RaidConfiguration, 'serverId' | 'lockdownActive' | 'lockdownReason' | 'lockdownStartedAt' | 'updatedAt'>
    >
  ): RaidConfiguration {
    const current = this.getRaidConfig(serverId);
    const next = { ...current, ...patch };
    this.db
      .prepare(
        `UPDATE raid_configurations SET
          enabled = ?,
          join_threshold = ?,
          join_window_seconds = ?,
          activity_burst_threshold = ?,
          alert_channel_id = ?,
          auto_alert_enabled = ?,
          updated_at = datetime('now')
         WHERE server_id = ?`
      )
      .run(
        next.enabled ? 1 : 0,
        next.joinThreshold,
        next.joinWindowSeconds,
        next.activityBurstThreshold,
        next.alertChannelId,
        next.autoAlertEnabled ? 1 : 0,
        serverId
      );
    return this.getRaidConfig(serverId);
  }

  public setLockdownState(
    serverId: string,
    active: boolean,
    reason: string
  ): RaidConfiguration {
    this.getRaidConfig(serverId);
    this.db
      .prepare(
        `UPDATE raid_configurations SET
          lockdown_active = ?,
          lockdown_reason = ?,
          lockdown_started_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END,
          updated_at = datetime('now')
         WHERE server_id = ?`
      )
      .run(active ? 1 : 0, active ? reason : null, active ? 1 : 0, serverId);

    this.recordRaidEvent({
      serverId,
      eventType: active ? 'LOCKDOWN_ENABLED' : 'LOCKDOWN_DISABLED',
      severity: active ? 'CRITICAL' : 'LOW',
      memberCount: 0,
      windowSeconds: 0,
      details: { reason },
    });

    return this.getRaidConfig(serverId);
  }

  public recordRaidEvent(input: {
    serverId: string;
    eventType: RaidEvent['eventType'];
    severity: RuleSeverity;
    memberCount: number;
    windowSeconds: number;
    details: Record<string, unknown>;
  }): RaidEvent {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO raid_events (id, server_id, event_type, severity, member_count, window_seconds, details_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.serverId,
        input.eventType,
        input.severity,
        input.memberCount,
        input.windowSeconds,
        JSON.stringify(input.details)
      );

    return this.listRaidEvents(input.serverId, 50).find((e) => e.id === id)!;
  }

  public listRaidEvents(serverId: string, limit = 30): RaidEvent[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM raid_events WHERE server_id = ? ORDER BY created_at DESC LIMIT ?'
      )
      .all(serverId, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      serverId: String(r.server_id),
      eventType: r.event_type as RaidEvent['eventType'],
      severity: r.severity as RuleSeverity,
      memberCount: Number(r.member_count),
      windowSeconds: Number(r.window_seconds),
      details: JSON.parse(String(r.details_json || '{}')) as Record<string, unknown>,
      resolvedAt: (r.resolved_at as string | null) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  // --- Support Tickets ---
  public generateNextTicketNumber(serverId: string): string {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM support_tickets WHERE server_id = ?')
      .get(serverId) as { count: number };
    return `TKT-${String(row.count + 1).padStart(4, '0')}`;
  }

  public createTicket(input: {
    serverId: string;
    discordUserId: string;
    discordUsername: string;
    channelId?: string | null;
    subject: string;
    category: string;
    priority: TicketPriority;
    initialMessage: string;
  }): { ticket: SupportTicket; message: TicketMessage } {
    const id = randomUUID();
    const ticketNumber = this.generateNextTicketNumber(input.serverId);
    const msgId = randomUUID();

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO support_tickets (
            id, ticket_number, server_id, discord_user_id, discord_username,
            channel_id, subject, category, status, priority
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`
        )
        .run(
          id,
          ticketNumber,
          input.serverId,
          input.discordUserId,
          input.discordUsername,
          input.channelId ?? null,
          input.subject,
          input.category,
          input.priority
        );

      this.db
        .prepare(
          `INSERT INTO ticket_messages (id, ticket_id, author_type, author_id, author_username, content)
           VALUES (?, ?, 'USER', ?, ?, ?)`
        )
        .run(msgId, id, input.discordUserId, input.discordUsername, input.initialMessage);

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    const detail = this.getTicketDetail(input.serverId, id)!;
    return { ticket: detail.ticket, message: detail.messages[0] };
  }

  public listTickets(serverId: string, status?: string): SupportTicket[] {
    const rows = status
      ? (this.db
          .prepare(
            `SELECT t.*, a.username AS claimed_by_username
             FROM support_tickets t
             LEFT JOIN administrators a ON t.claimed_by_admin_id = a.id
             WHERE t.server_id = ? AND t.status = ?
             ORDER BY t.updated_at DESC`
          )
          .all(serverId, status) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT t.*, a.username AS claimed_by_username
             FROM support_tickets t
             LEFT JOIN administrators a ON t.claimed_by_admin_id = a.id
             WHERE t.server_id = ?
             ORDER BY t.updated_at DESC`
          )
          .all(serverId) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      ticketNumber: String(r.ticket_number),
      serverId: String(r.server_id),
      discordUserId: String(r.discord_user_id),
      discordUsername: String(r.discord_username),
      channelId: (r.channel_id as string | null) ?? null,
      subject: String(r.subject),
      category: String(r.category),
      status: r.status as TicketStatus,
      priority: r.priority as TicketPriority,
      summary: String(r.summary ?? ''),
      suggestedReply: String(r.suggested_reply ?? ''),
      claimedByAdminId: (r.claimed_by_admin_id as string | null) ?? null,
      claimedByUsername: (r.claimed_by_username as string | null) ?? null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      closedAt: (r.closed_at as string | null) ?? null,
    }));
  }

  public getTicketDetail(
    serverId: string,
    ticketId: string
  ): { ticket: SupportTicket; messages: TicketMessage[] } | null {
    const ticket = this.listTickets(serverId).find((t) => t.id === ticketId);
    if (!ticket) return null;

    const msgRows = this.db
      .prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY created_at ASC')
      .all(ticketId) as Array<Record<string, unknown>>;

    return {
      ticket,
      messages: msgRows.map((m) => ({
        id: String(m.id),
        ticketId: String(m.ticket_id),
        authorType: m.author_type as TicketMessage['authorType'],
        authorId: String(m.author_id),
        authorUsername: String(m.author_username),
        content: String(m.content),
        createdAt: String(m.created_at),
      })),
    };
  }

  public addTicketMessage(input: {
    serverId: string;
    ticketId: string;
    authorType: TicketMessage['authorType'];
    authorId: string;
    authorUsername: string;
    content: string;
  }): TicketMessage | null {
    const detail = this.getTicketDetail(input.serverId, input.ticketId);
    if (!detail) return null;

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO ticket_messages (id, ticket_id, author_type, author_id, author_username, content)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.ticketId, input.authorType, input.authorId, input.authorUsername, input.content);

    this.db
      .prepare(`UPDATE support_tickets SET updated_at = datetime('now') WHERE id = ?`)
      .run(input.ticketId);

    const row = this.db
      .prepare('SELECT * FROM ticket_messages WHERE id = ?')
      .get(id) as Record<string, unknown>;

    return {
      id: String(row.id),
      ticketId: String(row.ticket_id),
      authorType: row.author_type as TicketMessage['authorType'],
      authorId: String(row.author_id),
      authorUsername: String(row.author_username),
      content: String(row.content),
      createdAt: String(row.created_at),
    };
  }

  public updateTicket(
    serverId: string,
    ticketId: string,
    patch: {
      status?: TicketStatus;
      priority?: TicketPriority;
      category?: string;
      summary?: string;
      suggestedReply?: string;
      claimedByAdminId?: string | null;
    }
  ): SupportTicket | null {
    const detail = this.getTicketDetail(serverId, ticketId);
    if (!detail) return null;
    const t = detail.ticket;
    const nextStatus = patch.status ?? t.status;

    this.db
      .prepare(
        `UPDATE support_tickets SET
          status = ?,
          priority = ?,
          category = ?,
          summary = ?,
          suggested_reply = ?,
          claimed_by_admin_id = ?,
          closed_at = CASE WHEN ? = 'CLOSED' THEN COALESCE(closed_at, datetime('now')) ELSE NULL END,
          updated_at = datetime('now')
         WHERE id = ? AND server_id = ?`
      )
      .run(
        nextStatus,
        patch.priority ?? t.priority,
        patch.category ?? t.category,
        patch.summary ?? t.summary,
        patch.suggestedReply ?? t.suggestedReply,
        patch.claimedByAdminId !== undefined ? patch.claimedByAdminId : t.claimedByAdminId,
        nextStatus,
        ticketId,
        serverId
      );

    return this.getTicketDetail(serverId, ticketId)?.ticket ?? null;
  }

  public getTicketPanelConfig(serverId: string): TicketPanelConfig {
    this.db.prepare('INSERT OR IGNORE INTO ticket_panel_configs (server_id) VALUES (?)').run(serverId);
    const row = this.db
      .prepare('SELECT * FROM ticket_panel_configs WHERE server_id = ?')
      .get(serverId) as Record<string, unknown>;
    return {
      serverId: String(row.server_id),
      channelId: (row.channel_id as string | null) ?? null,
      messageId: (row.message_id as string | null) ?? null,
      customMessage: (row.custom_message as string | null) ?? null,
      updatedAt: String(row.updated_at),
    };
  }

  public upsertTicketPanelConfig(
    serverId: string,
    patch: { channelId: string | null; messageId: string | null; customMessage: string | null }
  ): TicketPanelConfig {
    this.db
      .prepare(
        `INSERT INTO ticket_panel_configs (server_id, channel_id, message_id, custom_message, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(server_id) DO UPDATE SET
           channel_id = excluded.channel_id,
           message_id = excluded.message_id,
           custom_message = excluded.custom_message,
           updated_at = datetime('now')`
      )
      .run(serverId, patch.channelId, patch.messageId, patch.customMessage);
    return this.getTicketPanelConfig(serverId);
  }

  public findOpenTicketForUser(serverId: string, discordUserId: string): SupportTicket | null {
    const row = this.db
      .prepare(
        `SELECT id FROM support_tickets
         WHERE server_id = ? AND discord_user_id = ? AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING_USER')
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(serverId, discordUserId) as { id: string } | undefined;
    if (!row) return null;
    return this.getTicketDetail(serverId, row.id)?.ticket ?? null;
  }

  public findTicketByChannelId(serverId: string, channelId: string): SupportTicket | null {
    const row = this.db
      .prepare(
        `SELECT id FROM support_tickets
         WHERE server_id = ? AND channel_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(serverId, channelId) as { id: string } | undefined;
    if (!row) return null;
    return this.getTicketDetail(serverId, row.id)?.ticket ?? null;
  }
}
