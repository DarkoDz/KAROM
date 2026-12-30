import { useEffect, useState } from 'react';
import { Eye, Palette, RotateCcw, Save, Sliders, Undo2 } from 'lucide-react';
import { useAuth, type AdminUiPreferences } from '../contexts/AuthContext.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import {
  DEFAULT_THEME_PREFERENCES,
  PRESET_THEMES,
  useTheme,
} from '../contexts/ThemeContext.tsx';

export function SettingsPage() {
  const { admin } = useAuth();
  const { t } = useLanguage();
  const {
    savedPreferences,
    activePreferences,
    previewPreferences,
    discardPreview,
    savePreferences,
    resetDefaults,
  } = useTheme();

  const [draft, setDraft] = useState<Required<AdminUiPreferences>>(activePreferences);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(activePreferences);
  }, [activePreferences]);

  const applyDraftLive = (patch: Partial<AdminUiPreferences>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    previewPreferences(next);
  };

  const applyPreset = (key: keyof typeof PRESET_THEMES) => {
    const preset = PRESET_THEMES[key];
    const next: Required<AdminUiPreferences> = {
      ...draft,
      accentColor: preset.accentColor,
      themePreset: preset.themePreset,
      primaryColor: preset.primaryColor,
      secondaryColor: preset.secondaryColor,
      backgroundColor: preset.backgroundColor,
      cardColor: preset.cardColor,
      borderColor: preset.borderColor,
      textColor: preset.textColor,
      iconColor: preset.iconColor,
      gradientColor: preset.gradientColor,
      glowIntensity: preset.glowIntensity,
      cardRadius: preset.cardRadius,
      borderRadius: preset.borderRadius,
      borderThickness: preset.borderThickness,
      cardAppearance: preset.cardAppearance,
      shadowIntensity: preset.shadowIntensity,
      transparency: preset.transparency,
    };
    setDraft(next);
    previewPreferences(next);
    setNotice(null);
    setError(null);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      await savePreferences(draft);
      setNotice(
        t(
          'تم حفظ إعدادات المظهر لحسابك في قاعدة البيانات بنجاح.',
          'Appearance settings saved to your Discord account.'
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const defaults = await resetDefaults();
      setDraft(defaults);
      setNotice(t('تمت استعادة الإعدادات الافتراضية.', 'Default theme restored.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset settings');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    discardPreview();
    setDraft(savedPreferences);
    setNotice(t('تم التراجع عن التغييرات غير المحفوظة.', 'Unsaved changes discarded.'));
    setError(null);
  };

  const colorFields: Array<{ key: keyof AdminUiPreferences; ar: string; en: string }> = [
    { key: 'primaryColor', ar: 'اللون الأساسي (Primary)', en: 'Primary Color' },
    { key: 'secondaryColor', ar: 'اللون الثانوي (Secondary)', en: 'Secondary Color' },
    { key: 'backgroundColor', ar: 'لون الخلفية (Background)', en: 'Background Color' },
    { key: 'cardColor', ar: 'لون البطاقات (Cards)', en: 'Card Color' },
    { key: 'borderColor', ar: 'لون الإطارات (Borders)', en: 'Border Color' },
    { key: 'textColor', ar: 'لون النصوص (Text)', en: 'Text Color' },
    { key: 'iconColor', ar: 'لون الأيقونات (Icons)', en: 'Icon Color' },
    { key: 'gradientColor', ar: 'لون التدرج (Gradient)', en: 'Gradient Color' },
  ];

  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedPreferences);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight flex items-center gap-2">
            <Palette className="w-6 h-6" style={{ color: 'var(--ui-icon)' }} />
            <span>{t('إعدادات المظهر الشخصية (Settings)', 'Personal Appearance Settings')}</span>
          </h1>
          <p className="text-sm text-zinc-400">
            {t(
              `مرتبطة بحساب Discord الخاص بك (${admin?.username || ''} · ${admin?.discordUserId || ''}) ولا تؤثر على بقية الإداريين.`,
              `Tied strictly to your Discord account (${admin?.username || ''} · ${admin?.discordUserId || ''}). Does not affect other admins.`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => previewPreferences(draft)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-zinc-200"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{t('معاينة التغييرات', 'Preview Changes')}</span>
          </button>

          {isDirty && (
            <button
              type="button"
              onClick={handleDiscard}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{t('تراجع', 'Discard')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-zinc-300"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('استعادة الافتراضي', 'Reset Defaults')}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium accent-btn"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ التغييرات', 'Save Changes')}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="panel-card p-3 border-emerald-500/40 text-xs text-emerald-300">{notice}</div>
      )}
      {error && (
        <div className="panel-card p-3 border-rose-500/40 text-xs text-rose-300">{error}</div>
      )}

      {/* Presets */}
      <div className="panel-card p-6 space-y-4">
        <div className="text-sm font-semibold text-white">
          {t('الثيمات الجاهزة (Presets)', 'Theme Presets')}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {(Object.keys(PRESET_THEMES) as Array<keyof typeof PRESET_THEMES>).map((key) => {
            const p = PRESET_THEMES[key];
            const active = draft.themePreset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  active ? 'accent-active' : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className="w-4 h-4 rounded-full"
                    style={{ background: `linear-gradient(135deg, ${p.primaryColor}, ${p.secondaryColor})` }}
                  />
                  <span className="text-xs font-semibold text-white">{t(p.labelAr, p.labelEn)}</span>
                </div>
                <div className="text-[11px] font-mono text-zinc-400">{p.primaryColor}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Colors */}
        <div className="xl:col-span-7 panel-card p-6 space-y-4 text-xs">
          <div className="text-sm font-semibold text-white">
            {t('الألوان المخصصة (Custom Colors)', 'Custom Colors')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {colorFields.map((field) => {
              const val = String(draft[field.key] ?? DEFAULT_THEME_PREFERENCES[field.key]);
              return (
                <div key={field.key} className="space-y-1.5">
                  <label className="block text-zinc-300">{t(field.ar, field.en)}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={val}
                      onChange={(e) =>
                        applyDraftLive({
                          [field.key]: e.target.value,
                          themePreset: 'custom',
                          accentColor: 'custom',
                        })
                      }
                      className="w-9 h-9 rounded bg-transparent border border-white/10 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={val}
                      onChange={(e) =>
                        applyDraftLive({
                          [field.key]: e.target.value,
                          themePreset: 'custom',
                          accentColor: 'custom',
                        })
                      }
                      className="flex-1 px-3 py-2 input-dark font-mono"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Geometry & Effects */}
        <div className="xl:col-span-5 panel-card p-6 space-y-4 text-xs">
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4" style={{ color: 'var(--ui-icon)' }} />
            <span>{t('الشكل والتأثيرات (Geometry & Effects)', 'Geometry & Effects')}</span>
          </div>

          <div>
            <label className="block text-zinc-300 mb-1">
              {t('نمط البطاقات (Card Appearance)', 'Card Appearance')}
            </label>
            <select
              value={draft.cardAppearance}
              onChange={(e) =>
                applyDraftLive({ cardAppearance: e.target.value as 'glass' | 'solid' | 'elevated' })
              }
              className="w-full px-3 py-2 input-dark"
            >
              <option value="glass">{t('زجاجي (Glass)', 'Glass')}</option>
              <option value="solid">{t('صلب (Solid)', 'Solid')}</option>
              <option value="elevated">{t('بارز (Elevated)', 'Elevated')}</option>
            </select>
          </div>

          {[
            { key: 'glowIntensity' as const, ar: 'شدة التوهج (Glow)', en: 'Glow Intensity', min: 0, max: 100, unit: '%' },
            { key: 'shadowIntensity' as const, ar: 'شدة الظلال (Shadow)', en: 'Shadow Intensity', min: 0, max: 100, unit: '%' },
            { key: 'transparency' as const, ar: 'الشفافية (Transparency)', en: 'UI Transparency', min: 50, max: 100, unit: '%' },
            { key: 'cardRadius' as const, ar: 'زوايا البطاقات (Card Radius)', en: 'Card Radius', min: 0, max: 24, unit: 'px' },
            { key: 'borderRadius' as const, ar: 'زوايا الحقول والأزرار (Border Radius)', en: 'Border Radius', min: 0, max: 24, unit: 'px' },
            { key: 'borderThickness' as const, ar: 'سمك الإطار (Border Thickness)', en: 'Border Thickness', min: 1, max: 4, unit: 'px' },
          ].map((s) => (
            <div key={s.key} className="space-y-1">
              <div className="flex items-center justify-between text-zinc-300">
                <span>{t(s.ar, s.en)}</span>
                <span className="font-mono text-zinc-400">
                  {draft[s.key]}
                  {s.unit}
                </span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                value={draft[s.key]}
                onChange={(e) => applyDraftLive({ [s.key]: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Live Preview Card */}
      <div className="panel-card-elevated p-6 space-y-3">
        <div className="text-xs font-semibold text-white">
          {t('معاينة مباشرة على بطاقة حية', 'Live Component Preview')}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="panel-card p-4 space-y-1">
            <div className="text-xs text-zinc-400">{t('إحصائية تجريبية', 'Sample Metric')}</div>
            <div className="text-xl font-bold font-mono" style={{ color: 'var(--ui-text)' }}>
              1,482
            </div>
          </div>
          <div className="panel-card p-4 flex items-center justify-between">
            <span className="text-xs">{t('حالة المظهر', 'Theme State')}</span>
            <span className="px-2.5 py-1 rounded text-xs accent-active">{draft.themePreset}</span>
          </div>
          <div className="panel-card p-4 flex items-center justify-end">
            <button type="button" className="px-4 py-2 text-xs font-medium accent-btn">
              {t('زر أساسي', 'Primary Action')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
