import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, RotateCcw, Search, ShieldAlert, X, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import type {
  CaseNote,
  ModerationAction,
  ModerationCase,
  PunishmentActionType,
  Rule,
} from '../types.ts';
import { CaseStatusBadge } from '../components/StatusBadge.tsx';

export function CasesPage() {
  const { canReviewCases, canEditConfig } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [cases, setCases] = useState<ModerationCase[]>([]);
  const [total, setTotal] = useState(0);
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [userFilter, setUserFilter] = useState('');
  const [ruleFilter, setRuleFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [channelFilter, setChannelFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Selected case detail drawer
  const [selected, setSelected] = useState<{
    moderationCase: ModerationCase;
    actions: ModerationAction[];
    notes: CaseNote[];
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [overrideAction, setOverrideAction] = useState<PunishmentActionType | ''>('');
  const [overrideDuration, setOverrideDuration] = useState<number>(15);
  const [reversalReason, setReversalReason] = useState('');
  const [newNoteText, setNewNoteText] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadCases = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (userFilter) qs.set('user', userFilter);
      if (ruleFilter) qs.set('ruleId', ruleFilter);
      if (actionFilter) qs.set('action', actionFilter);
      if (statusFilter) qs.set('status', statusFilter);
      if (channelFilter) qs.set('channelId', channelFilter);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      qs.set('limit', '100');

      const [casesRes, rulesRes] = await Promise.all([
        apiRequest<{ cases: ModerationCase[]; total: number }>(`/cases?${qs.toString()}`),
        apiRequest<{ rules: Rule[] }>('/rules'),
      ]);
      setCases(casesRes.cases);
      setTotal(casesRes.total);
      setRules(rulesRes.rules);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cases');
    } finally {
      setLoading(false);
    }
  }, [userFilter, ruleFilter, actionFilter, statusFilter, channelFilter, dateFrom, dateTo]);

  const openCaseDetail = useCallback(async (caseId: string) => {
    try {
      const detail = await apiRequest<{
        moderationCase: ModerationCase;
        actions: ModerationAction[];
        notes: CaseNote[];
      }>(`/cases/${caseId}`);
      setSelected(detail);
      setOverrideAction(detail.moderationCase.recommendedAction);
      setOverrideDuration(detail.moderationCase.recommendedDurationMinutes ?? 15);
      setReviewNote('');
      setReversalReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load case details');
    }
  }, []);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  useEffect(() => {
    const openId = searchParams.get('open');
    if (openId) {
      void openCaseDetail(openId);
    }
  }, [searchParams, openCaseDetail]);

  useEffect(() => {
    const es = new EventSource('/api/stream', { withCredentials: true });
    const refresh = () => {
      void loadCases();
      if (selected) void openCaseDetail(selected.moderationCase.id);
    };
    es.addEventListener('new_case', refresh);
    es.addEventListener('case_updated', refresh);
    return () => es.close();
  }, [loadCases, openCaseDetail, selected]);

  const handleReview = async (decision: 'APPROVE' | 'REJECT') => {
    if (!selected) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiRequest(`/cases/${selected.moderationCase.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          overrideActionType: decision === 'APPROVE' && overrideAction ? overrideAction : undefined,
          overrideDurationMinutes:
            decision === 'APPROVE' &&
            (overrideAction === 'TIMEOUT' || overrideAction === 'TEMP_BAN')
              ? overrideDuration
              : undefined,
          reviewNote,
        }),
      });
      await openCaseDetail(selected.moderationCase.id);
      await loadCases();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review action failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReverse = async () => {
    if (!selected || reversalReason.trim().length < 3) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiRequest(`/cases/${selected.moderationCase.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reversalReason.trim() }),
      });
      await openCaseDetail(selected.moderationCase.id);
      await loadCases();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reversal failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !newNoteText.trim()) return;
    try {
      await apiRequest(`/cases/${selected.moderationCase.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ note: newNoteText.trim() }),
      });
      setNewNoteText('');
      await openCaseDetail(selected.moderationCase.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add note');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Moderation Cases</h1>
          <p className="text-sm text-zinc-400">
            Inspect evidence, approve/reject queued AI actions, reverse punishments, and review audit trails.
          </p>
        </div>
        <div className="text-xs font-mono text-zinc-400">Showing {cases.length} of {total} cases</div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <div className="panel-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
          <input
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            placeholder="Filter by username, user ID, or Case ID..."
            className="w-full pl-8 pr-3 py-2 input-dark"
          />
        </div>
        <select
          value={ruleFilter}
          onChange={(e) => setRuleFilter(e.target.value)}
          className="px-3 py-2 input-dark"
        >
          <option value="">All Rules</option>
          {rules.map((r) => (
            <option key={r.id} value={r.id}>
              {r.ruleCode} — {r.name}
            </option>
          ))}
        </select>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 input-dark"
        >
          <option value="">All Actions</option>
          <option value="WARNING">Warning</option>
          <option value="DELETE_MESSAGE">Delete Message</option>
          <option value="TIMEOUT">Timeout</option>
          <option value="KICK">Kick</option>
          <option value="TEMP_BAN">Temp Ban</option>
          <option value="PERMANENT_BAN">Permanent Ban</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 input-dark"
        >
          <option value="">All Statuses</option>
          <option value="PENDING_REVIEW">Pending Review</option>
          <option value="AUTO_EXECUTED">Auto Executed</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected (False Positive)</option>
          <option value="REVERSED">Reversed</option>
          <option value="FAILED">Failed</option>
        </select>
        <input
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          placeholder="Channel ID"
          className="px-3 py-2 input-dark font-mono"
        />
        <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-zinc-500">From:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 input-dark"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-zinc-500">To:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 input-dark"
            />
          </div>
          <button
            onClick={() => {
              setUserFilter('');
              setRuleFilter('');
              setActionFilter('');
              setStatusFilter('');
              setChannelFilter('');
              setDateFrom('');
              setDateTo('');
              setSearchParams({});
            }}
            className="px-3 py-1.5 rounded bg-white/[0.05] text-zinc-300 hover:text-white"
          >
            Reset Filters
          </button>
        </div>
      </div>

      {/* Cases Table */}
      <div className="panel-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#090b0f] text-xs text-zinc-400 border-b border-white/[0.08]">
              <tr>
                <th className="px-4 py-3 font-medium">{t('رقم القضية', 'Case ID')}</th>
                <th className="px-4 py-3 font-medium">{t('العضو', 'Member')}</th>
                <th className="px-4 py-3 font-medium">{t('الرسالة', 'Message')}</th>
                <th className="px-4 py-3 font-medium">{t('القانون المخالف', 'Violated Rule')}</th>
                <th className="px-4 py-3 font-medium">{t('الثقة', 'Confidence')}</th>
                <th className="px-4 py-3 font-medium">{t('الإجراء', 'Action')}</th>
                <th className="px-4 py-3 font-medium">{t('الحالة', 'Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Loading moderation cases...
                  </td>
                </tr>
              ) : cases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-zinc-500">
                    No moderation cases match your current filters.
                  </td>
                </tr>
              ) : (
                cases.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => void openCaseDetail(c.id)}
                    className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-white whitespace-nowrap">
                      {c.caseNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-zinc-100 text-xs font-medium">{c.discordUsername}</div>
                      <div className="text-[11px] font-mono text-zinc-500">
                        #{c.channelName} • {c.discordUserId}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="text-xs text-zinc-300 truncate" dir="auto">
                        {c.originalMessage}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-mono text-zinc-400 mr-1">{c.ruleCodeSnapshot}</span>
                      <span className="text-zinc-200">{c.ruleNameSnapshot}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                      {(c.confidenceScore * 100).toFixed(0)}%
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-300">{c.actionTaken}</td>
                    <td className="px-4 py-3">
                      <CaseStatusBadge status={c.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Case Detail Slide-Over Drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl h-full bg-[#0c0e13] border-l border-white/[0.1] overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-sm font-semibold text-white">
                    {selected.moderationCase.caseNumber}
                  </span>
                  <CaseStatusBadge status={selected.moderationCase.status} />
                  {selected.moderationCase.requiresAdminApproval && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[11px] border border-rose-500/30">
                      Admin Approval Required
                    </span>
                  )}
                </div>
                <div className="text-xs text-zinc-400 mt-1">
                  User: <strong className="text-zinc-200">{selected.moderationCase.discordUsername}</strong> (
                  <code className="text-zinc-300">{selected.moderationCase.discordUserId}</code>) in{' '}
                  <code className="text-zinc-300">#{selected.moderationCase.channelName}</code>
                </div>
              </div>
              <button
                onClick={() => {
                  setSelected(null);
                  if (searchParams.has('open')) {
                    searchParams.delete('open');
                    setSearchParams(searchParams);
                  }
                }}
                className="p-1.5 rounded text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Original Message & Context */}
            <div className="space-y-3">
              <div className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
                Evidence & Conversation Context
              </div>
              {selected.moderationCase.contextSnapshot.length > 0 && (
                <div className="p-3 rounded-lg bg-[#08090c] border border-white/[0.06] space-y-1.5 text-xs">
                  <div className="text-[11px] text-zinc-500 mb-1">Prior Context Window:</div>
                  {selected.moderationCase.contextSnapshot.map((m, idx) => (
                    <div key={idx} className="text-zinc-400" dir="auto">
                      <span className="text-zinc-300 font-medium">{m.authorUsername}:</span>{' '}
                      {m.content}
                    </div>
                  ))}
                </div>
              )}

              <div className="p-4 rounded-lg bg-rose-500/[0.05] border border-rose-500/25 space-y-1">
                <div className="text-[11px] font-mono text-rose-300">
                  Flagged Message ({selected.moderationCase.detectedLanguage.toUpperCase()})
                </div>
                <p className="text-sm text-white whitespace-pre-wrap" dir="auto">
                  {selected.moderationCase.originalMessage}
                </p>
              </div>

              {selected.moderationCase.evasionSignals &&
                selected.moderationCase.evasionSignals.evasionIndicators.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-500/[0.06] border border-amber-500/20 text-xs space-y-1">
                    <div className="text-amber-300 font-medium">
                      Anti-Evasion Detection (Score:{' '}
                      {(selected.moderationCase.evasionSignals.obfuscationScore * 100).toFixed(0)}%)
                    </div>
                    <div className="text-zinc-300 font-mono" dir="auto">
                      Normalized: {selected.moderationCase.evasionSignals.normalizedText}
                    </div>
                    <div className="text-zinc-400 font-mono">
                      Indicators: {selected.moderationCase.evasionSignals.evasionIndicators.join(', ')}
                    </div>
                  </div>
                )}

              {selected.moderationCase.spamSignals?.isSuspiciousSpam && (
                <div className="p-3 rounded-lg bg-amber-500/[0.06] border border-amber-500/20 text-xs">
                  <span className="text-amber-300 font-medium">Spam Signals: </span>
                  <span className="text-zinc-300 font-mono">
                    {selected.moderationCase.spamSignals.reasons.join(', ')}
                  </span>
                </div>
              )}
            </div>

            {/* AI Reasoning & Policy Snapshot */}
            <div className="panel-card p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-white">
                  Rule {selected.moderationCase.ruleCodeSnapshot}:{' '}
                  {selected.moderationCase.ruleNameSnapshot}
                </span>
                <span className="font-mono text-zinc-300">
                  Confidence {(selected.moderationCase.confidenceScore * 100).toFixed(1)}%
                </span>
              </div>
              <p className="text-zinc-300 leading-relaxed" dir="auto">
                {selected.moderationCase.aiExplanation}
              </p>
              <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-mono text-zinc-500">
                <span>Provider: {selected.moderationCase.aiProvider}/{selected.moderationCase.aiModel}</span>
                <span>Escalation Tier: #{selected.moderationCase.escalationLevel}</span>
                <span>
                  Recommended: {selected.moderationCase.recommendedAction}
                  {selected.moderationCase.recommendedDurationMinutes
                    ? ` (${selected.moderationCase.recommendedDurationMinutes}m)`
                    : ''}
                </span>
              </div>
            </div>

            {/* Moderator / Admin Decision Controls */}
            {canReviewCases && selected.moderationCase.status === 'PENDING_REVIEW' && (
              <div className="panel-card p-4 space-y-3 border-amber-500/25">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <span>Review & Execute Decision</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-zinc-400 mb-1">Action to Execute</label>
                    <select
                      value={overrideAction}
                      onChange={(e) => setOverrideAction(e.target.value as PunishmentActionType)}
                      className="w-full px-3 py-2 input-dark"
                    >
                      <option value="WARNING">WARNING</option>
                      <option value="DELETE_MESSAGE">DELETE_MESSAGE</option>
                      <option value="TIMEOUT">TIMEOUT</option>
                      <option value="KICK">KICK (Admin+)</option>
                      <option value="TEMP_BAN">TEMP_BAN (Admin+)</option>
                      <option value="PERMANENT_BAN">PERMANENT_BAN (Admin+)</option>
                    </select>
                  </div>
                  {(overrideAction === 'TIMEOUT' || overrideAction === 'TEMP_BAN') && (
                    <div>
                      <label className="block text-zinc-400 mb-1">Duration (Minutes)</label>
                      <input
                        type="number"
                        min={1}
                        max={40320}
                        value={overrideDuration}
                        onChange={(e) => setOverrideDuration(Number(e.target.value))}
                        className="w-full px-3 py-2 input-dark font-mono"
                      />
                    </div>
                  )}
                </div>

                <input
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Optional review note (saved in case audit history)..."
                  className="w-full px-3 py-2 input-dark text-xs"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={actionBusy}
                    onClick={() => void handleReview('APPROVE')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500 text-white text-xs font-medium hover:bg-rose-600 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve & Execute on Discord</span>
                  </button>
                  <button
                    disabled={actionBusy}
                    onClick={() => void handleReview('REJECT')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-800 text-zinc-200 text-xs font-medium hover:bg-zinc-700 border border-white/[0.08] disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject (False Positive)</span>
                  </button>
                </div>
              </div>
            )}

            {/* Reversal Controls for Admins */}
            {canEditConfig &&
              (selected.moderationCase.status === 'AUTO_EXECUTED' ||
                selected.moderationCase.status === 'APPROVED') && (
                <div className="panel-card p-4 space-y-3 border-emerald-500/20">
                  <div className="text-xs font-semibold text-white">Reverse Executed Punishment</div>
                  <div className="flex gap-2">
                    <input
                      value={reversalReason}
                      onChange={(e) => setReversalReason(e.target.value)}
                      placeholder="Required reason for reversing timeout/ban on Discord..."
                      className="flex-1 px-3 py-2 input-dark text-xs"
                    />
                    <button
                      disabled={actionBusy || reversalReason.trim().length < 3}
                      onClick={() => void handleReverse()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-medium hover:bg-emerald-500/25 disabled:opacity-40"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reverse Action</span>
                    </button>
                  </div>
                </div>
              )}

            {/* Action History */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
                Case Action History
              </div>
              {selected.actions.length === 0 ? (
                <div className="text-xs text-zinc-500">No Discord actions executed yet.</div>
              ) : (
                <div className="space-y-2">
                  {selected.actions.map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-lg bg-[#08090c] border border-white/[0.06] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-white">
                          {a.actionType} {a.durationMinutes ? `(${a.durationMinutes}m)` : ''} —{' '}
                          <span className="text-zinc-400">{a.status}</span>
                        </span>
                        <span className="font-mono text-zinc-500">{a.createdAt}</span>
                      </div>
                      <div className="text-zinc-400">{a.reason}</div>
                      {a.errorMessage && (
                        <div className="text-rose-400 font-mono">Error: {a.errorMessage}</div>
                      )}
                      {a.reversalReason && (
                        <div className="text-emerald-300">Reversed: {a.reversalReason}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Internal Admin Notes */}
            <div className="space-y-3 pt-2 border-t border-white/[0.08]">
              <div className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
                Internal Staff Notes
              </div>
              <div className="space-y-2">
                {selected.notes.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-lg bg-[#08090c] border border-white/[0.06] text-xs space-y-1"
                  >
                    <div className="flex justify-between text-zinc-400">
                      <span className="font-medium text-zinc-200">{n.adminUsername}</span>
                      <span className="font-mono">{n.createdAt}</span>
                    </div>
                    <p className="text-zinc-300" dir="auto">
                      {n.note}
                    </p>
                  </div>
                ))}
              </div>
              {canReviewCases && (
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Add internal moderator note..."
                    className="flex-1 px-3 py-2 input-dark text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
                  >
                    Save Note
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
