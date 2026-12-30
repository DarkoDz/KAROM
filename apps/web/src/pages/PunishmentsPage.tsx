import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import type { EscalationStep, PunishmentActionType, PunishmentPolicy } from '../types.ts';

const ACTION_TYPES: PunishmentActionType[] = [
  'WARNING',
  'DELETE_MESSAGE',
  'TIMEOUT',
  'KICK',
  'TEMP_BAN',
  'PERMANENT_BAN',
];

const SEVERE_SET = new Set<PunishmentActionType>(['KICK', 'TEMP_BAN', 'PERMANENT_BAN']);

export function PunishmentsPage() {
  const { canEditConfig } = useAuth();
  const [policies, setPolicies] = useState<PunishmentPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PunishmentPolicy | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [baseActionType, setBaseActionType] = useState<PunishmentActionType>('TIMEOUT');
  const [durationMinutes, setDurationMinutes] = useState<number>(15);
  const [deleteMessage, setDeleteMessage] = useState(true);
  const [notifyUserDm, setNotifyUserDm] = useState(true);
  const [autoExecuteEligible, setAutoExecuteEligible] = useState(true);
  const [escalationEnabled, setEscalationEnabled] = useState(false);
  const [escalationWindowHours, setEscalationWindowHours] = useState(168);
  const [escalationSteps, setEscalationSteps] = useState<EscalationStep[]>([]);

  const loadPolicies = useCallback(async () => {
    try {
      const res = await apiRequest<{ policies: PunishmentPolicy[] }>('/punishments');
      setPolicies(res.policies);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load policies');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicies();
  }, [loadPolicies]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setBaseActionType('TIMEOUT');
    setDurationMinutes(15);
    setDeleteMessage(true);
    setNotifyUserDm(true);
    setAutoExecuteEligible(true);
    setEscalationEnabled(true);
    setEscalationWindowHours(168);
    setEscalationSteps([
      {
        offenseCount: 1,
        actionType: 'WARNING',
        durationMinutes: null,
        deleteMessage: false,
        notifyUserDm: true,
        requiresApproval: false,
      },
      {
        offenseCount: 2,
        actionType: 'TIMEOUT',
        durationMinutes: 15,
        deleteMessage: true,
        notifyUserDm: true,
        requiresApproval: false,
      },
    ]);
    setModalOpen(true);
  };

  const openEdit = (p: PunishmentPolicy) => {
    setEditing(p);
    setName(p.name);
    setDescription(p.description);
    setBaseActionType(p.baseActionType);
    setDurationMinutes(p.durationMinutes ?? 15);
    setDeleteMessage(p.deleteMessage);
    setNotifyUserDm(p.notifyUserDm);
    setAutoExecuteEligible(p.autoExecuteEligible);
    setEscalationEnabled(p.escalationEnabled);
    setEscalationWindowHours(p.escalationWindowHours);
    setEscalationSteps(p.escalationSteps);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const needsDuration = baseActionType === 'TIMEOUT' || baseActionType === 'TEMP_BAN';
    const payload = {
      name,
      description,
      baseActionType,
      durationMinutes: needsDuration ? durationMinutes : null,
      deleteMessage,
      notifyUserDm,
      autoExecuteEligible: SEVERE_SET.has(baseActionType) ? false : autoExecuteEligible,
      escalationEnabled,
      escalationWindowHours,
      escalationSteps: escalationEnabled ? escalationSteps : [],
    };

    try {
      if (editing) {
        await apiRequest(`/punishments/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/punishments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save policy');
    }
  };

  const handleDelete = async (p: PunishmentPolicy) => {
    if (!window.confirm(`Delete punishment policy "${p.name}"?`)) return;
    try {
      await apiRequest(`/punishments/${p.id}`, { method: 'DELETE' });
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete policy');
    }
  };

  const addStep = () => {
    const nextCount =
      escalationSteps.length > 0
        ? Math.max(...escalationSteps.map((s) => s.offenseCount)) + 1
        : 1;
    setEscalationSteps([
      ...escalationSteps,
      {
        offenseCount: nextCount,
        actionType: 'TIMEOUT',
        durationMinutes: 60,
        deleteMessage: true,
        notifyUserDm: true,
        requiresApproval: false,
      },
    ]);
  };

  if (loading) return <div className="text-sm text-zinc-400">Loading punishment policies...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Punishment Policies</h1>
          <p className="text-sm text-zinc-400">
            Define exact disciplinary actions and escalation ladders. The AI never invents punishments.
          </p>
        </div>

        {canEditConfig && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200"
          >
            <Plus className="w-4 h-4" />
            <span>Create Policy</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {policies.map((p) => (
          <div key={p.id} className="panel-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-white">{p.name}</h3>
                <p className="text-xs text-zinc-400 mt-1">{p.description || 'No description'}</p>
              </div>
              {canEditConfig && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => openEdit(p)}
                    className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.06]"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleDelete(p)}
                    className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <span className="px-2.5 py-1 rounded bg-white/[0.06] text-white font-mono">
                {p.baseActionType}
                {p.durationMinutes ? ` (${p.durationMinutes}m)` : ''}
              </span>
              <span
                className={`px-2.5 py-1 rounded border ${
                  p.autoExecuteEligible
                    ? 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                    : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                }`}
              >
                {p.autoExecuteEligible ? 'Auto-Execute Eligible' : 'Admin Approval Required'}
              </span>
              {p.deleteMessage && (
                <span className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-300">Delete Msg</span>
              )}
              {p.notifyUserDm && (
                <span className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-300">DM Notice</span>
              )}
            </div>

            {p.escalationEnabled && p.escalationSteps.length > 0 && (
              <div className="pt-2 border-t border-white/[0.07] space-y-2">
                <div className="text-xs text-zinc-400">
                  Escalation Ladder ({p.escalationWindowHours}h lookback window)
                </div>
                <div className="space-y-1.5">
                  {p.escalationSteps.map((s) => (
                    <div
                      key={s.offenseCount}
                      className="flex items-center justify-between text-xs px-3 py-2 rounded bg-[#090b0f] border border-white/[0.06]"
                    >
                      <span className="font-mono text-zinc-400">Offense #{s.offenseCount}</span>
                      <span className="font-mono text-zinc-100">
                        {s.actionType}
                        {s.durationMinutes ? ` • ${s.durationMinutes}m` : ''}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {s.requiresApproval || SEVERE_SET.has(s.actionType)
                          ? 'Requires Admin'
                          : 'Auto-Eligible'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="panel-card-elevated w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="text-lg font-semibold text-white">
                {editing ? `Edit Policy: ${editing.name}` : 'Create Punishment Policy'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Policy Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 input-dark"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 input-dark"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Base Action Type</label>
                  <select
                    value={baseActionType}
                    onChange={(e) => setBaseActionType(e.target.value as PunishmentActionType)}
                    className="w-full px-3 py-2 input-dark"
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                {(baseActionType === 'TIMEOUT' || baseActionType === 'TEMP_BAN') && (
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Duration (Minutes)</label>
                    <input
                      type="number"
                      min={1}
                      max={40320}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value))}
                      className="w-full px-3 py-2 input-dark font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="flex items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={deleteMessage}
                    onChange={(e) => setDeleteMessage(e.target.checked)}
                  />
                  <span>Delete Offending Message</span>
                </label>
                <label className="flex items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={notifyUserDm}
                    onChange={(e) => setNotifyUserDm(e.target.checked)}
                  />
                  <span>Send DM Notice to User</span>
                </label>
                <label className="flex items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    disabled={SEVERE_SET.has(baseActionType)}
                    checked={SEVERE_SET.has(baseActionType) ? false : autoExecuteEligible}
                    onChange={(e) => setAutoExecuteEligible(e.target.checked)}
                  />
                  <span>Allow Auto-Execution</span>
                  {SEVERE_SET.has(baseActionType) && (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <Lock className="w-3 h-3" /> Locked (Requires Admin)
                    </span>
                  )}
                </label>
              </div>

              <div className="pt-3 border-t border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs font-medium text-white">
                    <input
                      type="checkbox"
                      checked={escalationEnabled}
                      onChange={(e) => setEscalationEnabled(e.target.checked)}
                    />
                    <span>Enable Repeat-Violation Escalation</span>
                  </label>
                  {escalationEnabled && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-zinc-400">Lookback Hours:</span>
                      <input
                        type="number"
                        min={1}
                        max={8760}
                        value={escalationWindowHours}
                        onChange={(e) => setEscalationWindowHours(Number(e.target.value))}
                        className="w-20 px-2 py-1 input-dark font-mono"
                      />
                    </div>
                  )}
                </div>

                {escalationEnabled && (
                  <div className="space-y-2">
                    {escalationSteps.map((step, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-lg bg-[#090b0f] border border-white/[0.06] text-xs"
                      >
                        <div className="col-span-2">
                          <span className="text-zinc-500 block text-[10px]">Offense #</span>
                          <input
                            type="number"
                            min={1}
                            value={step.offenseCount}
                            onChange={(e) => {
                              const next = [...escalationSteps];
                              next[idx] = { ...step, offenseCount: Number(e.target.value) };
                              setEscalationSteps(next);
                            }}
                            className="w-full px-2 py-1 input-dark font-mono"
                          />
                        </div>
                        <div className="col-span-4">
                          <span className="text-zinc-500 block text-[10px]">Action</span>
                          <select
                            value={step.actionType}
                            onChange={(e) => {
                              const nextType = e.target.value as PunishmentActionType;
                              const next = [...escalationSteps];
                              next[idx] = {
                                ...step,
                                actionType: nextType,
                                requiresApproval: SEVERE_SET.has(nextType)
                                  ? true
                                  : step.requiresApproval,
                              };
                              setEscalationSteps(next);
                            }}
                            className="w-full px-2 py-1 input-dark"
                          >
                            {ACTION_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <span className="text-zinc-500 block text-[10px]">Mins</span>
                          <input
                            type="number"
                            min={1}
                            disabled={step.actionType !== 'TIMEOUT' && step.actionType !== 'TEMP_BAN'}
                            value={step.durationMinutes ?? ''}
                            onChange={(e) => {
                              const next = [...escalationSteps];
                              next[idx] = {
                                ...step,
                                durationMinutes: e.target.value ? Number(e.target.value) : null,
                              };
                              setEscalationSteps(next);
                            }}
                            className="w-full px-2 py-1 input-dark font-mono disabled:opacity-40"
                          />
                        </div>
                        <div className="col-span-3 flex items-center gap-1.5 pt-3">
                          <input
                            type="checkbox"
                            disabled={SEVERE_SET.has(step.actionType)}
                            checked={SEVERE_SET.has(step.actionType) ? true : step.requiresApproval}
                            onChange={(e) => {
                              const next = [...escalationSteps];
                              next[idx] = { ...step, requiresApproval: e.target.checked };
                              setEscalationSteps(next);
                            }}
                          />
                          <span className="text-zinc-400">Admin Req</span>
                        </div>
                        <div className="col-span-1 pt-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setEscalationSteps(escalationSteps.filter((_, i) => i !== idx))
                            }
                            className="text-rose-400 hover:text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addStep}
                      className="text-xs text-zinc-300 hover:text-white px-3 py-1.5 rounded bg-white/[0.05] border border-white/[0.08]"
                    >
                      + Add Escalation Step
                    </button>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 text-zinc-300 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
                >
                  {editing ? 'Save Changes' : 'Create Policy'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
