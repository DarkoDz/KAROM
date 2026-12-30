import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import type { AutoModMode, BotConfiguration } from '../types.ts';

const COMMON_TIMEZONES = [
  'UTC',
  'Africa/Casablanca',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Africa/Cairo',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
];

function ChannelListEditor({
  label,
  ids,
  onChange,
  syncedChannels,
  disabled,
}: {
  label: string;
  ids: string[];
  onChange: (next: string[]) => void;
  syncedChannels: BotConfiguration['guildChannels'];
  disabled?: boolean;
}) {
  const [manualId, setManualId] = useState('');

  const addManual = () => {
    const trimmed = manualId.trim();
    if (!/^\d{15,22}$/.test(trimmed)) return;
    if (!ids.includes(trimmed)) onChange([...ids, trimmed]);
    setManualId('');
  };

  const toggleSynced = (id: string) => {
    if (ids.includes(id)) {
      onChange(ids.filter((x) => x !== id));
    } else {
      onChange([...ids, id]);
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-zinc-300">{label}</label>
      {syncedChannels.length > 0 && (
        <div className="max-h-40 overflow-y-auto p-2 rounded-lg bg-[#090b0f] border border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {syncedChannels.map((ch) => (
            <label
              key={ch.id}
              className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer px-2 py-1 rounded hover:bg-white/[0.04]"
            >
              <input
                type="checkbox"
                disabled={disabled}
                checked={ids.includes(ch.id)}
                onChange={() => toggleSynced(ch.id)}
              />
              <span className="truncate">#{ch.name}</span>
            </label>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <input
          disabled={disabled}
          value={manualId}
          onChange={(e) => setManualId(e.target.value)}
          placeholder="Add channel Snowflake ID (e.g. 123456789012345678)"
          className="flex-1 px-3 py-1.5 input-dark text-xs font-mono"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={addManual}
          className="px-3 py-1.5 rounded bg-white/[0.08] text-xs text-white hover:bg-white/[0.15]"
        >
          Add ID
        </button>
      </div>

      {ids.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {ids.map((id) => {
            const match = syncedChannels.find((c) => c.id === id);
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-zinc-200"
              >
                <span>{match ? `#${match.name}` : id}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onChange(ids.filter((x) => x !== id))}
                    className="text-zinc-400 hover:text-white"
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function DiscordConfigPage() {
  const { canEditConfig } = useAuth();
  const [config, setConfig] = useState<BotConfiguration | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const res = await apiRequest<{ config: BotConfiguration }>('/discord-config');
      setConfig(res.config);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Discord config');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
    const es = new EventSource('/api/stream', { withCredentials: true });
    es.addEventListener('guild_metadata', () => void loadConfig());
    return () => es.close();
  }, [loadConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        monitoringEnabled: config.monitoringEnabled,
        monitorAllChannelsExceptExcluded: config.monitorAllChannelsExceptExcluded,
        monitoredChannelIds: config.monitoredChannelIds,
        excludedChannelIds: config.excludedChannelIds,
        modLogChannelId: config.modLogChannelId || null,
        dailyReportChannelId: config.dailyReportChannelId || null,
        immuneRoleIds: config.immuneRoleIds,
        sendDmOnPunishment: config.sendDmOnPunishment,
        logPendingReviewsToModChannel: config.logPendingReviewsToModChannel,
        spamProtectionEnabled: config.spamProtectionEnabled,
        spamBurstThreshold: config.spamBurstThreshold,
        spamWindowSeconds: config.spamWindowSeconds,
        spamDuplicateThreshold: config.spamDuplicateThreshold,
        autoModMode: config.autoModMode,
        dailyReportEnabled: config.dailyReportEnabled,
        dailyReportTime: config.dailyReportTime,
        dailyReportTimezone: config.dailyReportTimezone,
        messageRetentionDays: config.messageRetentionDays,
      };
      if (/^\d{15,22}$/.test(config.serverId)) {
        payload.serverId = config.serverId;
      }

      const res = await apiRequest<{ config: BotConfiguration }>('/discord-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setConfig(res.config);
      setMessage('Configuration saved and synced to Discord Bot.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncGuild = async () => {
    setSyncing(true);
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/discord-config/sync-guild', { method: 'POST' });
      setMessage('Requested channel & role metadata sync from the Discord Bot.');
      setTimeout(() => void loadConfig(), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handlePurge = async () => {
    if (!config) return;
    if (
      !window.confirm(
        `Purge raw message records older than ${config.messageRetentionDays} days according to retention policy?`
      )
    ) {
      return;
    }
    try {
      const res = await apiRequest<{ deletedRecords: number; anonymizedCases: number }>(
        '/discord-config/purge',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setMessage(
        `Retention purge complete: ${res.deletedRecords} message records deleted, ${res.anonymizedCases} closed cases anonymized.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purge failed');
    }
  };

  if (loading || !config) {
    return <div className="text-sm text-zinc-400">Loading Discord configuration...</div>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Discord Configuration</h1>
          <p className="text-sm text-zinc-400">
            Control monitored channels, bot behavior, daily report scheduling, and data retention.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canEditConfig && (
            <>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncGuild()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/[0.06] text-zinc-200 text-xs font-medium hover:bg-white/[0.1] border border-white/[0.08]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>Sync Server Channels</span>
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save & Sync Bot'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {message && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
          {message}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Server & Mode */}
      <div className="panel-card p-6 grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Discord Server ID (Guild ID)</label>
          <input
            disabled={!canEditConfig}
            value={config.serverId}
            onChange={(e) => setConfig({ ...config, serverId: e.target.value })}
            className="w-full px-3 py-2 input-dark font-mono text-xs"
          />
          {config.guildName && (
            <div className="text-[11px] text-zinc-500 mt-1">Connected Guild: {config.guildName}</div>
          )}
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">Automatic Moderation Mode</label>
          <select
            disabled={!canEditConfig}
            value={config.autoModMode}
            onChange={(e) => setConfig({ ...config, autoModMode: e.target.value as AutoModMode })}
            className="w-full px-3 py-2 input-dark text-xs"
          >
            <option value="off">Off (Disabled)</option>
            <option value="monitor_only">Monitor Only (Log flags, no Discord actions)</option>
            <option value="review_required">Review Required (Queue all cases for staff)</option>
            <option value="auto_enforce">Auto Enforce (Auto-execute high-confidence non-severe rules)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">Moderation Log Channel ID</label>
          {config.guildChannels.length > 0 ? (
            <select
              disabled={!canEditConfig}
              value={config.modLogChannelId || ''}
              onChange={(e) => setConfig({ ...config, modLogChannelId: e.target.value || null })}
              className="w-full px-3 py-2 input-dark text-xs"
            >
              <option value="">-- Not configured --</option>
              {config.guildChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name} ({c.id})
                </option>
              ))}
            </select>
          ) : (
            <input
              disabled={!canEditConfig}
              value={config.modLogChannelId || ''}
              onChange={(e) => setConfig({ ...config, modLogChannelId: e.target.value || null })}
              placeholder="Channel ID"
              className="w-full px-3 py-2 input-dark font-mono text-xs"
            />
          )}
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">Daily Report Channel ID</label>
          {config.guildChannels.length > 0 ? (
            <select
              disabled={!canEditConfig}
              value={config.dailyReportChannelId || ''}
              onChange={(e) =>
                setConfig({ ...config, dailyReportChannelId: e.target.value || null })
              }
              className="w-full px-3 py-2 input-dark text-xs"
            >
              <option value="">-- Not configured --</option>
              {config.guildChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name} ({c.id})
                </option>
              ))}
            </select>
          ) : (
            <input
              disabled={!canEditConfig}
              value={config.dailyReportChannelId || ''}
              onChange={(e) =>
                setConfig({ ...config, dailyReportChannelId: e.target.value || null })
              }
              placeholder="Channel ID"
              className="w-full px-3 py-2 input-dark font-mono text-xs"
            />
          )}
        </div>
      </div>

      {/* Channels */}
      <div className="panel-card p-6 space-y-5">
        <div className="flex flex-wrap gap-6 text-xs">
          <label className="flex items-center gap-2 text-zinc-200">
            <input
              type="checkbox"
              disabled={!canEditConfig}
              checked={config.monitoringEnabled}
              onChange={(e) => setConfig({ ...config, monitoringEnabled: e.target.checked })}
            />
            <span>Enable Message Monitoring</span>
          </label>
          <label className="flex items-center gap-2 text-zinc-200">
            <input
              type="checkbox"
              disabled={!canEditConfig}
              checked={config.monitorAllChannelsExceptExcluded}
              onChange={(e) =>
                setConfig({ ...config, monitorAllChannelsExceptExcluded: e.target.checked })
              }
            />
            <span>Monitor All Channels Except Excluded</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ChannelListEditor
            label="Monitored Channels"
            ids={config.monitoredChannelIds}
            onChange={(next) => setConfig({ ...config, monitoredChannelIds: next })}
            syncedChannels={config.guildChannels}
            disabled={!canEditConfig || config.monitorAllChannelsExceptExcluded}
          />
          <ChannelListEditor
            label="Excluded Channels (Always Ignored)"
            ids={config.excludedChannelIds}
            onChange={(next) => setConfig({ ...config, excludedChannelIds: next })}
            syncedChannels={config.guildChannels}
            disabled={!canEditConfig}
          />
        </div>
      </div>

      {/* Bot Behavior & Anti-Spam */}
      <div className="panel-card p-6 space-y-4">
        <h2 className="text-sm font-semibold text-white">Bot Behavior & Anti-Spam Thresholds</h2>
        <div className="flex flex-wrap gap-6 text-xs">
          <label className="flex items-center gap-2 text-zinc-300">
            <input
              type="checkbox"
              disabled={!canEditConfig}
              checked={config.sendDmOnPunishment}
              onChange={(e) => setConfig({ ...config, sendDmOnPunishment: e.target.checked })}
            />
            <span>Send Bilingual DM Notice on Punishment</span>
          </label>
          <label className="flex items-center gap-2 text-zinc-300">
            <input
              type="checkbox"
              disabled={!canEditConfig}
              checked={config.logPendingReviewsToModChannel}
              onChange={(e) =>
                setConfig({ ...config, logPendingReviewsToModChannel: e.target.checked })
              }
            />
            <span>Notify Mod Log Channel for Pending Reviews</span>
          </label>
          <label className="flex items-center gap-2 text-zinc-300">
            <input
              type="checkbox"
              disabled={!canEditConfig}
              checked={config.spamProtectionEnabled}
              onChange={(e) => setConfig({ ...config, spamProtectionEnabled: e.target.checked })}
            />
            <span>Enable Spam & Repeat Signal Detection</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2">
          <div>
            <label className="block text-zinc-400 mb-1">Burst Message Threshold</label>
            <input
              type="number"
              min={2}
              max={50}
              disabled={!canEditConfig}
              value={config.spamBurstThreshold}
              onChange={(e) =>
                setConfig({ ...config, spamBurstThreshold: Number(e.target.value) })
              }
              className="w-full px-3 py-2 input-dark font-mono"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1">Burst Window (Seconds)</label>
            <input
              type="number"
              min={2}
              max={120}
              disabled={!canEditConfig}
              value={config.spamWindowSeconds}
              onChange={(e) =>
                setConfig({ ...config, spamWindowSeconds: Number(e.target.value) })
              }
              className="w-full px-3 py-2 input-dark font-mono"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1">Duplicate Message Threshold</label>
            <input
              type="number"
              min={2}
              max={20}
              disabled={!canEditConfig}
              value={config.spamDuplicateThreshold}
              onChange={(e) =>
                setConfig({ ...config, spamDuplicateThreshold: Number(e.target.value) })
              }
              className="w-full px-3 py-2 input-dark font-mono"
            />
          </div>
        </div>
      </div>

      {/* Daily Reporting Schedule & Data Retention */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="panel-card p-6 space-y-4 text-xs">
          <h2 className="text-sm font-semibold text-white">Daily Reporting Schedule</h2>
          <label className="flex items-center gap-2 text-zinc-300">
            <input
              type="checkbox"
              disabled={!canEditConfig}
              checked={config.dailyReportEnabled}
              onChange={(e) => setConfig({ ...config, dailyReportEnabled: e.target.checked })}
            />
            <span>Automatically Generate & Publish Daily Reports</span>
          </label>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-zinc-400 mb-1">Report Time (24h HH:MM)</label>
              <input
                type="time"
                disabled={!canEditConfig}
                value={config.dailyReportTime}
                onChange={(e) => setConfig({ ...config, dailyReportTime: e.target.value })}
                className="w-full px-3 py-2 input-dark font-mono"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Timezone (IANA)</label>
              <select
                disabled={!canEditConfig}
                value={config.dailyReportTimezone}
                onChange={(e) => setConfig({ ...config, dailyReportTimezone: e.target.value })}
                className="w-full px-3 py-2 input-dark"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="panel-card p-6 space-y-4 text-xs">
          <h2 className="text-sm font-semibold text-white">Message Retention & Privacy Policy</h2>
          <div className="flex items-end gap-4">
            <div className="flex-1">
              <label className="block text-zinc-400 mb-1">Raw Message Retention (Days)</label>
              <input
                type="number"
                min={1}
                max={3650}
                disabled={!canEditConfig}
                value={config.messageRetentionDays}
                onChange={(e) =>
                  setConfig({ ...config, messageRetentionDays: Number(e.target.value) })
                }
                className="w-full px-3 py-2 input-dark font-mono"
              />
            </div>
            {canEditConfig && (
              <button
                type="button"
                onClick={() => void handlePurge()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Purge Expired Data</span>
              </button>
            )}
          </div>
          <p className="text-zinc-500">
            Expired raw message excerpts and context snapshots are purged/redacted while preserving aggregate statistics and audit records.
          </p>
        </div>

        <div className="panel-card p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Result Message GIF / صورة GIF لرسائل النتائج
              </h2>
              <p className="text-zinc-500">
                Configurable animated GIF shown inside moderation result embeds (saved to backend).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEditConfig}
                checked={Boolean(config.resultGifEnabled)}
                onChange={(e) =>
                  setConfig({ ...config, resultGifEnabled: e.target.checked })
                }
              />
              <span>{config.resultGifEnabled ? 'Enabled / مفعّل' : 'Disabled / معطّل'}</span>
            </label>
          </div>

          <div className="space-y-2">
            <label className="block text-zinc-400">GIF URL (https://...)</label>
            <input
              type="url"
              disabled={!canEditConfig || !config.resultGifEnabled}
              value={config.resultGifUrl ?? ''}
              onChange={(e) =>
                setConfig({ ...config, resultGifUrl: e.target.value || null })
              }
              placeholder="https://media.giphy.com/..."
              className="w-full px-3 py-2 input-dark font-mono"
            />
          </div>

          {config.resultGifEnabled && config.resultGifUrl && (
            <div className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.08] space-y-2">
              <div className="text-[11px] text-zinc-400">Preview / معاينة</div>
              <img
                src={config.resultGifUrl}
                alt="Result Embed GIF Preview"
                className="max-h-48 rounded-md border border-white/[0.06] object-contain"
              />
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
