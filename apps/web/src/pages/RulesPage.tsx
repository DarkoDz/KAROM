import React, { useCallback, useEffect, useState } from 'react';
import { History, Pencil, Plus, Power, RefreshCw, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import type { PunishmentPolicy, Rule, RuleSeverity } from '../types.ts';
import { SeverityBadge } from '../components/StatusBadge.tsx';

interface RuleFormState {
  ruleCode: string;
  name: string;
  description: string;
  category: string;
  severity: RuleSeverity;
  punishmentPolicyId: string;
  examplesViolationText: string;
  examplesNonViolationText: string;
  aiInstructions: string;
  enabled: boolean;
  requireHumanReview: boolean;
}

export function RulesPage() {
  const { canEditConfig } = useAuth();
  const { lang, t } = useLanguage();
  const [rules, setRules] = useState<Rule[]>([]);
  const [policies, setPolicies] = useState<PunishmentPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restoringOfficialRules, setRestoringOfficialRules] = useState(false);
  const [editingRule, setEditingRule] = useState<Rule | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [versionsModal, setVersionsModal] = useState<{
    ruleCode: string;
    versions: Array<{ version: number; createdAt: string; snapshot: Rule }>;
  } | null>(null);

  const [form, setForm] = useState<RuleFormState>({
    ruleCode: '',
    name: '',
    description: '',
    category: 'Harassment',
    severity: 'MEDIUM',
    punishmentPolicyId: '',
    examplesViolationText: '',
    examplesNonViolationText: '',
    aiInstructions: '',
    enabled: true,
    requireHumanReview: false,
  });

  const loadData = useCallback(async () => {
    try {
      const [rulesRes, policiesRes] = await Promise.all([
        apiRequest<{ rules: Rule[] }>('/rules'),
        apiRequest<{ policies: PunishmentPolicy[] }>('/punishments'),
      ]);
      setRules(rulesRes.rules);
      setPolicies(policiesRes.policies);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rules');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const restoreOfficialRules = async () => {
    const confirmed = window.confirm(
      'Restore the 14 official server rules and their reference punishments? Existing official rules with matching codes will be refreshed; custom rules and historical cases will be preserved. All punishments remain advisory and require human review.'
    );
    if (!confirmed) return;

    setRestoringOfficialRules(true);
    setError(null);
    try {
      await apiRequest<{ rules: Rule[] }>('/rules/restore-defaults', {
        method: 'POST',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore official rules');
    } finally {
      setRestoringOfficialRules(false);
    }
  };

  const openCreateModal = () => {
    setEditingRule(null);
    setForm({
      ruleCode: `R-${String(rules.length + 1).padStart(3, '0')}`,
      name: '',
      description: '',
      category: 'Harassment',
      severity: 'MEDIUM',
      punishmentPolicyId: policies[0]?.id ?? '',
      examplesViolationText: '',
      examplesNonViolationText: '',
      aiInstructions: '',
      enabled: true,
      requireHumanReview: false,
    });
    setModalOpen(true);
  };

  const openEditModal = (rule: Rule) => {
    setEditingRule(rule);
    setForm({
      ruleCode: rule.ruleCode,
      name: rule.name,
      description: rule.description,
      category: rule.category,
      severity: rule.severity,
      punishmentPolicyId: rule.punishmentPolicyId,
      examplesViolationText: rule.examplesViolation.join('\n'),
      examplesNonViolationText: rule.examplesNonViolation.join('\n'),
      aiInstructions: rule.aiInstructions,
      enabled: rule.enabled,
      requireHumanReview: rule.requireHumanReview,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload = {
      ruleCode: form.ruleCode.trim(),
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.category.trim(),
      severity: form.severity,
      punishmentPolicyId: form.punishmentPolicyId,
      examplesViolation: form.examplesViolationText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      examplesNonViolation: form.examplesNonViolationText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      aiInstructions: form.aiInstructions.trim(),
      enabled: form.enabled,
      requireHumanReview: form.requireHumanReview,
    };

    try {
      if (editingRule) {
        await apiRequest(`/rules/${editingRule.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/rules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save rule');
    }
  };

  const toggleRuleEnabled = async (rule: Rule) => {
    try {
      await apiRequest(`/rules/${rule.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle rule');
    }
  };

  const deleteRule = async (rule: Rule) => {
    if (!window.confirm(`Delete or archive rule ${rule.ruleCode} (${rule.name})?`)) return;
    try {
      await apiRequest(`/rules/${rule.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete rule');
    }
  };

  const viewVersions = async (rule: Rule) => {
    try {
      const res = await apiRequest<{
        versions: Array<{ version: number; createdAt: string; snapshot: Rule }>;
      }>(`/rules/${rule.id}/versions`);
      setVersionsModal({ ruleCode: rule.ruleCode, versions: res.versions });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rule versions');
    }
  };

  if (loading) return <div className="text-sm text-zinc-400">Loading configured rules...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Rules Management</h1>
          <p className="text-sm text-zinc-400">
            Configure exact server rules enforced by the AI Engine. Every rule edit is versioned.
          </p>
        </div>

        {canEditConfig && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void restoreOfficialRules()}
              disabled={restoringOfficialRules}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/[0.12] bg-white/[0.04] text-zinc-200 text-sm font-medium hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${restoringOfficialRules ? 'animate-spin' : ''}`} />
              <span>{restoringOfficialRules ? t('جاري استعادة القوانين...', 'Restoring rules...') : t('استعادة القوانين الرسمية الـ14', 'Restore 14 Official Rules')}</span>
            </button>
            <button
              onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 transition-colors"
          >
            <Plus className="w-4 h-4" />
              <span>Add Rule</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {rules.map((rule) => (
          <div
            key={rule.id}
            className={`panel-card p-5 transition-opacity ${rule.enabled ? '' : 'opacity-60'}`}
          >
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="space-y-2 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/[0.06] text-zinc-200 border border-white/[0.08]">
                    {rule.ruleCode}
                  </span>
                  <h3 className="text-base font-semibold text-white">
                    {lang === 'ar' && rule.nameAr ? rule.nameAr : rule.name}
                  </h3>
                  {rule.isOfficialDefault && (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/20">
                      {t('قانون رسمي', 'Official')}
                    </span>
                  )}
                  <SeverityBadge severity={rule.severity} />
                  <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                    {rule.category}
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500">v{rule.version}</span>
                  {rule.requireHumanReview && (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                      {t('يتطلب مراجعة بشرية', 'Human Review Required')}
                    </span>
                  )}
                </div>

                <p className="text-sm text-zinc-300 leading-relaxed" dir="auto">
                  {lang === 'ar' && rule.descriptionAr ? rule.descriptionAr : rule.description}
                </p>

                {rule.referencePunishments && rule.referencePunishments.length > 0 && (
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06] text-xs space-y-1">
                    <div className="text-zinc-300 font-medium">
                      {t('مرجع العقوبات الإدارية (بدون تنفيذ تلقائي)', 'Administrative Punishment Reference (No Auto-Execution)')}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {rule.referencePunishments.map((rp, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-zinc-300"
                        >
                          {rp.offense}: {rp.action}
                          {rp.duration ? ` (${rp.duration})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-rose-300/90 font-medium mb-1">Violation Examples</div>
                    {rule.examplesViolation.length === 0 ? (
                      <div className="text-zinc-500">None provided</div>
                    ) : (
                      <ul className="list-disc list-inside space-y-1 text-zinc-400" dir="auto">
                        {rule.examplesViolation.map((ex, idx) => (
                          <li key={idx}>{ex}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-emerald-300/90 font-medium mb-1">
                      Non-Violation Examples (Allow)
                    </div>
                    {rule.examplesNonViolation.length === 0 ? (
                      <div className="text-zinc-500">None provided</div>
                    ) : (
                      <ul className="list-disc list-inside space-y-1 text-zinc-400" dir="auto">
                        {rule.examplesNonViolation.map((ex, idx) => (
                          <li key={idx}>{ex}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-zinc-400">
                  <span>
                    Punishment Policy:{' '}
                    <strong className="text-zinc-200">
                      {rule.punishmentPolicy?.name || rule.punishmentPolicyId}
                    </strong>
                  </span>
                  {rule.aiInstructions && (
                    <span className="truncate max-w-xl" dir="auto">
                      AI Instructions: <span className="text-zinc-300">{rule.aiInstructions}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => void viewVersions(rule)}
                  title="Version History"
                  className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.06]"
                >
                  <History className="w-4 h-4" />
                </button>
                {canEditConfig && (
                  <>
                    <button
                      onClick={() => void toggleRuleEnabled(rule)}
                      title={rule.enabled ? 'Disable rule' : 'Enable rule'}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                        rule.enabled
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700 hover:text-white'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{rule.enabled ? 'Enabled' : 'Disabled'}</span>
                    </button>
                    <button
                      onClick={() => openEditModal(rule)}
                      title="Edit rule"
                      className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.06]"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => void deleteRule(rule)}
                      title="Delete rule"
                      className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Rule Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="panel-card-elevated w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="text-lg font-semibold text-white">
                {editingRule ? `Edit Rule ${editingRule.ruleCode}` : 'Create Moderation Rule'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Rule ID</label>
                  <input
                    required
                    value={form.ruleCode}
                    onChange={(e) => setForm({ ...form, ruleCode: e.target.value })}
                    placeholder="R-004"
                    className="w-full px-3 py-2 input-dark font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-zinc-400 mb-1">Rule Name</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Respect League Staff & Players"
                    className="w-full px-3 py-2 input-dark"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Category</label>
                  <input
                    required
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 input-dark"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Severity</label>
                  <select
                    value={form.severity}
                    onChange={(e) => setForm({ ...form, severity: e.target.value as RuleSeverity })}
                    className="w-full px-3 py-2 input-dark"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Punishment Policy</label>
                  <select
                    required
                    value={form.punishmentPolicyId}
                    onChange={(e) => setForm({ ...form, punishmentPolicyId: e.target.value })}
                    className="w-full px-3 py-2 input-dark"
                  >
                    {policies.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.baseActionType})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Rule Description</label>
                <textarea
                  required
                  rows={3}
                  dir="auto"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 input-dark"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Violation Examples (one per line)
                  </label>
                  <textarea
                    rows={3}
                    dir="auto"
                    value={form.examplesViolationText}
                    onChange={(e) => setForm({ ...form, examplesViolationText: e.target.value })}
                    className="w-full px-3 py-2 input-dark text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Non-Violation Examples (one per line)
                  </label>
                  <textarea
                    rows={3}
                    dir="auto"
                    value={form.examplesNonViolationText}
                    onChange={(e) => setForm({ ...form, examplesNonViolationText: e.target.value })}
                    className="w-full px-3 py-2 input-dark text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">AI Detection Instructions</label>
                <textarea
                  rows={2}
                  dir="auto"
                  value={form.aiInstructions}
                  onChange={(e) => setForm({ ...form, aiInstructions: e.target.value })}
                  placeholder="Context nuances, Arabic/English dialect guidance, banter exclusions..."
                  className="w-full px-3 py-2 input-dark text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  />
                  <span>Rule Enabled</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.requireHumanReview}
                    onChange={(e) => setForm({ ...form, requireHumanReview: e.target.checked })}
                  />
                  <span>Always Require Human Review (Disable Auto-Action)</span>
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-300 text-xs hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
                >
                  {editingRule ? 'Save Changes' : 'Create Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      {versionsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="panel-card-elevated w-full max-w-xl max-h-[80vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="text-base font-semibold text-white">
                Version History — {versionsModal.ruleCode}
              </h2>
              <button
                onClick={() => setVersionsModal(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              {versionsModal.versions.map((v) => (
                <div
                  key={v.version}
                  className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06] text-xs space-y-1"
                >
                  <div className="flex items-center justify-between text-zinc-400">
                    <span className="font-mono text-white">Version {v.version}</span>
                    <span className="font-mono">{v.createdAt}</span>
                  </div>
                  <div className="text-zinc-200 font-medium">{v.snapshot.name}</div>
                  <div className="text-zinc-400">{v.snapshot.description}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
