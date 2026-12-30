import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Sparkles } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';

interface FeedbackItem {
  id: string;
  caseNumber?: string;
  ruleCodeSnapshot: string;
  adminUsername?: string | null;
  feedbackType: string;
  originalAction: string;
  finalAction: string;
  originalConfidence: number;
  aiModel: string;
  promptVersion: string;
  notes: string;
  useAsGuidance: boolean;
  messageExcerpt: string;
  createdAt: string;
}

interface FeedbackStats {
  totalFeedback: number;
  approvedCount: number;
  falsePositiveCount: number;
  overriddenCount: number;
  confirmedViolationCount: number;
  guidanceEnabledCount: number;
  accuracyEstimate: number;
  byRule: Array<{ ruleCode: string; total: number; falsePositives: number; overrides: number }>;
}

export function AiFeedbackPage() {
  const { canEditConfig } = useAuth();
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [stats, setStats] = useState<FeedbackStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [listRes, statsRes] = await Promise.all([
        apiRequest<{ feedback: FeedbackItem[] }>('/feedback?limit=100'),
        apiRequest<{ stats: FeedbackStats }>('/feedback/stats'),
      ]);
      setItems(listRes.feedback);
      setStats(statsRes.stats);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI feedback');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleGuidance = async (item: FeedbackItem) => {
    try {
      await apiRequest(`/feedback/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ useAsGuidance: !item.useAsGuidance }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update feedback guidance flag');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white tracking-tight">AI Feedback & Learning</h1>
        <p className="text-sm text-zinc-400">
          Human-verified decisions linked to model and prompt versions. Guidance examples never override hard security locks.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
          <div className="panel-card p-4">
            <div className="text-zinc-500">Total Reviews</div>
            <div className="text-xl font-mono text-white mt-1">{stats.totalFeedback}</div>
          </div>
          <div className="panel-card p-4">
            <div className="text-zinc-500">Accuracy Estimate</div>
            <div className="text-xl font-mono text-emerald-300 mt-1">{stats.accuracyEstimate}%</div>
          </div>
          <div className="panel-card p-4">
            <div className="text-zinc-500">False Positives</div>
            <div className="text-xl font-mono text-amber-300 mt-1">{stats.falsePositiveCount}</div>
          </div>
          <div className="panel-card p-4">
            <div className="text-zinc-500">Overrides</div>
            <div className="text-xl font-mono text-sky-300 mt-1">{stats.overriddenCount}</div>
          </div>
          <div className="panel-card p-4">
            <div className="text-zinc-500">Active Guidance</div>
            <div className="text-xl font-mono text-white mt-1">{stats.guidanceEnabledCount}</div>
          </div>
        </div>
      )}

      {stats && stats.byRule.length > 0 && (
        <div className="panel-card p-5 space-y-3">
          <div className="text-sm font-semibold text-white">Feedback Breakdown by Rule</div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.byRule}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="ruleCode" stroke="#71717a" fontSize={11} />
                <YAxis stroke="#71717a" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0e1015',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="total" name="Total" fill="#3f3f46" radius={[4, 4, 0, 0]} />
                <Bar dataKey="falsePositives" name="False Positives" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="overrides" name="Overrides" fill="#38bdf8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="panel-card overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#090b0f] text-zinc-400 border-b border-white/[0.08]">
            <tr>
              <th className="px-4 py-3">Case / Rule</th>
              <th className="px-4 py-3">Decision</th>
              <th className="px-4 py-3">Action Change</th>
              <th className="px-4 py-3">Model / Prompt</th>
              <th className="px-4 py-3">Excerpt</th>
              <th className="px-4 py-3">Guidance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                  No administrator feedback recorded yet. Review moderation cases to populate learning data.
                </td>
              </tr>
            ) : (
              items.map((f) => (
                <tr key={f.id}>
                  <td className="px-4 py-3 font-mono text-zinc-200">
                    <div>{f.caseNumber || f.id.slice(0, 8)}</div>
                    <div className="text-[10px] text-zinc-500">{f.ruleCodeSnapshot}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-amber-300">{f.feedbackType}</td>
                  <td className="px-4 py-3 font-mono text-zinc-300">
                    {f.originalAction} → {f.finalAction}
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-500">
                    {f.aiModel} • v{f.promptVersion}
                  </td>
                  <td className="px-4 py-3 max-w-xs truncate text-zinc-300" dir="auto">
                    {f.messageExcerpt}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      disabled={!canEditConfig}
                      onClick={() => void toggleGuidance(f)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-mono ${
                        f.useAsGuidance
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      {f.useAsGuidance ? 'Active' : 'Muted'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
