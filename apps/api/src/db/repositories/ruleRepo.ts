import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  OFFICIAL_LEAGUE_RULES,
  type PunishmentPolicy,
  type ReferencePunishmentTier,
  type Rule,
} from '@league-mod/shared';
import { PolicyRepository } from './policyRepo.js';

function parseStringList(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function parseReferencePunishments(raw: unknown): ReferencePunishmentTier[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReferencePunishmentTier[]) : [];
  } catch {
    return [];
  }
}

function mapRuleRow(row: Record<string, unknown>, policy?: PunishmentPolicy): Rule {
  return {
    id: String(row.id),
    serverId: String(row.server_id),
    ruleCode: String(row.rule_code),
    name: String(row.name),
    nameAr: String(row.name_ar ?? ''),
    description: String(row.description),
    descriptionAr: String(row.description_ar ?? ''),
    category: String(row.category),
    examplesViolation: parseStringList(row.examples_violation_json),
    examplesNonViolation: parseStringList(row.examples_non_violation_json),
    referencePunishments: parseReferencePunishments(row.reference_punishments_json),
    sortOrder: Number(row.sort_order ?? 0),
    isOfficialDefault: Boolean(row.is_official_default),
    enabled: Boolean(row.enabled),
    severity: row.severity as Rule['severity'],
    punishmentPolicyId: String(row.punishment_policy_id),
    aiInstructions: String(row.ai_instructions ?? ''),
    requireHumanReview: Boolean(row.require_human_review),
    version: Number(row.version),
    archivedAt: (row.archived_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    punishmentPolicy: policy,
  };
}

export class RuleRepository {
  private readonly policyRepo: PolicyRepository;

  constructor(private readonly db: DatabaseSync) {
    this.policyRepo = new PolicyRepository(db);
  }

  public list(serverId: string, options?: { onlyEnabled?: boolean; includeArchived?: boolean }): Rule[] {
    const clauses = ['server_id = ?'];
    const params: Array<string | number> = [serverId];

    if (!options?.includeArchived) {
      clauses.push('archived_at IS NULL');
    }
    if (options?.onlyEnabled) {
      clauses.push('enabled = 1');
    }

    const rows = this.db
      .prepare(`SELECT * FROM rules WHERE ${clauses.join(' AND ')} ORDER BY sort_order ASC, rule_code ASC`)
      .all(...params) as Array<Record<string, unknown>>;

    const policies = this.policyRepo.list(serverId, true);
    const policyMap = new Map(policies.map((p) => [p.id, p]));

    return rows.map((r) => mapRuleRow(r, policyMap.get(String(r.punishment_policy_id))));
  }

  public getById(id: string): Rule | null {
    const row = this.db
      .prepare('SELECT * FROM rules WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const policy = this.policyRepo.getById(String(row.punishment_policy_id)) ?? undefined;
    return mapRuleRow(row, policy);
  }

  public create(
    serverId: string,
    input: {
      ruleCode: string;
      name: string;
      nameAr?: string;
      description: string;
      descriptionAr?: string;
      category: string;
      examplesViolation: string[];
      examplesNonViolation: string[];
      referencePunishments?: ReferencePunishmentTier[];
      sortOrder?: number;
      isOfficialDefault?: boolean;
      enabled: boolean;
      severity: Rule['severity'];
      punishmentPolicyId: string;
      aiInstructions: string;
      requireHumanReview: boolean;
    },
    adminId?: string | null
  ): Rule {
    const policy = this.policyRepo.getById(input.punishmentPolicyId);
    if (!policy || policy.serverId !== serverId || policy.archivedAt) {
      throw new Error('Selected punishment policy does not exist for this server');
    }

    const id = randomUUID();
    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `INSERT INTO rules (
            id, server_id, rule_code, name, name_ar, description, description_ar, category,
            examples_violation_json, examples_non_violation_json, reference_punishments_json,
            sort_order, is_official_default, enabled, severity, punishment_policy_id,
            ai_instructions, require_human_review, version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          id,
          serverId,
          input.ruleCode,
          input.name,
          input.nameAr ?? '',
          input.description,
          input.descriptionAr ?? '',
          input.category,
          JSON.stringify(input.examplesViolation),
          JSON.stringify(input.examplesNonViolation),
          JSON.stringify(input.referencePunishments ?? []),
          input.sortOrder ?? 0,
          input.isOfficialDefault ? 1 : 0,
          input.enabled ? 1 : 0,
          input.severity,
          input.punishmentPolicyId,
          input.aiInstructions,
          input.requireHumanReview ? 1 : 0
        );

      const created = this.getById(id)!;
      this.db
        .prepare(
          `INSERT INTO rule_versions (id, rule_id, server_id, version, rule_code, snapshot_json, edited_by_admin_id)
           VALUES (?, ?, ?, 1, ?, ?, ?)`
        )
        .run(randomUUID(), id, serverId, created.ruleCode, JSON.stringify(created), adminId ?? null);

      this.db.exec('COMMIT;');
      return created;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public update(
    id: string,
    patch: Partial<{
      ruleCode: string;
      name: string;
      nameAr: string;
      description: string;
      descriptionAr: string;
      category: string;
      examplesViolation: string[];
      examplesNonViolation: string[];
      referencePunishments: ReferencePunishmentTier[];
      sortOrder: number;
      enabled: boolean;
      severity: Rule['severity'];
      punishmentPolicyId: string;
      aiInstructions: string;
      requireHumanReview: boolean;
    }>,
    adminId?: string | null
  ): Rule | null {
    const current = this.getById(id);
    if (!current || current.archivedAt) return null;

    if (patch.punishmentPolicyId) {
      const policy = this.policyRepo.getById(patch.punishmentPolicyId);
      if (!policy || policy.serverId !== current.serverId || policy.archivedAt) {
        throw new Error('Selected punishment policy does not exist for this server');
      }
    }

    const next = { ...current, ...patch };
    const nextVersion = current.version + 1;

    this.db.exec('BEGIN;');
    try {
      this.db
        .prepare(
          `UPDATE rules SET
            rule_code = ?,
            name = ?,
            name_ar = ?,
            description = ?,
            description_ar = ?,
            category = ?,
            examples_violation_json = ?,
            examples_non_violation_json = ?,
            reference_punishments_json = ?,
            sort_order = ?,
            enabled = ?,
            severity = ?,
            punishment_policy_id = ?,
            ai_instructions = ?,
            require_human_review = ?,
            version = ?,
            updated_at = datetime('now')
          WHERE id = ?`
        )
        .run(
          next.ruleCode,
          next.name,
          next.nameAr,
          next.description,
          next.descriptionAr,
          next.category,
          JSON.stringify(next.examplesViolation),
          JSON.stringify(next.examplesNonViolation),
          JSON.stringify(next.referencePunishments),
          next.sortOrder,
          next.enabled ? 1 : 0,
          next.severity,
          next.punishmentPolicyId,
          next.aiInstructions,
          next.requireHumanReview ? 1 : 0,
          nextVersion,
          id
        );

      const updated = this.getById(id)!;
      this.db
        .prepare(
          `INSERT INTO rule_versions (id, rule_id, server_id, version, rule_code, snapshot_json, edited_by_admin_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          randomUUID(),
          id,
          current.serverId,
          nextVersion,
          updated.ruleCode,
          JSON.stringify(updated),
          adminId ?? null
        );

      this.db.exec('COMMIT;');
      return updated;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public getVersions(ruleId: string): Array<{ version: number; createdAt: string; snapshot: Rule }> {
    const rows = this.db
      .prepare('SELECT version, created_at, snapshot_json FROM rule_versions WHERE rule_id = ? ORDER BY version DESC')
      .all(ruleId) as Array<{ version: number; created_at: string; snapshot_json: string }>;

    return rows.map((r) => ({
      version: r.version,
      createdAt: r.created_at,
      snapshot: JSON.parse(r.snapshot_json) as Rule,
    }));
  }

  public deleteOrArchive(id: string): boolean {
    const current = this.getById(id);
    if (!current) return false;

    const caseRefs = this.db
      .prepare('SELECT COUNT(*) AS count FROM moderation_cases WHERE rule_id = ?')
      .get(id) as { count: number };

    if (caseRefs.count > 0) {
      // Soft archive to keep relational link while disabling and preserving case history
      this.db
        .prepare(
          `UPDATE rules SET
            enabled = 0,
            archived_at = datetime('now'),
            rule_code = rule_code || '_ARCH_' || substr(id, 1, 6),
            updated_at = datetime('now')
          WHERE id = ?`
        )
        .run(id);
      return true;
    }

    const res = this.db.prepare('DELETE FROM rules WHERE id = ?').run(id);
    return res.changes > 0;
  }

  public reorder(serverId: string, orderedIds: string[]): Rule[] {
    this.db.exec('BEGIN;');
    try {
      const stmt = this.db.prepare(
        `UPDATE rules SET sort_order = ?, updated_at = datetime('now') WHERE id = ? AND server_id = ?`
      );
      orderedIds.forEach((id, index) => {
        stmt.run(index + 1, id, serverId);
      });
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
    return this.list(serverId);
  }

  /**
   * Restores or seeds all 14 official league rules cleanly.
   * Uses advisory-only human-review policies so no automatic punishments are triggered.
   * Preserves existing historical cases and existing custom rules.
   */
  public restoreOfficialRules(serverId: string, adminId?: string | null): Rule[] {
    let policies = this.policyRepo.list(serverId, false);
    let advisoryPolicy = policies.find((p) => !p.autoExecuteEligible);

    if (!advisoryPolicy) {
      advisoryPolicy = this.policyRepo.create(serverId, {
        name: 'Advisory Staff Review Policy',
        description:
          'Reference guidance only. Violations are queued strictly for human administration review and approval.',
        baseActionType: 'TIMEOUT',
        durationMinutes: 10,
        deleteMessage: false,
        notifyUserDm: true,
        autoExecuteEligible: false,
        escalationEnabled: false,
        escalationWindowHours: 168,
        escalationSteps: [],
      });
    }

    const existingRules = this.list(serverId, { includeArchived: false });
    const byCode = new Map(existingRules.map((r) => [r.ruleCode.toUpperCase(), r]));

    for (const def of OFFICIAL_LEAGUE_RULES) {
      const existing = byCode.get(def.ruleCode.toUpperCase());
      const defaultRef = def.referencePunishments[0];

      if (existing) {
        this.update(
          existing.id,
          {
            name: def.name,
            nameAr: def.nameAr,
            description: def.description,
            descriptionAr: def.descriptionAr,
            category: def.category,
            examplesViolation: def.examplesViolation,
            examplesNonViolation: def.examplesNonViolation,
            referencePunishments: def.referencePunishments,
            sortOrder: def.sortOrder,
            enabled: true,
            severity: def.severity,
            aiInstructions: def.aiInstructions,
            requireHumanReview: true,
          },
          adminId
        );
      } else {
        this.create(
          serverId,
          {
            ruleCode: def.ruleCode,
            name: def.name,
            nameAr: def.nameAr,
            description: def.description,
            descriptionAr: def.descriptionAr,
            category: def.category,
            examplesViolation: def.examplesViolation,
            examplesNonViolation: def.examplesNonViolation,
            referencePunishments: def.referencePunishments,
            sortOrder: def.sortOrder,
            isOfficialDefault: true,
            enabled: true,
            severity: def.severity,
            punishmentPolicyId: advisoryPolicy.id,
            aiInstructions: `${def.aiInstructions} (Reference: ${
              defaultRef ? defaultRef.punishmentEn : 'Staff Review'
            })`,
            requireHumanReview: true,
          },
          adminId
        );
      }
    }

    return this.list(serverId);
  }
}
