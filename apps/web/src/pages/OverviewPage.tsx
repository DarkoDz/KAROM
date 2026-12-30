import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Bot, CheckCircle2, Eye, Gavel, MessageSquare } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import type { BotConnectionState, ModerationCase } from '../types.ts';
import { CaseStatusBadge } from '../components/StatusBadge.tsx';

interface OverviewResponse {
  serverId: string;
  botStatus: {
    online: boolean;
    connectionState?: BotConnectionState;
    disconnectReason?: string | null;
    lastActivityAt?: string | null;
    latencyMs: number | null;
    username: string | null;
    guildName: string | null;
    lastHeartbeatAt: string | null;
    autoModMode: string;
    monitoringEnabled: boolean;
  };
  metrics: {
    totalMessagesMonitored: number;
    totalViolationsDetected: number;
    totalPunishmentsExecuted: number;
    pendingReviews: number;
    dailyActivity: Array<{
      date: string;
      messagesMonitored: number;
      violationsDetected: number;
      punishmentsIssued: number;
    }>;
    mostViolatedRules: Array<{ ruleCode: string; ruleName: string; count: number }>;
  };
  recentCases: ModerationCase[];
}

export function OverviewPage() {
  const { t } = useLanguage();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<OverviewResponse>('/overview');
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    const es = new EventSource('/api/stream', { withCredentials: true });
    const refresh = () => void loadOverview();
    es.addEventListener('bot_status', refresh);
    es.addEventListener('new_case', refresh);
    es.addEventListener('case_updated', refresh);
    return () => es.close();
  }, [loadOverview]);

  if (loading) {
    return <div className="text-sm text-zinc-400">Loading command center telemetry...</div>;
  }

  if (error || !data) {
    return (
      <div className="panel-card p-6 text-sm text-rose-300 border-rose-500/30">
        {error || 'Unable to load overview'}
      </div>
    );
  }

  const { botStatus, metrics, recentCases } = data;
  const connState: BotConnectionState =
    botStatus.connectionState ?? (botStatus.online ? 'online' : 'offline');
  const connMeta: Record<BotConnectionState, { label: string; dot: string; text: string }> = {
    online: { label: t('متصل (Online)', 'Online'), dot: 'bg-emerald-400 animate-pulse', text: 'text-emerald-300' },
    reconnecting: { label: t('إعادة اتصال (Reconnecting)', 'Reconnecting'), dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' },
    offline: { label: t('غير متصل (Offline)', 'Offline'), dot: 'bg-rose-500', text: 'text-rose-300' },
    unknown: { label: t('غير معروف (Unknown)', 'Unknown'), dot: 'bg-zinc-500', text: 'text-zinc-300' },
  };
  const activeConn = connMeta[connState] ?? connMeta.unknown;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">
            {t('نظرة عامة على النظام', 'System Overview')}
          </h1>
          <p className="text-sm text-zinc-400">
            {t(
              'حالة البوت الفعلية، الاتصال، وإحصائيات الإشراف والقضايا.',
              'Real-time Discord League moderation status, telemetry, and active cases.'
            )}
          </p>
        </div>

        <div className="panel-card px-4 py-2.5 flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-zinc-400" />
            <span className="text-zinc-400">{t('السيرفر:', 'Guild:')}</span>
            <span className="text-white font-medium">{botStatus.guildName || data.serverId}</span>
          </div>
          <span className="text-zinc-700">|</span>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${activeConn.dot}`} />
            <span className={`font-medium ${activeConn.text}`}>{activeConn.label}</span>
          </div>
          <span className="text-zinc-700">|</span>
          <div className="text-zinc-400">
            {t('آخر Heartbeat:', 'Last Heartbeat:')}{' '}
            <span className="font-mono text-zinc-200">
              {botStatus.lastHeartbeatAt
                ? new Date(
                    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(botStatus.lastHeartbeatAt)
                      ? botStatus.lastHeartbeatAt.replace(' ', 'T') + 'Z'
                      : botStatus.lastHeartbeatAt
                  ).toLocaleString()
                : '—'}
            </span>
          </div>
          {botStatus.disconnectReason && (
            <>
              <span className="text-zinc-700">|</span>
              <div className="text-amber-300">
                {t('السبب:', 'Reason:')} {botStatus.disconnectReason}
              </div>
            </>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="panel-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Messages Monitored</span>
            <MessageSquare className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono">
            {metrics.totalMessagesMonitored.toLocaleString()}
          </div>
          <div className="text-[11px] text-zinc-500">
            Monitoring: {botStatus.monitoringEnabled ? 'Active' : 'Paused'}
          </div>
        </div>

        <div className="panel-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Violations Detected</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono">
            {metrics.totalViolationsDetected.toLocaleString()}
          </div>
          <div className="text-[11px] text-zinc-500">AI policy matches recorded</div>
        </div>

        <div className="panel-card p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Punishments Executed</span>
            <Gavel className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono">
            {metrics.totalPunishmentsExecuted.toLocaleString()}
          </div>
          <div className="text-[11px] text-zinc-500">Warnings, timeouts & bans</div>
        </div>

        <Link
          to="/cases?status=PENDING_REVIEW"
          className="panel-card p-5 space-y-2 hover:border-white/20 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Pending Human Reviews</span>
            <Eye className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono">
            {metrics.pendingReviews.toLocaleString()}
          </div>
          <div className="text-[11px] text-zinc-400">Click to open review queue →</div>
        </Link>
      </div>

      {/* Charts & Top Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 panel-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Daily Moderation Activity</h2>
              <p className="text-xs text-zinc-500">Messages monitored vs violations & punishments (last 14 days)</p>
            </div>
          </div>

          <div className="h-64 w-full">
            {metrics.dailyActivity.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-zinc-500 border border-dashed border-white/[0.08] rounded-lg">
                No message activity recorded yet. Connect the Discord bot to begin tracking.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.dailyActivity}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" stroke="#71717a" fontSize={11} />
                  <YAxis stroke="#71717a" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0e1015',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f4f4f5',
                    }}
                  />
                  <Bar dataKey="messagesMonitored" name="Messages" fill="#3f3f46" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="violationsDetected" name="Violations" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="punishmentsIssued" name="Punishments" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="panel-card p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Most Violated Rules</h2>
            <p className="text-xs text-zinc-500">Verified rule triggers across the server</p>
          </div>

          {metrics.mostViolatedRules.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500 border border-dashed border-white/[0.08] rounded-lg">
              No rule violations recorded yet.
            </div>
          ) : (
            <div className="space-y-3">
              {metrics.mostViolatedRules.map((r) => (
                <div
                  key={r.ruleCode}
                  className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-zinc-400">{r.ruleCode}</div>
                    <div className="text-sm text-zinc-100 truncate">{r.ruleName}</div>
                  </div>
                  <div className="text-sm font-mono font-semibold text-white px-2.5 py-1 rounded bg-white/[0.05]">
                    {r.count}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Moderation Cases */}
      <div className="panel-card overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Recent Moderation Cases</h2>
            <p className="text-xs text-zinc-500">Latest real-time AI classifications and moderator reviews</p>
          </div>
          <Link
            to="/cases"
            className="text-xs text-zinc-300 hover:text-white px-3 py-1.5 rounded-md bg-white/[0.05] border border-white/[0.08]"
          >
            View All Cases
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#090b0f] text-xs text-zinc-400 border-b border-white/[0.08]">
              <tr>
                <th className="px-5 py-3 font-medium">Case ID</th>
                <th className="px-5 py-3 font-medium">User</th>
                <th className="px-5 py-3 font-medium">Rule</th>
                <th className="px-5 py-3 font-medium">Confidence</th>
                <th className="px-5 py-3 font-medium">Action</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {recentCases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-xs text-zinc-500">
                    <div className="flex flex-col items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-zinc-600" />
                      <span>No moderation cases recorded yet.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                recentCases.map((c) => (
                  <tr key={c.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-5 py-3 font-mono text-xs text-zinc-200">
                      <Link to={`/cases?open=${c.id}`} className="hover:underline">
                        {c.caseNumber}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      <div className="text-zinc-100">{c.discordUsername}</div>
                      <div className="text-[11px] font-mono text-zinc-500">#{c.channelName}</div>
                    </td>
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs text-zinc-400 mr-1.5">{c.ruleCodeSnapshot}</span>
                      <span className="text-zinc-200">{c.ruleNameSnapshot}</span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-zinc-300">
                      {(c.confidenceScore * 100).toFixed(0)}%
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-zinc-300">{c.actionTaken}</td>
                    <td className="px-5 py-3">
                      <CaseStatusBadge status={c.status} />
                    </td>
                    <td className="px-5 py-3 text-xs text-zinc-500 font-mono">
                      {new Date(c.createdAt + 'Z').toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
