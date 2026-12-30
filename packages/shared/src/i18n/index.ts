import type { SystemLanguage } from '../types.js';
import { ar } from './ar.js';
import { en, type TranslationKey } from './en.js';

export type { TranslationKey };
export { ar, en };

const DICTIONARIES: Record<SystemLanguage, Record<TranslationKey, string>> = {
  ar,
  en,
};

export function translate(
  lang: SystemLanguage | string | null | undefined,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const safeLang: SystemLanguage = lang === 'en' ? 'en' : 'ar';
  let text = DICTIONARIES[safeLang][key] ?? DICTIONARIES.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}
