import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AiFeedback, AiFeedbackStats, FeedbackType } from '@league-mod/shared';

function mapFeedbackRow(row: Record<string, unknown>): AiFeedback {
  return {
    id: String(row.id),
    serverId: String(row.server_id),
    caseId: String(row.case_id),
    caseNumber: (row.case_number as string | undefined) ?? undefined,
    ruleId: (row.rule_id as string | null) ?? null,
    ruleCodeSnapshot: String(row.rule_code_snapshot),
    adminId: (row.admin_id as string | null) ?? null,
    adminUsername: (row.admin_username as string | null) ?? null,
    feedbackType: row.feedback_type as FeedbackType,
    originalAction: String(row.original_action),
    finalAction: String(row.final_action),
    originalConfidence: Number(row.original_confidence),
    aiProvider: String(row.ai_provider),
    aiModel: String(row.ai_model),
    promptVersion: String(row.prompt_version),
    notes: String(row.notes ?? ''),
    useAsGuidance: Boolean(row.use_as_guidance),
    messageExcerpt: String(row.message_excerpt ?? ''),
    createdAt: String(row.created_at),
  };
}

export class FeedbackRepository {
  constructor(private readonly db: DatabaseSync) {}

  public recordFeedback(input: {
    serverId: string;
    caseId: string;
    ruleId: string | null;
    ruleCodeSnapshot: string;
    adminId: string | null;
    feedbackType: FeedbackType;
    originalAction: string;
    finalAction: string;
    originalConfidence: number;
    aiProvider: string;
    aiModel: string;
    promptVersion: string;
    notes?: string;
    useAsGuidance?: boolean;
    messageExcerpt: string;
  }): AiFeedback {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO ai_feedback (
          id, server_id, case_id, rule_id, rule_code_snapshot, admin_id,
          feedback_type, original_action, final_action, original_confidence,
          ai_provider, ai_model, prompt_version, notes, use_as_guidance, message_excerpt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.serverId,
        input.caseId,
        input.ruleId,
        input.ruleCodeSnapshot,
        input.adminId,
        input.feedbackType,
        input.originalAction,
        input.finalAction,
        input.originalConfidence,
        input.aiProvider,
        input.aiModel,
        input.promptVersion,
        input.notes ?? '',
        input.useAsGuidance !== false ? 1 : 0,
        input.messageExcerpt.slice(0, 240)
      );

    return this.getById(id)!;
  }

