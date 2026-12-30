import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface DbOptions {
  dbPath: string;
  defaultServerId?: string;
}

export class AppDatabase {
  public readonly sqlite: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.sqlite = new DatabaseSync(dbPath);
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
    this.sqlite.exec('PRAGMA journal_mode = WAL;');
    this.sqlite.exec('PRAGMA busy_timeout = 5000;');
  }

  public migrate(): string[] {
    const candidate = path.resolve(__dirname, 'migrations');
    const migrationsDir = fs.existsSync(candidate)
      ? candidate
      : path.resolve(__dirname, '../../src/db/migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    // Ensure migration tracking table exists before checking applied migrations
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const appliedRows = this.sqlite
      .prepare('SELECT version FROM schema_migrations')
      .all() as Array<{ version: string }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    const newlyApplied: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      this.sqlite.exec('BEGIN;');
      try {
        this.sqlite.exec(sql);
        this.sqlite
          .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
          .run(file);
        this.sqlite.exec('COMMIT;');
        newlyApplied.push(file);
      } catch (err) {
        this.sqlite.exec('ROLLBACK;');
        throw err;
      }
    }
    return newlyApplied;
  }

  /**
   * Ensures a target Discord server configuration row exists and optionally seeds
   * initial configurable punishment policies & baseline rules ONLY if the server has none yet.
   * Never creates fake moderation cases, fake users, or fake Discord reports.
   */
  public ensureServerInitialized(serverId: string, seedStarterRules = true): void {
    const existingServer = this.sqlite
      .prepare('SELECT id FROM discord_servers WHERE id = ?')
      .get(serverId);

    if (!existingServer) {
      this.sqlite
        .prepare('INSERT INTO discord_servers (id, name, is_active) VALUES (?, ?, 1)')
        .run(serverId, 'Roblox League Server');
    }

    const existingBotCfg = this.sqlite
      .prepare('SELECT server_id FROM bot_configurations WHERE server_id = ?')
      .get(serverId);

    if (!existingBotCfg) {
      this.sqlite
        .prepare('INSERT INTO bot_configurations (server_id) VALUES (?)')
        .run(serverId);
    }

    const existingAiCfg = this.sqlite
      .prepare('SELECT server_id FROM ai_configurations WHERE server_id = ?')
      .get(serverId);

    if (!existingAiCfg) {
      this.sqlite
        .prepare('INSERT INTO ai_configurations (server_id) VALUES (?)')
        .run(serverId);
    }

    // Phase 2 default rows (safe idempotent inserts)
    this.sqlite
      .prepare('INSERT OR IGNORE INTO welcome_configurations (server_id) VALUES (?)')
      .run(serverId);
    this.sqlite
      .prepare('INSERT OR IGNORE INTO raid_configurations (server_id) VALUES (?)')
      .run(serverId);

    if (!seedStarterRules) return;

    const policyCountRow = this.sqlite
      .prepare('SELECT COUNT(*) AS count FROM punishment_policies WHERE server_id = ?')
      .get(serverId) as { count: number };

    if (policyCountRow.count === 0) {
      const warnEscalateId = randomUUID();
      const timeoutPolicyId = randomUUID();
      const severeReviewPolicyId = randomUUID();

      const insertPolicy = this.sqlite.prepare(`
        INSERT INTO punishment_policies (
          id, server_id, name, description, base_action_type, duration_minutes,
          delete_message, notify_user_dm, auto_execute_eligible,
          escalation_enabled, escalation_window_hours, escalation_steps_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      insertPolicy.run(
        warnEscalateId,
        serverId,
        'Progressive Warning & Timeout',
        'Issues a formal warning on first offense, escalating to 10m timeout, 1h timeout, and 24h timeout on repeat offenses.',
        'WARNING',
        null,
        0,
        1,
        1,
        1,
        168,
        JSON.stringify([
          { offenseCount: 1, actionType: 'WARNING', durationMinutes: null, deleteMessage: false, notifyUserDm: true, requiresApproval: false },
          { offenseCount: 2, actionType: 'TIMEOUT', durationMinutes: 10, deleteMessage: true, notifyUserDm: true, requiresApproval: false },
          { offenseCount: 3, actionType: 'TIMEOUT', durationMinutes: 60, deleteMessage: true, notifyUserDm: true, requiresApproval: false },
          { offenseCount: 4, actionType: 'TIMEOUT', durationMinutes: 1440, deleteMessage: true, notifyUserDm: true, requiresApproval: true },
        ])
      );

      insertPolicy.run(
        timeoutPolicyId,
        serverId,
        'Immediate 15m Timeout + Delete',
        'Deletes offending message and applies a 15-minute Discord timeout, escalating to 2h and 24h.',
        'TIMEOUT',
        15,
        1,
        1,
        1,
        1,
        168,
        JSON.stringify([
          { offenseCount: 1, actionType: 'TIMEOUT', durationMinutes: 15, deleteMessage: true, notifyUserDm: true, requiresApproval: false },
          { offenseCount: 2, actionType: 'TIMEOUT', durationMinutes: 120, deleteMessage: true, notifyUserDm: true, requiresApproval: false },
          { offenseCount: 3, actionType: 'TIMEOUT', durationMinutes: 1440, deleteMessage: true, notifyUserDm: true, requiresApproval: true },
        ])
      );

      insertPolicy.run(
        severeReviewPolicyId,
        serverId,
        'Severe Violation — Admin Ban Review',
        'Deletes the message if urgent and queues a Permanent Ban recommendation strictly for administrator approval.',
        'PERMANENT_BAN',
        null,
        1,
        0,
        0,
        0,
        720,
        JSON.stringify([
          { offenseCount: 1, actionType: 'PERMANENT_BAN', durationMinutes: null, deleteMessage: true, notifyUserDm: false, requiresApproval: true },
        ])
      );

      const ruleCountRow = this.sqlite
        .prepare('SELECT COUNT(*) AS count FROM rules WHERE server_id = ?')
        .get(serverId) as { count: number };

      if (ruleCountRow.count === 0) {
        const insertRule = this.sqlite.prepare(`
          INSERT INTO rules (
            id, server_id, rule_code, name, description, category,
            examples_violation_json, examples_non_violation_json,
            enabled, severity, punishment_policy_id, ai_instructions, require_human_review, version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `);
        const insertVersion = this.sqlite.prepare(`
          INSERT INTO rule_versions (id, rule_id, server_id, version, rule_code, snapshot_json)
          VALUES (?, ?, ?, 1, ?, ?)
        `);

        const starterRules = [
          {
            id: randomUUID(),
            ruleCode: 'R-001',
            name: 'Harassment & Personal Attacks',
            description: 'Direct insults, targeted harassment, demeaning personal attacks, or wishing harm against players, coaches, or staff in Arabic or English.',
            category: 'Harassment',
            examplesViolation: [
              'Direct personal slurs or sustained targeted humiliation toward a member',
              'سب وشتم مباشر للاعب أو أهله بالعربي أو الإنجليزي',
            ],
            examplesNonViolation: [
              'Friendly Roblox league trash talk about gameplay ("bro you missed an open goal lol")',
              'Debating match referee calls respectfully ("that offside call was wrong")',
            ],
            severity: 'HIGH',
            policyId: timeoutPolicyId,
            aiInstructions: 'Distinguish competitive sports banter ("trash talk about match skill") from genuine personal abuse, family insults, or targeted harassment.',
            requireHumanReview: 0,
          },
          {
            id: randomUUID(),
            ruleCode: 'R-002',
            name: 'Hate Speech, Slurs & Discrimination',
            description: 'Racial slurs, religious hate speech, ethnic discrimination, or severe derogatory language, including obfuscated spelling or homoglyphs.',
            category: 'Hate Speech',
            examplesViolation: [
              'Using racial or religious slurs, even with spaced letters, symbols, or Arabizi',
            ],
            examplesNonViolation: [
              'Quoting a rule name while asking staff a question about enforcement',
            ],
            severity: 'CRITICAL',
            policyId: severeReviewPolicyId,
            aiInstructions: 'Inspect normalized text and evasion indicators carefully. Always verify genuine hateful intent vs neutral discussion.',
            requireHumanReview: 1,
          },
          {
            id: randomUUID(),
            ruleCode: 'R-003',
            name: 'Spam, Flood & Unsolicited Discord Invites',
            description: 'Message flooding, repeated copy-paste spam, mass mentions (@everyone/@here abuse), or unauthorized Discord server / scam links.',
            category: 'Spam & Scams',
            examplesViolation: [
              'Sending 6 identical recruitment links within seconds',
              'Free Robux phishing links or unauthorized discord.gg server spam',
            ],
            examplesNonViolation: [
              'Sharing an official league match stream link or replying quickly in live match chat',
            ],
            severity: 'MEDIUM',
            policyId: warnEscalateId,
            aiInstructions: 'Use spamSignals metadata (burstCount, duplicateCount, inviteLinkCount) together with message content to confirm intentional spam.',
            requireHumanReview: 0,
          },
        ];

        for (const r of starterRules) {
          insertRule.run(
            r.id,
            serverId,
            r.ruleCode,
            r.name,
            r.description,
            r.category,
            JSON.stringify(r.examplesViolation),
            JSON.stringify(r.examplesNonViolation),
            1,
            r.severity,
            r.policyId,
            r.aiInstructions,
            r.requireHumanReview
          );
          insertVersion.run(randomUUID(), r.id, serverId, r.ruleCode, JSON.stringify(r));
        }
      }
    }
  }

  public close(): void {
    this.sqlite.close();
  }
}
