import React, { useCallback, useEffect, useState } from 'react';
import { Shield, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth, type AdminProfile, type AdminRole } from '../contexts/AuthContext.tsx';
import type { AuditLog } from '../types.ts';

export function SecurityPage() {
  const { isOwner, admin: currentAdmin } = useAuth();
  const [admins, setAdmins] = useState<AdminProfile[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [discordUserId, setDiscordUserId] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<AdminRole>('MODERATOR');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [adminsRes, logsRes] = await Promise.all([
        apiRequest<{ admins: AdminProfile[] }>('/admins'),
        apiRequest<{ logs: AuditLog[] }>('/audit-logs?limit=100'),
      ]);
      setAdmins(adminsRes.admins);
      setLogs(logsRes.logs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restricted to Admin/Owner roles');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/admins', {
        method: 'POST',
        body: JSON.stringify({ discordUserId, username, role }),
      });
      setDiscordUserId('');
      setUsername('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add administrator');
    }
  };

  const handleUpdateAdmin = async (id: string, patch: { role?: AdminRole; isActive?: boolean }) => {
    try {
      await apiRequest(`/admins/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update administrator');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white tracking-tight">Security, RBAC & Audit Logs</h1>
        <p className="text-sm text-zinc-400">
          Manage authorized Discord administrators and trace every configuration and moderation change.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Administrators */}
      <div className="panel-card p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Shield className="w-4 h-4 text-zinc-400" />
          <span>Authorized Administrators</span>
        </div>

        {isOwner && (
          <form onSubmit={handleAddAdmin} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input
              required
              value={discordUserId}
              onChange={(e) => setDiscordUserId(e.target.value)}
              placeholder="Discord User ID"
              className="px-3 py-2 input-dark font-mono"
            />
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Discord Username"
              className="px-3 py-2 input-dark"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRole)}
              className="px-3 py-2 input-dark"
            >
              <option value="OWNER">OWNER</option>
              <option value="ADMIN">ADMIN</option>
              <option value="MODERATOR">MODERATOR</option>
              <option value="VIEWER">VIEWER</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white text-zinc-950 font-semibold hover:bg-zinc-200"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Authorize Discord User</span>
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#090b0f] text-zinc-400 border-b border-white/[0.08]">
              <tr>
                <th className="px-3 py-2.5">Username</th>
                <th className="px-3 py-2.5">Discord ID</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {admins.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2.5 text-white font-medium">{a.username}</td>
                  <td className="px-3 py-2.5 font-mono text-zinc-400">{a.discordUserId}</td>
                  <td className="px-3 py-2.5">
                    {isOwner && a.id !== currentAdmin?.id ? (
                      <select
                        value={a.role}
                        onChange={(e) =>
                          void handleUpdateAdmin(a.id, { role: e.target.value as AdminRole })
                        }
                        className="px-2 py-1 input-dark font-mono"
                      >
                        <option value="OWNER">OWNER</option>
                        <option value="ADMIN">ADMIN</option>
                        <option value="MODERATOR">MODERATOR</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                    ) : (
                      <span className="font-mono text-zinc-200">{a.role}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {isOwner && a.id !== currentAdmin?.id ? (
                      <button
                        onClick={() => void handleUpdateAdmin(a.id, { isActive: !a.isActive })}
                        className={`px-2 py-0.5 rounded font-mono ${
                          a.isActive
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {a.isActive ? 'ACTIVE' : 'DISABLED'}
                      </button>
                    ) : (
                      <span className="font-mono text-emerald-300">
                        {a.isActive ? 'ACTIVE' : 'DISABLED'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-zinc-500">
                    {a.lastLoginAt || 'Never'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="panel-card overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-white">Traceable Audit Log</h2>
        </div>
        <div className="overflow-x-auto max-h-[480px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#090b0f] text-zinc-400 border-b border-white/[0.08] sticky top-0">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entity</th>
                <th className="px-4 py-2.5">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-mono text-zinc-500 whitespace-nowrap">
                    {l.createdAt}
                  </td>
                  <td className="px-4 py-2.5 text-zinc-200">
                    {l.actorUsername}{' '}
                    <span className="text-[10px] font-mono text-zinc-500">({l.actorType})</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-amber-300">{l.action}</td>
                  <td className="px-4 py-2.5 font-mono text-zinc-400">
                    {l.entityType}
                    {l.entityId ? `:${l.entityId.slice(0, 8)}` : ''}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-zinc-500">{l.ipAddress || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
