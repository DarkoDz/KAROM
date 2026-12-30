import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

type TemplateKey = 'WARNING' | 'TIMEOUT';

interface TemplateField {
  name: string;
  value: string;
  inline: boolean;
}

interface EmbedTemplate {
  id: string;
  serverId: string;
  templateKey: TemplateKey;
  enabled: boolean;
  colorHex: string;
  contentText: string;
  title: string;
  description: string;
  footerText: string;
  botName: string;
  botAvatarUrl: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  fields: TemplateField[];
}

const VARIABLES = ['[user]', '[case_number]', '[reason]', '[admin]', '[server]', '[duration]'];

function applyPreviewVars(text: string): string {
  return (text || '')
    .replace(/\[user\]/gi, '@PlayerOne')
    .replace(/\[case_number\]/gi, 'CASE-2026-00104')
    .replace(/\[reason\]/gi, 'مخالفة قوانين السيرفر / Rule Violation')
    .replace(/\[admin\]/gi, 'AdminModerator')
    .replace(/\[server\]/gi, 'AFL Private League')
    .replace(/\[duration\]/gi, '15 دقيقة');
}

export function EmbedEditorPage() {
  const { canEditConfig } = useAuth();
  const { t } = useLanguage();
  const [templates, setTemplates] = useState<EmbedTemplate[]>([]);
  const [activeKey, setActiveKey] = useState<TemplateKey>('WARNING');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await apiRequest<{ templates: EmbedTemplate[] }>('/embed-templates');
      setTemplates(res.templates);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const current = templates.find((tpl) => tpl.templateKey === activeKey);

  const updateCurrent = (patch: Partial<EmbedTemplate>) => {
    setTemplates((prev) =>
      prev.map((tpl) => (tpl.templateKey === activeKey ? { ...tpl, ...patch } : tpl))
    );
  };

  const addField = () => {
    if (!current) return;
    updateCurrent({
      fields: [...current.fields, { name: 'حقل جديد', value: '[reason]', inline: true }],
    });
  };

  const moveField = (idx: number, dir: -1 | 1) => {
    if (!current) return;
    const target = idx + dir;
    if (target < 0 || target >= current.fields.length) return;
    const next = [...current.fields];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    updateCurrent({ fields: next });
  };

  const removeField = (idx: number) => {
    if (!current) return;
    updateCurrent({ fields: current.fields.filter((_, i) => i !== idx) });
  };

  const updateField = (idx: number, patch: Partial<TemplateField>) => {
    if (!current) return;
    updateCurrent({
      fields: current.fields.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<{ template: EmbedTemplate }>(
        `/embed-templates/${current.templateKey}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            enabled: current.enabled,
            colorHex: current.colorHex,
            contentText: current.contentText,
            title: current.title,
            description: current.description,
            footerText: current.footerText,
            botName: current.botName,
            botAvatarUrl: current.botAvatarUrl || null,
            imageUrl: current.imageUrl || null,
            thumbnailUrl: current.thumbnailUrl || null,
            fields: current.fields,
          }),
        }
      );
      setTemplates((prev) =>
        prev.map((tpl) => (tpl.templateKey === current.templateKey ? res.template : tpl))
      );
      setMessage(t('تم حفظ القالب ومزامنته للسيرفر بنجاح.', 'Template saved and synced for the server.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !current) {
    return <div className="text-sm text-zinc-400">{t('جاري تحميل محرر الرسائل...', 'Loading Embed Editor...')}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight flex items-center gap-2">
            <Sparkles className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <span>{t('محرر رسائل البوت (Discord Embeds)', 'Bot Message & Embed Editor')}</span>
          </h1>
          <p className="text-sm text-zinc-400">
            {t(
              'إعدادات موحدة للسيرفر بالكامل لرسائل التحذير والـ Timeout مع معاينة حقيقية قبل الحفظ.',
              'Server-wide shared templates for Warning & Timeout embeds with live Discord preview.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(['WARNING', 'TIMEOUT'] as TemplateKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveKey(key)}
              className={`px-4 py-2 rounded-lg text-xs font-medium border transition-colors ${
                activeKey === key
                  ? 'accent-active text-white'
                  : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              {key === 'WARNING' ? t('قالب التحذير (WARNING)', 'Warning Template') : t('قالب الكتم (TIMEOUT)', 'Timeout Template')}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="panel-card p-3 border-rose-500/40 text-xs text-rose-300">{error}</div>
      )}
      {message && (
        <div className="panel-card p-3 border-emerald-500/40 text-xs text-emerald-300">{message}</div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Form */}
        <form onSubmit={(e) => void handleSave(e)} className="xl:col-span-7 panel-card p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
            <label className="inline-flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEditConfig}
                checked={current.enabled}
                onChange={(e) => updateCurrent({ enabled: e.target.checked })}
              />
              <span>{t('تفعيل هذا القالب في السيرفر', 'Enable template for server')}</span>
            </label>

            <div className="flex items-center gap-2">
              <span className="text-zinc-400">{t('لون الـ Embed:', 'Embed Color:')}</span>
              <input
                type="color"
                disabled={!canEditConfig}
                value={current.colorHex}
                onChange={(e) => updateCurrent({ colorHex: e.target.value })}
                className="w-8 h-8 rounded bg-transparent border border-white/10 cursor-pointer"
              />
              <input
                type="text"
                disabled={!canEditConfig}
                value={current.colorHex}
                onChange={(e) => updateCurrent({ colorHex: e.target.value })}
                className="w-24 px-2 py-1 input-dark font-mono"
              />
            </div>
          </div>

          {/* Variables */}
          <div className="p-3 rounded-lg bg-[#080a0f] border border-white/[0.07] space-y-2">
            <div className="text-zinc-400">
              {t('المتغيرات الجاهزة (انقر لإضافتها للوصف):', 'Available Variables (click to append to description):')}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VARIABLES.map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={!canEditConfig}
                  onClick={() => updateCurrent({ description: `${current.description} ${v}`.trim() })}
                  className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] font-mono text-[11px] text-zinc-200"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-zinc-400 mb-1">{t('اسم البوت في البطاقة', 'Bot Display Name')}</label>
              <input
                disabled={!canEditConfig}
                value={current.botName}
                onChange={(e) => updateCurrent({ botName: e.target.value })}
                className="w-full px-3 py-2 input-dark"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">{t('رابط صورة البوت (Avatar URL)', 'Bot Avatar URL')}</label>
              <input
                type="url"
                disabled={!canEditConfig}
                value={current.botAvatarUrl ?? ''}
                onChange={(e) => updateCurrent({ botAvatarUrl: e.target.value || null })}
                placeholder="https://..."
                className="w-full px-3 py-2 input-dark font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">{t('النص الرئيسي خارج الـ Embed (Content)', 'Message Content (above Embed)')}</label>
            <input
              disabled={!canEditConfig}
              value={current.contentText}
              onChange={(e) => updateCurrent({ contentText: e.target.value })}
              className="w-full px-3 py-2 input-dark"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">{t('عنوان الـ Embed (Title)', 'Embed Title')}</label>
            <input
              disabled={!canEditConfig}
              value={current.title}
              onChange={(e) => updateCurrent({ title: e.target.value })}
              className="w-full px-3 py-2 input-dark"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">{t('الوصف والتفاصيل (Description)', 'Embed Description')}</label>
            <textarea
              rows={4}
              disabled={!canEditConfig}
              value={current.description}
              onChange={(e) => updateCurrent({ description: e.target.value })}
              className="w-full px-3 py-2 input-dark"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-zinc-400 mb-1">{t('رابط صورة أو GIF كبيرة (Image URL)', 'Image / GIF URL')}</label>
              <input
                type="url"
                disabled={!canEditConfig}
                value={current.imageUrl ?? ''}
                onChange={(e) => updateCurrent({ imageUrl: e.target.value || null })}
                placeholder="https://media.giphy.com/..."
                className="w-full px-3 py-2 input-dark font-mono"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">{t('رابط الصورة المصغرة (Thumbnail URL)', 'Thumbnail URL')}</label>
              <input
                type="url"
                disabled={!canEditConfig}
                value={current.thumbnailUrl ?? ''}
                onChange={(e) => updateCurrent({ thumbnailUrl: e.target.value || null })}
                placeholder="https://..."
                className="w-full px-3 py-2 input-dark font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">{t('التذييل (Footer)', 'Footer Text')}</label>
            <input
              disabled={!canEditConfig}
              value={current.footerText}
              onChange={(e) => updateCurrent({ footerText: e.target.value })}
              className="w-full px-3 py-2 input-dark"
            />
          </div>

          {/* Fields */}
          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300 font-medium">{t('الحقول الإضافية وترتيبها', 'Embed Fields & Order')}</span>
              {canEditConfig && (
                <button
                  type="button"
                  onClick={addField}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('إضافة حقل', 'Add Field')}</span>
                </button>
              )}
            </div>

            {current.fields.map((f, idx) => (
              <div key={idx} className="p-3 rounded-lg bg-[#080a0f] border border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-zinc-500">#{idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-zinc-300">
                      <input
                        type="checkbox"
                        disabled={!canEditConfig}
                        checked={f.inline}
                        onChange={(e) => updateField(idx, { inline: e.target.checked })}
                      />
                      <span>Inline</span>
                    </label>
                    {canEditConfig && (
                      <>
                        <button type="button" onClick={() => moveField(idx, -1)} className="p-1 text-zinc-400 hover:text-white">
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => moveField(idx, 1)} className="p-1 text-zinc-400 hover:text-white">
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => removeField(idx)} className="p-1 text-rose-400 hover:text-rose-300">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    disabled={!canEditConfig}
                    value={f.name}
                    onChange={(e) => updateField(idx, { name: e.target.value })}
                    placeholder={t('اسم الحقل', 'Field Name')}
                    className="px-2.5 py-1.5 input-dark"
                  />
                  <input
                    disabled={!canEditConfig}
                    value={f.value}
                    onChange={(e) => updateField(idx, { value: e.target.value })}
                    placeholder={t('قيمة الحقل', 'Field Value')}
                    className="px-2.5 py-1.5 input-dark"
                  />
                </div>
              </div>
            ))}
          </div>

          {canEditConfig && (
            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-medium accent-btn"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ القالب للسيرفر', 'Save Server Template')}</span>
              </button>
            </div>
          )}
        </form>

        {/* True Discord Embed Live Preview */}
        <div className="xl:col-span-5 panel-card-elevated p-5 space-y-3 sticky top-20">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">{t('معاينة حقيقية لشكل Discord Embed', 'Live Discord Embed Preview')}</span>
            <span className="text-[11px] font-mono text-zinc-400">{activeKey}</span>
          </div>

          <div dir="ltr" className="rounded-xl bg-[#313338] p-4 text-[#dbdee1] font-sans text-sm shadow-inner border border-black/40">
            <div className="flex items-start gap-3">
              {current.botAvatarUrl ? (
                <img src={current.botAvatarUrl} alt="Bot Avatar" className="w-10 h-10 rounded-full object-cover shrink-0" />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#5865f2] text-white flex items-center justify-center font-bold text-xs shrink-0">
                  LS
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-white text-[15px]">
                    {applyPreviewVars(current.botName || 'League Sentinel')}
                  </span>
                  <span className="px-1 py-0.2 rounded bg-[#5865f2] text-white text-[10px] font-semibold leading-tight">
                    APP
                  </span>
                  <span className="text-[11px] text-[#949ba4]">Today at 11:30 AM</span>
                </div>

                {current.contentText && (
                  <div className="text-[14px] text-[#dbdee1] whitespace-pre-wrap break-words">
                    {applyPreviewVars(current.contentText)}
                  </div>
                )}

                <div
                  className="mt-1 rounded bg-[#2b2d31] p-3.5 border-l-4 space-y-2.5 max-w-[460px]"
                  style={{ borderLeftColor: current.colorHex || '#f59e0b' }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      {current.title && (
                        <div className="font-semibold text-white text-[15px] leading-snug break-words">
                          {applyPreviewVars(current.title)}
                        </div>
                      )}
                      {current.description && (
                        <div className="text-[13px] text-[#dbdee1] whitespace-pre-wrap leading-relaxed break-words">
                          {applyPreviewVars(current.description)}
                        </div>
                      )}
                    </div>
                    {current.thumbnailUrl && (
                      <img src={current.thumbnailUrl} alt="Thumbnail" className="w-16 h-16 rounded object-cover shrink-0" />
                    )}
                  </div>

                  {current.fields.length > 0 && (
                    <div className="grid grid-cols-12 gap-2 pt-1">
                      {current.fields.map((f, idx) => (
                        <div key={idx} className={f.inline ? 'col-span-4' : 'col-span-12'}>
                          <div className="text-[12px] font-semibold text-white break-words">
                            {applyPreviewVars(f.name)}
                          </div>
                          <div className="text-[13px] text-[#dbdee1] break-words">
                            {applyPreviewVars(f.value)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {current.imageUrl && (
                    <img
                      src={current.imageUrl}
                      alt="Embed GIF"
                      className="w-full max-h-60 rounded object-contain bg-black/20"
                    />
                  )}

                  {current.footerText && (
                    <div className="pt-1 flex items-center gap-2 text-[11px] text-[#949ba4]">
                      <span>{applyPreviewVars(current.footerText)} • Today at 11:30 AM</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
