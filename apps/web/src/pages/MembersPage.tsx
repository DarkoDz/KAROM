import React, { useCallback, useEffect, useState } from 'react';
import { History, Search, UserCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import type { ModerationCase } from '../types.ts';
import { CaseStatusBadge } from '../components/StatusBadge.tsx';

interface MemberListItem {
  discordUserId: string;
  username: string;
  displayName: string | null;
  totalMessages: number;
  totalViolations: number;
  totalTimeouts: number;
  activeTimeoutUntil: string | null;
  lastSeenAt: string;
}

interface MemberProfile {
  discordUserId: string;
  username: string;
  displayName: string | null;
  totalMessages: number;
  confirmedViolations: number;
  pendingCases: number;
  falsePositiveCount: number;
  warningCount: number;
  totalTimeouts: number;
  activeTimeoutUntil: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  usernameHistory: Array<{ id: string; username: string; displayName: string | null; observedAt: string }>;
  recentCases: ModerationCase[];
  adminNotes: Array<{ id: string; adminUsername: string; note: string; createdAt: string }>;
  factualSummary: string;
}

export function MembersPage() {
  const { canReviewCases } = useAuth();
  const [members, setMembers] = useState<MemberListItem[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<MemberProfile | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiRequest<{ members: MemberListItem[] }>(`/members${qs}`);
      setMembers(res.members);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members');
    }
  }, [search]);

  const loadProfile = useCallback(async (userId: string) => {
    try {
      const res = await apiRequest<{ profile: MemberProfile }>(`/members/${userId}`);
      setSelected(res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load member profile');
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !noteInput.trim()) return;
    try {
      await apiRequest(`/members/${selected.discordUserId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ note: noteInput.trim() }),
      });
      setNoteInput('');
      await loadProfile(selected.discordUserId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save note');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white tracking-tight">Member Intelligence</h1>
        <p className="text-sm text-zinc-400">
          Factual member moderation records, username history, false-positive tracking, and staff notes.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="panel-card p-4 space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search username or Discord ID..."
              className="w-full pl-8 pr-3 py-2 input-dark text-xs"
            />
          </div>

          <div className="space-y-1.5 max-h-[540px] overflow-y-auto">
            {members.length === 0 ? (
              <div className="text-xs text-zinc-500 text-center py-8">No observed members yet.</div>
            ) : (
              members.map((m) => (
                <button
                  key={m.discordUserId}
                  onClick={() => void loadProfile(m.discordUserId)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    selected?.discordUserId === m.discordUserId
                      ? 'bg-white/[0.08] border-white/20'
                      : 'bg-[#090b0f] border-white/[0.06] hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white">{m.username}</span>
                    <span className="font-mono text-zinc-400">{m.totalViolations} flags</span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                    {m.discordUserId} • {m.totalMessages} msgs
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-2 panel-card p-6 space-y-5">
          {!selected ? (
            <div className="py-20 text-center text-xs text-zinc-500">
              Select a member to inspect factual moderation history and notes.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between border-b border-white/[0.08] pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-zinc-400" />
                    <span>{selected.username}</span>
                  </h2>
                  <div className="text-xs font-mono text-zinc-500 mt-0.5">
                    ID: {selected.discordUserId} • Last Seen: {selected.lastSeenAt}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[#090b0f] border border-white/[0.06] text-xs text-zinc-300 leading-relaxed">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">
                  Factual Activity Summary
                </div>
                {selected.factualSummary}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                  <div className="text-zinc-500">Confirmed Violations</div>
                  <div className="text-lg font-mono text-rose-300 mt-1">
                    {selected.confirmedViolations}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                  <div className="text-zinc-500">Warnings</div>
                  <div className="text-lg font-mono text-white mt-1">{selected.warningCount}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                  <div className="text-zinc-500">Timeouts</div>
                  <div className="text-lg font-mono text-amber-300 mt-1">
                    {selected.totalTimeouts}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                  <div className="text-zinc-500">False Positives</div>
                  <div className="text-lg font-mono text-emerald-300 mt-1">
                    {selected.falsePositiveCount}
                  </div>
                </div>
              </div>

              {/* Username History */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  <span>Observed Username History</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selected.usernameHistory.map((h) => (
                    <span
                      key={h.id}
                      className="px-2.5 py-1 rounded bg-[#090b0f] border border-white/[0.06] text-[11px] font-mono text-zinc-300"
                    >
                      {h.username} ({h.observedAt.slice(0, 10)})
                    </span>
                  ))}
                </div>
              </div>

              {/* Recent Cases */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-400">Moderation Case History</div>
                {selected.recentCases.length === 0 ? (
                  <div className="text-xs text-zinc-500">No moderation cases recorded.</div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {selected.recentCases.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06] flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-zinc-200">
                            {c.caseNumber} • {c.ruleCodeSnapshot} ({c.ruleNameSnapshot})
                          </div>
                          <div className="text-zinc-500 truncate" dir="auto">
                            {c.originalMessage}
                          </div>
                        </div>
                        <CaseStatusBadge status={c.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Staff Notes */}
              <div className="space-y-3 pt-3 border-t border-white/[0.08]">
                <div className="text-xs font-medium text-zinc-400">Administrator Notes</div>
                <div className="space-y-2">
                  {selected.adminNotes.map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06] text-xs"
                    >
                      <div className="flex justify-between text-zinc-500 mb-1">
                        <span className="text-zinc-200 font-medium">{n.adminUsername}</span>
                        <span className="font-mono">{n.createdAt}</span>
                      </div>
                      <div className="text-zinc-300" dir="auto">
                        {n.note}
                      </div>
                    </div>
                  ))}
                </div>
                {canReviewCases && (
                  <form onSubmit={handleAddNote} className="flex gap-2">
                    <input
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add factual internal note about this member..."
                      className="flex-1 px-3 py-2 input-dark text-xs"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
                    >
                      Add Note
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
