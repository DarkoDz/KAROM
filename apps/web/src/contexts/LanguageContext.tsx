import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';

export type SystemLanguage = 'ar' | 'en';

interface LanguageContextValue {
  lang: SystemLanguage;
  isRtl: boolean;
  setLang: (next: SystemLanguage, persistBackend?: boolean) => Promise<void>;
  t: (arText: string, enText: string) => string;
}

const STORAGE_KEY = 'ai_league_mod_lang';

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'ar',
  isRtl: true,
  setLang: async () => {},
  t: (arText) => arText,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<SystemLanguage>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    let active = true;
    apiRequest<{ systemLanguage?: SystemLanguage }>('/discord-config')
      .then((cfg) => {
        if (!active || !cfg?.systemLanguage) return;
        const serverLang: SystemLanguage = cfg.systemLanguage === 'en' ? 'en' : 'ar';
        setLangState(serverLang);
        try {
          localStorage.setItem(STORAGE_KEY, serverLang);
        } catch {
          // ignore storage errors
        }
      })
      .catch(() => {
        // User may not be logged in yet
      });
    return () => {
      active = false;
    };
  }, []);

  const setLang = useCallback(async (next: SystemLanguage, persistBackend = true) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    if (persistBackend) {
      try {
        await apiRequest('/discord-config', {
          method: 'PATCH',
          body: JSON.stringify({ systemLanguage: next }),
        });
      } catch {
        // Non-fatal if user lacks edit permission or is offline
      }
    }
  }, []);

  const t = useCallback(
    (arText: string, enText: string) => (lang === 'ar' ? arText : enText),
    [lang]
  );

  return (
    <LanguageContext.Provider value={{ lang, isRtl: lang === 'ar', setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
