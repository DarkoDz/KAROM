import React, { useCallback, useEffect, useState } from 'react';
import { FlaskConical, KeyRound, Lock, Save } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import type { AiConfiguration, AiProvider, AutoModMode } from '../types.ts';

const PROVIDER_DEFAULT_MODELS: Record<AiProvider, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  anthropic: ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'],
  groq: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'qwen/qwen3-32b'],
  custom: ['llama-3.3-70b-versatile', 'qwen2.5-72b-instruct'],
};

export function AiConfigPage() {
  const { canEditConfig } = useAuth();
  const [config, setConfig] = useState<AiConfiguration | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Dry-run sandbox tester
  const [testMessage, setTestMessage] = useState('');
  const [testContext, setTestContext] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<Record<string, unknown> | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const res = await apiRequest<{ config: AiConfiguration }>('/ai-config');
      setConfig(res.config);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI configuration');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<{ config: AiConfiguration }>('/ai-config', {
        method: 'PUT',
        body: JSON.stringify({
          provider: config.provider,
          model: config.model,
          customBaseUrl: config.provider === 'custom' ? config.customBaseUrl : null,
          autoActionMinConfidence: config.autoActionMinConfidence,
          reviewMinConfidence: config.reviewMinConfidence,
          autoModMode: config.autoModMode,
          contextWindowSize: config.contextWindowSize,
          detectionLanguage: config.detectionLanguage,
          evaluationScope: config.evaluationScope,
          requireReviewForFirstOffense: config.requireReviewForFirstOffense,
          requireReviewForHighSeverity: config.requireReviewForHighSeverity,
        }),
      });
      setConfig(res.config);
      setMessage('AI Moderation Engine settings saved and synced.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save AI configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleSandboxTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testMessage.trim()) return;
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const contextLines = testContext
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [author, ...rest] = line.split(':');
          return rest.length > 0
            ? { authorUsername: author.trim(), content: rest.join(':').trim() }
            : { authorUsername: 'Teammate', content: line };
        });

      const res = await apiRequest<Record<string, unknown>>('/ai-config/sandbox-test', {
        method: 'POST',
        body: JSON.stringify({
          message: testMessage,
          contextMessages: contextLines,
        }),
      });
      setTestResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sandbox evaluation failed');
    } finally {
      setTesting(false);
    }
  };

  if (loading || !config) {
    return <div className="text-sm text-zinc-400">Loading AI engine configuration...</div>;
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white tracking-tight">AI Moderation Engine</h1>
            <p className="text-sm text-zinc-400">
              Configure provider, model, confidence thresholds, context window, and safety guardrails.
            </p>
          </div>

          {canEditConfig && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save AI Settings'}</span>
            </button>
          )}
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

        {/* Server-side API Key Status */}
        <div className="panel-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <KeyRound className="w-4 h-4 text-zinc-400" />
            <span>Server-Side Provider Key Status (Never Exposed to Browser)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {(['openai', 'gemini', 'anthropic', 'groq', 'custom'] as AiProvider[]).map((prov) => {
              const configured = Boolean(config.providerStatusMap?.[prov]);
              return (
                <div
                  key={prov}
                  className="p-3 rounded-lg bg-[#090b0f] border border-white/[0.06] flex items-center justify-between"
                >
                  <span className="uppercase font-mono text-zinc-300">{prov}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                      configured
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-zinc-800 text-zinc-500'
                    }`}
                  >
                    {configured ? 'Key Set' : 'Missing'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Provider & Thresholds */}
        <div className="panel-card p-6 grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">AI Provider</label>
            <select
              disabled={!canEditConfig}
              value={config.provider}
              onChange={(e) => {
                const nextProv = e.target.value as AiProvider;
                setConfig({
                  ...config,
                  provider: nextProv,
                  model: PROVIDER_DEFAULT_MODELS[nextProv][0],
                });
              }}
              className="w-full px-3 py-2 input-dark"
            >
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="groq">Groq</option>
              <option value="custom">Custom OpenAI-Compatible</option>
            </select>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">AI Model</label>
            <input
              disabled={!canEditConfig}
              list="model-suggestions"
              value={config.model}
              onChange={(e) => setConfig({ ...config, model: e.target.value })}
              className="w-full px-3 py-2 input-dark font-mono"
            />
            <datalist id="model-suggestions">
              {PROVIDER_DEFAULT_MODELS[config.provider].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>

          {config.provider === 'custom' && (
            <div className="md:col-span-2">
              <label className="block text-zinc-400 mb-1">Custom OpenAI-Compatible Base URL</label>
              <input
                disabled={!canEditConfig}
                value={config.customBaseUrl || ''}
                onChange={(e) => setConfig({ ...config, customBaseUrl: e.target.value || null })}
                placeholder="https://api.groq.com/openai/v1"
                className="w-full px-3 py-2 input-dark font-mono"
              />
            </div>
          )}

          <div>
            <label className="block text-zinc-400 mb-1">
              Auto-Punishment Confidence Threshold:{' '}
              <strong className="text-white font-mono">
                {(config.autoActionMinConfidence * 100).toFixed(0)}%
              </strong>
            </label>
            <input
              type="range"
              min={0.5}
              max={1}
              step={0.01}
              disabled={!canEditConfig}
              value={config.autoActionMinConfidence}
              onChange={(e) =>
                setConfig({ ...config, autoActionMinConfidence: Number(e.target.value) })
              }
              className="w-full accent-white"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">
              Human Review Queue Threshold:{' '}
              <strong className="text-white font-mono">
                {(config.reviewMinConfidence * 100).toFixed(0)}%
              </strong>
            </label>
            <input
              type="range"
              min={0.1}
              max={0.99}
              step={0.01}
              disabled={!canEditConfig}
              value={config.reviewMinConfidence}
              onChange={(e) =>
                setConfig({ ...config, reviewMinConfidence: Number(e.target.value) })
              }
              className="w-full accent-white"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Automatic Moderation Mode</label>
            <select
              disabled={!canEditConfig}
              value={config.autoModMode}
              onChange={(e) => setConfig({ ...config, autoModMode: e.target.value as AutoModMode })}
              className="w-full px-3 py-2 input-dark"
            >
              <option value="off">Off</option>
              <option value="monitor_only">Monitor Only</option>
              <option value="review_required">Human Review Required</option>
              <option value="auto_enforce">Auto Enforce (Confidence + Policy Gated)</option>
            </select>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Conversation Context Window (Messages)</label>
            <input
              type="number"
              min={1}
              max={30}
              disabled={!canEditConfig}
              value={config.contextWindowSize}
              onChange={(e) => setConfig({ ...config, contextWindowSize: Number(e.target.value) })}
              className="w-full px-3 py-2 input-dark font-mono"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Detection Language</label>
            <select
              disabled={!canEditConfig}
              value={config.detectionLanguage}
              onChange={(e) =>
                setConfig({
                  ...config,
                  detectionLanguage: e.target.value as AiConfiguration['detectionLanguage'],
                })
              }
              className="w-full px-3 py-2 input-dark"
            >
              <option value="bilingual_ar_en">Bilingual (Arabic + English)</option>
              <option value="auto">Auto Detect</option>
              <option value="en">English Only</option>
              <option value="ar">Arabic Only</option>
            </select>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Message Evaluation Scope</label>
            <select
              disabled={!canEditConfig}
              value={config.evaluationScope}
              onChange={(e) =>
                setConfig({
                  ...config,
                  evaluationScope: e.target.value as AiConfiguration['evaluationScope'],
                })
              }
              className="w-full px-3 py-2 input-dark"
            >
              <option value="all_messages">All Monitored Messages</option>
              <option value="smart_prefilter">Skip Micro-Greetings (&le;3 chars, no flags)</option>
            </select>
          </div>

          <div className="md:col-span-2 pt-2 border-t border-white/[0.08] space-y-2.5">
            <div className="text-zinc-300 font-medium">Review Guardrails</div>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={config.requireReviewForFirstOffense}
                  onChange={(e) =>
                    setConfig({ ...config, requireReviewForFirstOffense: e.target.checked })
                  }
                />
                <span>Always Require Human Review on First Offense</span>
              </label>
              <label className="flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={config.requireReviewForHighSeverity}
                  onChange={(e) =>
                    setConfig({ ...config, requireReviewForHighSeverity: e.target.checked })
                  }
                />
                <span>Require Admin Review for HIGH / CRITICAL Rules</span>
              </label>
              <div className="inline-flex items-center gap-1.5 text-amber-300">
                <Lock className="w-3.5 h-3.5" />
                <span>Permanent Bans & Kicks ALWAYS Require Administrator Approval</span>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Live Dry-Run Policy Tester */}
      {canEditConfig && (
        <form onSubmit={handleSandboxTest} className="panel-card p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">
              Policy Dry-Run Simulator (Testing Only — Does Not Affect Discord or Metrics)
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-zinc-400 mb-1">
                Prior Context Lines (optional, format: User: message)
              </label>
              <textarea
                rows={3}
                dir="auto"
                value={testContext}
                onChange={(e) => setTestContext(e.target.value)}
                placeholder={'Player1: gg close match!\nPlayer2: haha yeah I missed the shot'}
                className="w-full px-3 py-2 input-dark"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Test Message (Arabic or English)</label>
              <textarea
                required
                rows={3}
                dir="auto"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder="Enter a sample message to test against your active configured rules..."
                className="w-full px-3 py-2 input-dark"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={testing}
            className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-medium border border-white/[0.1]"
          >
            {testing ? 'Evaluating with Active Rules...' : 'Run AI Dry-Run Evaluation'}
          </button>

          {testResult && (
            <pre className="p-4 rounded-lg bg-[#090b0f] border border-white/[0.08] text-xs font-mono text-zinc-200 overflow-x-auto">
              {JSON.stringify(testResult, null, 2)}
            </pre>
          )}
        </form>
      )}
    </div>
  );
}
