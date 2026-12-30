import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import { useAuth, type AdminUiPreferences, type ThemePreset } from './AuthContext.tsx';

export const PRESET_THEMES: Record<
  'blue' | 'purple' | 'red' | 'emerald' | 'cyan',
  Required<Omit<AdminUiPreferences, 'accentColor' | 'themePreset'>> & {
    accentColor: 'blue' | 'purple' | 'red' | 'emerald' | 'cyan';
    themePreset: ThemePreset;
    labelAr: string;
    labelEn: string;
  }
> = {
  blue: {
    accentColor: 'blue',
    themePreset: 'blue',
    labelAr: 'أزرق مستقبلي',
    labelEn: 'Blue',
    primaryColor: '#3b82f6',
    secondaryColor: '#06b6d4',
    backgroundColor: '#06080c',
    cardColor: '#0e131d',
    borderColor: '#25324a',
    textColor: '#f4f4f5',
    iconColor: '#60a5fa',
    gradientColor: '#1d4ed8',
    glowIntensity: 55,
    cardRadius: 14,
    borderRadius: 10,
    borderThickness: 1,
    cardAppearance: 'glass',
    shadowIntensity: 60,
    transparency: 92,
  },
  purple: {
    accentColor: 'purple',
    themePreset: 'purple',
    labelAr: 'بنفسجي نيون',
    labelEn: 'Purple',
    primaryColor: '#a855f7',
    secondaryColor: '#ec4899',
    backgroundColor: '#07060d',
    cardColor: '#120f1e',
    borderColor: '#3b2559',
    textColor: '#f5f3ff',
    iconColor: '#c084fc',
    gradientColor: '#7e22ce',
    glowIntensity: 65,
    cardRadius: 14,
    borderRadius: 10,
    borderThickness: 1,
    cardAppearance: 'glass',
    shadowIntensity: 65,
    transparency: 92,
  },
  red: {
    accentColor: 'red',
    themePreset: 'red',
    labelAr: 'أحمر قتالي',
    labelEn: 'Red',
    primaryColor: '#ef4444',
    secondaryColor: '#f97316',
    backgroundColor: '#0c0607',
    cardColor: '#190d10',
    borderColor: '#4a1d24',
    textColor: '#fef2f2',
    iconColor: '#f87171',
    gradientColor: '#b91c1c',
    glowIntensity: 60,
    cardRadius: 14,
    borderRadius: 10,
    borderThickness: 1,
    cardAppearance: 'glass',
    shadowIntensity: 60,
    transparency: 92,
  },
  emerald: {
    accentColor: 'emerald',
    themePreset: 'emerald',
    labelAr: 'زمردي تقني',
    labelEn: 'Emerald',
    primaryColor: '#10b981',
    secondaryColor: '#14b8a6',
    backgroundColor: '#050b09',
    cardColor: '#0c1814',
    borderColor: '#1b4336',
    textColor: '#ecfdf5',
    iconColor: '#34d399',
    gradientColor: '#047857',
    glowIntensity: 55,
    cardRadius: 14,
    borderRadius: 10,
    borderThickness: 1,
    cardAppearance: 'glass',
    shadowIntensity: 60,
    transparency: 92,
  },
  cyan: {
    accentColor: 'cyan',
    themePreset: 'cyan',
    labelAr: 'سماوي سيبراني',
    labelEn: 'Cyan',
    primaryColor: '#06b6d4',
    secondaryColor: '#3b82f6',
    backgroundColor: '#05090d',
    cardColor: '#0c151d',
    borderColor: '#1a3c4d',
    textColor: '#ecfeff',
    iconColor: '#22d3ee',
    gradientColor: '#0e7490',
    glowIntensity: 65,
    cardRadius: 14,
    borderRadius: 10,
    borderThickness: 1,
    cardAppearance: 'glass',
    shadowIntensity: 60,
    transparency: 92,
  },
};

