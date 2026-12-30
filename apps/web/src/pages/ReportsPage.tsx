import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileText, Send } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import type { DailyReport, DailyReportSummary } from '../types.ts';

interface UserHistoryRow {
  discordUserId: string;
  username: string;
  displayName: string | null;
  totalMessages: number;
  totalViolations: number;
  totalTimeouts: number;
  activeTimeoutUntil: string | null;
  lastSeenAt: string;
}

export function ReportsPage() {
  const { canEditConfig } = useAuth();
  const [tab, setTab] = useState<'daily' | 'analytics' | 'users'>('daily');
  const [dailyReports, setDailyReports] = useState<DailyReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<DailyReport | null>(null);
  const [daysRange, setDaysRange] = useState<7 | 30>(7);
  const [analytics, setAnalytics] = useState<{
    summary: DailyReportSummary;
    dailyActivity: Array<{
      date: string;
      messagesMonitored: number;
      violationsDetected: number;
      punishmentsIssued: number;
    }>;
  } | null>(null);
  const [users, setUsers] = useState<UserHistoryRow[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [dailyRes, analyticsRes, usersRes] = await Promise.all([
        apiRequest<{ reports: DailyReport[] }>('/reports/daily'),
        apiRequest<{
          summary: DailyReportSummary;
          dailyActivity: Array<{
            date: string;
            messagesMonitored: number;
            violationsDetected: number;
            punishmentsIssued: number;
          }>;
        }>(`/reports/analytics?days=${daysRange}`),
        apiRequest<{ users: UserHistoryRow[] }>('/reports/users'),
      ]);
      setDailyReports(dailyRes.reports);
      setSelectedReport((prev) => prev ?? dailyRes.reports[0] ?? null);
      setAnalytics(analyticsRes);
      setUsers(usersRes.users);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports');
    }
  }, [daysRange]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const triggerManualReport = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await apiRequest<{ report: DailyReport }>('/reports/daily/generate', {
        method: 'POST',
        body: JSON.stringify({ publishToDiscord: true }),
      });
      await loadAll();
      setSelectedReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate daily report');
    } finally {
      setGenerating(false);
    }
  };

  const downloadReportJson = (report: DailyReport) => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `moderation-report-${report.reportDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Reports & Analytics</h1>
          <p className="text-sm text-zinc-400">
            Automated daily Discord reports, weekly/monthly statistics, AI accuracy, and user history.
          </p>
        </div>

        {canEditConfig && (
          <button
            disabled={generating}
            onClick={() => void triggerManualReport()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>{generating ? 'Generating...' : 'Generate & Publish Daily Report'}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="flex gap-2 border-b border-white/[0.08] pb-3">
        {[
          { id: 'daily', label: 'Daily Reports' },
          { id: 'analytics', label: 'Weekly & Monthly Analytics' },
          { id: 'users', label: 'User Violation History' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              tab === t.id
                ? 'bg-white text-zinc-950'
                : 'bg-white/[0.04] text-zinc-400 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'daily' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="panel-card p-4 space-y-2">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider px-1">
              Generated Reports
            </div>
            {dailyReports.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                No daily reports generated yet.
              </div>
            ) : (
              <div className="space-y-2">
                {dailyReports.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setSelectedReport(r)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      selectedReport?.id === r.id
                        ? 'bg-white/[0.08] border-white/20'
                        : 'bg-[#090b0f] border-white/[0.06] hover:border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-white font-medium">{r.reportDate}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          r.deliveryStatus === 'SENT'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : r.deliveryStatus === 'FAILED'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {r.deliveryStatus}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-1">
                      {r.summary.totalMessagesMonitored} msgs • {r.summary.totalViolationsDetected} violations
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-2 panel-card p-6 space-y-5">
            {!selectedReport ? (
              <div className="py-16 text-center text-xs text-zinc-500">
                Select or generate a daily report to inspect its metrics.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <div>
                    <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                      <FileText className="w-4 h-4 text-zinc-400" />
                      <span>Daily Report — {selectedReport.reportDate}</span>
                    </h2>
                    <div className="text-xs text-zinc-400 font-mono mt-0.5">
                      Timezone: {selectedReport.timezone} • Discord Delivery: {selectedReport.deliveryStatus}
                    </div>
                  </div>
                  <button
                    onClick={() => downloadReportJson(selectedReport)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-200 hover:bg-white/[0.1]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-zinc-500">Messages Monitored</div>
                    <div className="text-lg font-mono font-semibold text-white mt-1">
                      {selectedReport.summary.totalMessagesMonitored}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-zinc-500">Violations Detected</div>
                    <div className="text-lg font-mono font-semibold text-amber-300 mt-1">
                      {selectedReport.summary.totalViolationsDetected}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-zinc-500">Timeouts Issued</div>
                    <div className="text-lg font-mono font-semibold text-rose-300 mt-1">
                      {selectedReport.summary.totalTimeoutsIssued}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-zinc-500">Warnings Issued</div>
                    <div className="text-lg font-mono font-semibold text-white mt-1">
                      {selectedReport.summary.totalWarningsIssued}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-zinc-500">Pending Cases</div>
                    <div className="text-lg font-mono font-semibold text-sky-300 mt-1">
                      {selectedReport.summary.pendingModerationCases}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06]">
                    <div className="text-zinc-500">Admin Review Needed</div>
                    <div className="text-lg font-mono font-semibold text-amber-300 mt-1">
                      {selectedReport.summary.actionsRequiringAdminReview}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-lg bg-[#090b0f] border border-white/[0.06] space-y-2">
                    <div className="font-medium text-white">Most Violated Rules</div>
                    {selectedReport.summary.mostViolatedRules.length === 0 ? (
                      <div className="text-zinc-500">No violations recorded.</div>
                    ) : (
                      selectedReport.summary.mostViolatedRules.map((r) => (
                        <div key={r.ruleCode} className="flex justify-between text-zinc-300">
                          <span>
                            <code className="text-zinc-400">{r.ruleCode}</code> {r.ruleName}
                          </span>
                          <span className="font-mono text-white">{r.count}</span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="p-4 rounded-lg bg-[#090b0f] border border-white/[0.06] space-y-2">
                    <div className="font-medium text-white">Repeat Offenders</div>
                    {selectedReport.summary.repeatOffenders.length === 0 ? (
                      <div className="text-zinc-500">No repeat offenders on this date.</div>
                    ) : (
                      selectedReport.summary.repeatOffenders.map((u) => (
                        <div key={u.discordUserId} className="flex justify-between text-zinc-300">
                          <span>{u.discordUsername}</span>
                          <span className="font-mono text-amber-300">{u.violationCount}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setDaysRange(7)}
              className={`px-3 py-1.5 rounded text-xs font-medium ${
                daysRange === 7 ? 'bg-zinc-200 text-zinc-950' : 'bg-white/[0.05] text-zinc-400'
              }`}
            >
              Weekly (7 Days)
            </button>
            <button
              onClick={() => setDaysRange(30)}
              className={`px-3 py-1.5 rounded text-xs font-medium ${
                daysRange === 30 ? 'bg-zinc-200 text-zinc-950' : 'bg-white/[0.05] text-zinc-400'
              }`}
            >
              Monthly (30 Days)
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
            <div className="panel-card p-4">
              <div className="text-zinc-500">Avg AI Confidence</div>
              <div className="text-xl font-mono text-white mt-1">
                {(analytics.summary.aiStats.averageConfidence * 100).toFixed(1)}%
              </div>
            </div>
            <div className="panel-card p-4">
              <div className="text-zinc-500">Auto-Executed</div>
              <div className="text-xl font-mono text-sky-300 mt-1">
                {analytics.summary.aiStats.autoExecutedCount}
              </div>
            </div>
            <div className="panel-card p-4">
              <div className="text-zinc-500">Human Approved</div>
              <div className="text-xl font-mono text-rose-300 mt-1">
                {analytics.summary.aiStats.humanApprovedCount}
              </div>
            </div>
            <div className="panel-card p-4">
              <div className="text-zinc-500">False Positives</div>
              <div className="text-xl font-mono text-zinc-200 mt-1">
                {analytics.summary.aiStats.rejectedFalsePositiveCount}
              </div>
            </div>
            <div className="panel-card p-4">
              <div className="text-zinc-500">Reversed Actions</div>
              <div className="text-xl font-mono text-emerald-300 mt-1">
                {analytics.summary.aiStats.reversedCount}
              </div>
            </div>
          </div>

          <div className="panel-card p-5 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.dailyActivity}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="date" stroke="#71717a" fontSize={11} />
                <YAxis stroke="#71717a" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0e1015',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="messagesMonitored" name="Messages" fill="#3f3f46" radius={[4, 4, 0, 0]} />
                <Bar dataKey="violationsDetected" name="Violations" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="panel-card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#090b0f] text-xs text-zinc-400 border-b border-white/[0.08]">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Discord ID</th>
                <th className="px-4 py-3">Messages</th>
                <th className="px-4 py-3">Violations</th>
                <th className="px-4 py-3">Timeouts</th>
                <th className="px-4 py-3">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                    No user violation history recorded yet.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.discordUserId}>
                    <td className="px-4 py-3 text-white font-medium">{u.username}</td>
                    <td className="px-4 py-3 font-mono text-zinc-400">{u.discordUserId}</td>
                    <td className="px-4 py-3 font-mono">{u.totalMessages}</td>
                    <td className="px-4 py-3 font-mono text-amber-300">{u.totalViolations}</td>
                    <td className="px-4 py-3 font-mono text-rose-300">{u.totalTimeouts}</td>
                    <td className="px-4 py-3 font-mono text-zinc-500">{u.lastSeenAt}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
