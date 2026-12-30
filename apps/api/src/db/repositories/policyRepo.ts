import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  SEVERE_ACTIONS,
  type EscalationStep,
  type PunishmentPolicy,
} from '@league-mod/shared';

function mapPolicyRow(row: Record<string, unknown>): PunishmentPolicy {
  let steps: EscalationStep[] = [];
  try {
    steps = JSON.parse((row.escalation_steps_json as string) || '[]') as EscalationStep[];
  } catch {
    steps = [];
  }

  return {
    id: String(row.id),
    serverId: String(row.server_id),
    name: String(row.name),
    description: String(row.description ?? ''),
    baseActionType: row.base_action_type as PunishmentPolicy['baseActionType'],
    durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
    deleteMessage: Boolean(row.delete_message),
    notifyUserDm: Boolean(row.notify_user_dm),
    // Severe actions can never be marked auto-executable
    autoExecuteEligible: SEVERE_ACTIONS.has(String(row.base_action_type))
      ? false
      : Boolean(row.auto_execute_eligible),
    escalationEnabled: Boolean(row.escalation_enabled),
    escalationWindowHours: Number(row.escalation_window_hours),
    escalationSteps: steps.sort((a, b) => a.offenseCount - b.offenseCount),
    archivedAt: (row.archived_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export class PolicyRepository {
  constructor(private readonly db: DatabaseSync) {}

  public list(serverId: string, includeArchived = false): PunishmentPolicy[] {
    const sql = includeArchived
      ? 'SELECT * FROM punishment_policies WHERE server_id = ? ORDER BY created_at ASC'
      : 'SELECT * FROM punishment_policies WHERE server_id = ? AND archived_at IS NULL ORDER BY created_at ASC';
    const rows = this.db.prepare(sql).all(serverId) as Array<Record<string, unknown>>;
    return rows.map(mapPolicyRow);
  }

  public getById(id: string): PunishmentPolicy | null {
    const row = this.db
      .prepare('SELECT * FROM punishment_policies WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapPolicyRow(row) : null;
  }

  public create(
    serverId: string,
    input: Omit<PunishmentPolicy, 'id' | 'serverId' | 'archivedAt' | 'createdAt' | 'updatedAt'>
  ): PunishmentPolicy {
    const id = randomUUID();
    const safeAutoEligible = SEVERE_ACTIONS.has(input.baseActionType)
      ? false
      : input.autoExecuteEligible;

    const safeSteps = (input.escalationSteps ?? [])
      .map((s) => ({
        ...s,
        requiresApproval: SEVERE_ACTIONS.has(s.actionType) ? true : s.requiresApproval,
      }))
      .sort((a, b) => a.offenseCount - b.offenseCount);

    this.db
      .prepare(
        `INSERT INTO punishment_policies (
          id, server_id, name, description, base_action_type, duration_minutes,
          delete_message, notify_user_dm, auto_execute_eligible,
          escalation_enabled, escalation_window_hours, escalation_steps_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        serverId,
        input.name,
        input.description,
        input.baseActionType,
        input.durationMinutes,
        input.deleteMessage ? 1 : 0,
        input.notifyUserDm ? 1 : 0,
        safeAutoEligible ? 1 : 0,
        input.escalationEnabled ? 1 : 0,
        input.escalationWindowHours,
        JSON.stringify(safeSteps)
      );

    return this.getById(id)!;
  }

  public update(
    id: string,
    patch: Partial<Omit<PunishmentPolicy, 'id' | 'serverId' | 'archivedAt' | 'createdAt' | 'updatedAt'>>
  ): PunishmentPolicy | null {
    const current = this.getById(id);
    if (!current) return null;

    const next = { ...current, ...patch };
    const safeAutoEligible = SEVERE_ACTIONS.has(next.baseActionType)
      ? false
      : next.autoExecuteEligible;
    const safeSteps = (next.escalationSteps ?? [])
      .map((s) => ({
        ...s,
        requiresApproval: SEVERE_ACTIONS.has(s.actionType) ? true : s.requiresApproval,
      }))
      .sort((a, b) => a.offenseCount - b.offenseCount);

    this.db
      .prepare(
        `UPDATE punishment_policies SET
          name = ?,
          description = ?,
          base_action_type = ?,
          duration_minutes = ?,
          delete_message = ?,
          notify_user_dm = ?,
          auto_execute_eligible = ?,
          escalation_enabled = ?,
          escalation_window_hours = ?,
          escalation_steps_json = ?,
          updated_at = datetime('now')
        WHERE id = ?`
      )
      .run(
        next.name,
        next.description,
        next.baseActionType,
        next.durationMinutes,
        next.deleteMessage ? 1 : 0,
        next.notifyUserDm ? 1 : 0,
        safeAutoEligible ? 1 : 0,
        next.escalationEnabled ? 1 : 0,
        next.escalationWindowHours,
        JSON.stringify(safeSteps),
        id
      );

    return this.getById(id);
  }

  public deleteOrArchive(id: string): { deleted: boolean; archived: boolean } {
    const referencingRules = this.db
      .prepare('SELECT COUNT(*) AS count FROM rules WHERE punishment_policy_id = ? AND archived_at IS NULL')
      .get(id) as { count: number };

    if (referencingRules.count > 0) {
      throw new Error('Cannot delete a punishment policy currently assigned to active rules');
    }

    const anyRules = this.db
      .prepare('SELECT COUNT(*) AS count FROM rules WHERE punishment_policy_id = ?')
      .get(id) as { count: number };

    if (anyRules.count > 0) {
      this.db
        .prepare(`UPDATE punishment_policies SET archived_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
        .run(id);
      return { deleted: false, archived: true };
    }

    const res = this.db.prepare('DELETE FROM punishment_policies WHERE id = ?').run(id);
    return { deleted: res.changes > 0, archived: false };
  }
}