export const DEFAULT_THEME_PREFERENCES: Required<AdminUiPreferences> = {
  accentColor: 'blue',
  themePreset: 'blue',
  primaryColor: PRESET_THEMES.blue.primaryColor,
  secondaryColor: PRESET_THEMES.blue.secondaryColor,
  backgroundColor: PRESET_THEMES.blue.backgroundColor,
  cardColor: PRESET_THEMES.blue.cardColor,
  borderColor: PRESET_THEMES.blue.borderColor,
  textColor: PRESET_THEMES.blue.textColor,
  iconColor: PRESET_THEMES.blue.iconColor,
  gradientColor: PRESET_THEMES.blue.gradientColor,
  glowIntensity: PRESET_THEMES.blue.glowIntensity,
  cardRadius: PRESET_THEMES.blue.cardRadius,
  borderRadius: PRESET_THEMES.blue.borderRadius,
  borderThickness: PRESET_THEMES.blue.borderThickness,
  cardAppearance: PRESET_THEMES.blue.cardAppearance,
  shadowIntensity: PRESET_THEMES.blue.shadowIntensity,
  transparency: PRESET_THEMES.blue.transparency,
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(59, 130, 246, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function resolveFullPreferences(prefs?: Partial<AdminUiPreferences>): Required<AdminUiPreferences> {
  const presetKey =
    prefs?.themePreset && prefs.themePreset in PRESET_THEMES
      ? (prefs.themePreset as keyof typeof PRESET_THEMES)
      : prefs?.accentColor && prefs.accentColor in PRESET_THEMES
        ? (prefs.accentColor as keyof typeof PRESET_THEMES)
        : 'blue';
  const base = PRESET_THEMES[presetKey] ?? PRESET_THEMES.blue;
  return {
    ...DEFAULT_THEME_PREFERENCES,
    ...base,
    ...prefs,
  };
}

interface ThemeContextValue {
  savedPreferences: Required<AdminUiPreferences>;
  activePreferences: Required<AdminUiPreferences>;
  previewPreferences: (next: Partial<AdminUiPreferences>) => void;
  discardPreview: () => void;
  savePreferences: (next: AdminUiPreferences) => Promise<Required<AdminUiPreferences>>;
  resetDefaults: () => Promise<Required<AdminUiPreferences>>;
}

const ThemeContext = createContext<ThemeContextValue>({
  savedPreferences: DEFAULT_THEME_PREFERENCES,
  activePreferences: DEFAULT_THEME_PREFERENCES,
  previewPreferences: () => {},
  discardPreview: () => {},
  savePreferences: async () => DEFAULT_THEME_PREFERENCES,
  resetDefaults: async () => DEFAULT_THEME_PREFERENCES,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { admin, refreshAuth } = useAuth();
  const [savedPreferences, setSavedPreferences] = useState<Required<AdminUiPreferences>>(DEFAULT_THEME_PREFERENCES);
  const [activePreferences, setActivePreferences] = useState<Required<AdminUiPreferences>>(DEFAULT_THEME_PREFERENCES);

  useEffect(() => {
    const resolved = resolveFullPreferences(admin?.uiPreferences);
    setSavedPreferences(resolved);
    setActivePreferences(resolved);
  }, [admin?.id, admin?.uiPreferences]);

  useEffect(() => {
    const p = activePreferences;
    const root = document.documentElement;
    const glowAlpha = +(Math.max(0, Math.min(100, p.glowIntensity)) / 100 * 0.45).toFixed(2);
    const shadowAlpha = +(Math.max(0, Math.min(100, p.shadowIntensity)) / 100 * 0.85).toFixed(2);
    const cardAlpha = +(Math.max(50, Math.min(100, p.transparency)) / 100).toFixed(2);

    root.style.setProperty('--accent', p.primaryColor);
    root.style.setProperty('--accent-secondary', p.secondaryColor);
    root.style.setProperty('--accent-soft', hexToRgba(p.primaryColor, 0.16));
    root.style.setProperty('--accent-border', hexToRgba(p.primaryColor, 0.42));
    root.style.setProperty('--accent-glow', hexToRgba(p.primaryColor, glowAlpha));
    root.style.setProperty('--ui-bg', p.backgroundColor);
    root.style.setProperty('--ui-card-bg', p.cardAppearance === 'solid' ? p.cardColor : hexToRgba(p.cardColor, cardAlpha));
    root.style.setProperty('--ui-border', p.borderColor);
    root.style.setProperty('--ui-text', p.textColor);
    root.style.setProperty('--ui-icon', p.iconColor);
    root.style.setProperty('--ui-gradient', hexToRgba(p.gradientColor, 0.18));
    root.style.setProperty('--ui-card-radius', `${p.cardRadius}px`);
    root.style.setProperty('--ui-border-radius', `${p.borderRadius}px`);
    root.style.setProperty('--ui-border-width', `${p.borderThickness}px`);
    root.style.setProperty('--ui-shadow', `0 12px 32px -12px rgba(0, 0, 0, ${shadowAlpha})`);
    root.dataset.themePreset = p.themePreset;
    root.dataset.cardAppearance = p.cardAppearance;
  }, [activePreferences]);

  const previewPreferences = useCallback((next: Partial<AdminUiPreferences>) => {
    setActivePreferences((prev) => resolveFullPreferences({ ...prev, ...next }));
  }, []);

  const discardPreview = useCallback(() => {
    setActivePreferences(savedPreferences);
  }, [savedPreferences]);

  const savePreferences = useCallback(
    async (next: AdminUiPreferences) => {
      const resolved = resolveFullPreferences(next);
      const res = await apiRequest<{ uiPreferences: AdminUiPreferences }>('/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(resolved),
      });
      const persisted = resolveFullPreferences(res.uiPreferences ?? resolved);
      setSavedPreferences(persisted);
      setActivePreferences(persisted);
      await refreshAuth().catch(() => {});
      return persisted;
    },
    [refreshAuth]
  );

  const resetDefaults = useCallback(async () => {
    return savePreferences(DEFAULT_THEME_PREFERENCES);
  }, [savePreferences]);

  return (
    <ThemeContext.Provider
      value={{
        savedPreferences,
        activePreferences,
        previewPreferences,
        discardPreview,
        savePreferences,
        resetDefaults,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