  public getById(id: string): AiFeedback | null {
    const row = this.db
      .prepare(
        `SELECT f.*, c.case_number, a.username AS admin_username
         FROM ai_feedback f
         LEFT JOIN moderation_cases c ON f.case_id = c.id
         LEFT JOIN administrators a ON f.admin_id = a.id
         WHERE f.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapFeedbackRow(row) : null;
  }

  public list(
    serverId: string,
    options?: { feedbackType?: string; ruleCode?: string; limit?: number }
  ): AiFeedback[] {
    const clauses = ['f.server_id = ?'];
    const params: Array<string | number> = [serverId];

    if (options?.feedbackType) {
      clauses.push('f.feedback_type = ?');
      params.push(options.feedbackType);
    }
    if (options?.ruleCode) {
      clauses.push('f.rule_code_snapshot = ?');
      params.push(options.ruleCode);
    }

    const limit = Math.min(Math.max(options?.limit ?? 100, 1), 300);
    const rows = this.db
      .prepare(
        `SELECT f.*, c.case_number, a.username AS admin_username
         FROM ai_feedback f
         LEFT JOIN moderation_cases c ON f.case_id = c.id
         LEFT JOIN administrators a ON f.admin_id = a.id
         WHERE ${clauses.join(' AND ')}
         ORDER BY f.created_at DESC
         LIMIT ?`
      )
      .all(...params, limit) as Array<Record<string, unknown>>;

    return rows.map(mapFeedbackRow);
  }

  public update(
    serverId: string,
    id: string,
    patch: { useAsGuidance?: boolean; notes?: string }
  ): AiFeedback | null {
    const existing = this.getById(id);
    if (!existing || existing.serverId !== serverId) return null;

    this.db
      .prepare(
        `UPDATE ai_feedback SET
          use_as_guidance = ?,
          notes = ?
         WHERE id = ? AND server_id = ?`
      )
      .run(
        patch.useAsGuidance !== undefined
          ? patch.useAsGuidance
            ? 1
            : 0
          : existing.useAsGuidance
          ? 1
          : 0,
        patch.notes !== undefined ? patch.notes : existing.notes,
        id,
        serverId
      );

    return this.getById(id);
  }

  /**
   * Returns a small, verified set of admin-reviewed feedback items for this server
   * to inject into the AI Moderation Engine prompt as contextual calibration examples.
   * Only returns entries explicitly flagged use_as_guidance = 1.
   */
  public getGuidanceExamplesForServer(
    serverId: string,
    limit = 8
  ): Array<{
    ruleCode: string;
    feedbackType: FeedbackType;
    excerpt: string;
    adminNotes: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT rule_code_snapshot, feedback_type, message_excerpt, notes
         FROM ai_feedback
         WHERE server_id = ?
           AND use_as_guidance = 1
           AND feedback_type IN ('FALSE_POSITIVE', 'REJECTED', 'CONFIRMED_VIOLATION', 'APPROVED', 'OVERRIDDEN')
           AND message_excerpt != ''
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(serverId, limit) as Array<{
      rule_code_snapshot: string;
      feedback_type: FeedbackType;
      message_excerpt: string;
      notes: string;
    }>;

    return rows.map((r) => ({
      ruleCode: r.rule_code_snapshot,
      feedbackType: r.feedback_type,
      excerpt: r.message_excerpt,
      adminNotes: r.notes,
    }));
  }

  public getStats(serverId: string): AiFeedbackStats {
    const totals = this.db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN feedback_type = 'APPROVED' THEN 1 ELSE 0 END) AS approved,
          SUM(CASE WHEN feedback_type = 'REJECTED' THEN 1 ELSE 0 END) AS rejected,
          SUM(CASE WHEN feedback_type = 'OVERRIDDEN' THEN 1 ELSE 0 END) AS overridden,
          SUM(CASE WHEN feedback_type = 'FALSE_POSITIVE' THEN 1 ELSE 0 END) AS falsePos,
          SUM(CASE WHEN feedback_type = 'CONFIRMED_VIOLATION' THEN 1 ELSE 0 END) AS confirmed,
          SUM(CASE WHEN use_as_guidance = 1 THEN 1 ELSE 0 END) AS guidanceCount
         FROM ai_feedback
         WHERE server_id = ?`
      )
      .get(serverId) as Record<string, number | null>;

    const total = totals.total ?? 0;
    const falsePosTotal = (totals.falsePos ?? 0) + (totals.rejected ?? 0);
    const accurateTotal = (totals.approved ?? 0) + (totals.confirmed ?? 0);
    const accuracyEstimate =
      total > 0 ? Number(((accurateTotal / total) * 100).toFixed(1)) : 0;

    const byPromptRows = this.db
      .prepare(
        `SELECT prompt_version, COUNT(*) AS total,
                SUM(CASE WHEN feedback_type IN ('FALSE_POSITIVE', 'REJECTED') THEN 1 ELSE 0 END) AS fp
         FROM ai_feedback
         WHERE server_id = ?
         GROUP BY prompt_version
         ORDER BY prompt_version DESC`
      )
      .all(serverId) as Array<{ prompt_version: string; total: number; fp: number | null }>;

    const byRuleRows = this.db
      .prepare(
        `SELECT rule_code_snapshot, COUNT(*) AS total,
                SUM(CASE WHEN feedback_type IN ('FALSE_POSITIVE', 'REJECTED') THEN 1 ELSE 0 END) AS fp,
                SUM(CASE WHEN feedback_type = 'OVERRIDDEN' THEN 1 ELSE 0 END) AS ov
         FROM ai_feedback
         WHERE server_id = ?
         GROUP BY rule_code_snapshot
         ORDER BY total DESC
         LIMIT 10`
      )
      .all(serverId) as Array<{
      rule_code_snapshot: string;
      total: number;
      fp: number | null;
      ov: number | null;
    }>;

    return {
      totalFeedback: total,
      approvedCount: totals.approved ?? 0,
      rejectedCount: totals.rejected ?? 0,
      overriddenCount: totals.overridden ?? 0,
      falsePositiveCount: falsePosTotal,
      confirmedViolationCount: totals.confirmed ?? 0,
      guidanceEnabledCount: totals.guidanceCount ?? 0,
      accuracyEstimate,
      byPromptVersion: byPromptRows.map((r) => ({
        promptVersion: r.prompt_version,
        total: r.total,
        falsePositives: r.fp ?? 0,
      })),
      byRule: byRuleRows.map((r) => ({
        ruleCode: r.rule_code_snapshot,
        total: r.total,
        falsePositives: r.fp ?? 0,
        overrides: r.ov ?? 0,
      })),
    };
  }
}
