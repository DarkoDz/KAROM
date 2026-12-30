import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AiChatMessage,
  AiChatSession,
  AiChatToolCallRecord,
} from '@league-mod/shared';

export class ChatRepository {
  constructor(private readonly db: DatabaseSync) {}

  public createSession(serverId: string, adminId: string, title: string): AiChatSession {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO ai_chat_sessions (id, server_id, admin_id, title) VALUES (?, ?, ?, ?)`
      )
      .run(id, serverId, adminId, title.slice(0, 120));

    return this.getSession(serverId, id)!;
  }

  public listSessions(serverId: string, adminId: string): AiChatSession[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ai_chat_sessions
         WHERE server_id = ? AND admin_id = ?
         ORDER BY updated_at DESC LIMIT 30`
      )
      .all(serverId, adminId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      serverId: String(r.server_id),
      adminId: String(r.admin_id),
      title: String(r.title),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public getSession(serverId: string, sessionId: string): AiChatSession | null {
    const row = this.db
      .prepare('SELECT * FROM ai_chat_sessions WHERE id = ? AND server_id = ?')
      .get(sessionId, serverId) as Record<string, unknown> | undefined;

    if (!row) return null;
    return {
      id: String(row.id),
      serverId: String(row.server_id),
      adminId: String(row.admin_id),
      title: String(row.title),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  public listMessages(serverId: string, sessionId: string): AiChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ai_chat_messages
         WHERE server_id = ? AND session_id = ?
         ORDER BY created_at ASC LIMIT 100`
      )
      .all(serverId, sessionId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      serverId: String(r.server_id),
      role: r.role as 'user' | 'assistant',
      content: String(r.content),
      toolCalls: JSON.parse(String(r.tool_calls_json || '[]')) as AiChatToolCallRecord[],
      createdAt: String(r.created_at),
    }));
  }

  public addMessage(input: {
    sessionId: string;
    serverId: string;
    role: 'user' | 'assistant';
    content: string;
    toolCalls?: AiChatToolCallRecord[];
  }): AiChatMessage {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO ai_chat_messages (id, session_id, server_id, role, content, tool_calls_json)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.sessionId,
        input.serverId,
        input.role,
        input.content,
        JSON.stringify(input.toolCalls ?? [])
      );

    this.db
      .prepare(`UPDATE ai_chat_sessions SET updated_at = datetime('now') WHERE id = ?`)
      .run(input.sessionId);

    const row = this.db
      .prepare('SELECT * FROM ai_chat_messages WHERE id = ?')
      .get(id) as Record<string, unknown>;

    return {
      id: String(row.id),
      sessionId: String(row.session_id),
      serverId: String(row.server_id),
      role: row.role as 'user' | 'assistant',
      content: String(row.content),
      toolCalls: JSON.parse(String(row.tool_calls_json || '[]')) as AiChatToolCallRecord[],
      createdAt: String(row.created_at),
    };
  }
}
