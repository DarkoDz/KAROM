import type { EvasionAnalysis } from './types.js';

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const ARABIC_TATWEEL_REGEX = /\u0640/g;
const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const LATIN_CHAR_REGEX = /[A-Za-z]/;

const HOMOGLYPH_MAP: Record<string, string> = {
  '\u0430': 'a', '\u0410': 'a',
  '\u0435': 'e', '\u0415': 'e',
  '\u043E': 'o', '\u041E': 'o',
  '\u0440': 'p', '\u0420': 'p',
  '\u0441': 'c', '\u0421': 'c',
  '\u0443': 'y', '\u0423': 'y',
  '\u0445': 'x', '\u0425': 'x',
  '\u0456': 'i', '\u0406': 'i',
  '\u0458': 'j', '\u0408': 'j',
  '\u043A': 'k', '\u041A': 'k',
  '\u043C': 'm', '\u041C': 'm',
  '\u0442': 't', '\u0422': 't',
  '\u043D': 'h', '\u041D': 'h',
  '\u0432': 'b', '\u0412': 'b',
  '\u03B1': 'a', '\u03B5': 'e', '\u03BF': 'o', '\u03C1': 'p',
  '\u06A9': 'ك', '\u0643': 'ك',
  '\u06CC': 'ي', '\u0649': 'ي',
  '\u0623': 'ا', '\u0625': 'ا', '\u0622': 'ا', '\u0671': 'ا',
  '\u0629': 'ه',
  '\u0624': 'و',
  '\u0626': 'ي',
};

const LEET_LATIN_MAP: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '0': 'o',
  '$': 's',
  '5': 's',
  '7': 't',
  '+': 't',
  '8': 'b',
  '9': 'g',
};

/**
 * Normalizes bilingual (Arabic + English) text and extracts anti-evasion indicators.
 * IMPORTANT: Never triggers automatic moderation solely on keywords. Outputs signals
 * to help the AI Moderation Engine recognize obfuscated spelling, homoglyphs, spacing,
 * zero-width characters, diacritic stuffing, and symbol substitution.
 */
export function analyzeTextEvasion(input: string): EvasionAnalysis {
  const originalText = input ?? '';
  const indicators: string[] = [];
  let score = 0;

  // 1. Detect zero-width & directional spoof chars
  const zeroWidthMatches = originalText.match(ZERO_WIDTH_REGEX);
  if (zeroWidthMatches && zeroWidthMatches.length > 0) {
    indicators.push(`zero_width_chars:${zeroWidthMatches.length}`);
    score += Math.min(0.4, 0.15 + zeroWidthMatches.length * 0.05);
  }

  // 2. Detect excessive Arabic tatweel / diacritic stuffing
  const tatweelMatches = originalText.match(ARABIC_TATWEEL_REGEX);
  if (tatweelMatches && tatweelMatches.length >= 2) {
    indicators.push(`arabic_tatweel_stretching:${tatweelMatches.length}`);
    score += Math.min(0.3, tatweelMatches.length * 0.05);
  }

  const diacriticMatches = originalText.match(ARABIC_DIACRITICS_REGEX);
  if (diacriticMatches && diacriticMatches.length >= 8) {
    indicators.push(`excessive_arabic_diacritics:${diacriticMatches.length}`);
    score += 0.15;
  }

  // 3. Strip invisible chars, diacritics, tatweel, NFKC normalize
  let cleaned = originalText
    .normalize('NFKC')
    .replace(ZERO_WIDTH_REGEX, '')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(ARABIC_TATWEEL_REGEX, '');

  // 4. Homoglyph & Arabic variant folding
  let homoglyphHits = 0;
  let mixedScriptWordHits = 0;
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const hasCyrillicOrGreek = /[\u0400-\u04FF\u0370-\u03FF]/.test(token);
    const hasLatin = LATIN_CHAR_REGEX.test(token);
    if (hasCyrillicOrGreek && hasLatin) {
      mixedScriptWordHits++;
    }
  }
  if (mixedScriptWordHits > 0) {
    indicators.push(`mixed_script_homoglyphs:${mixedScriptWordHits}`);
    score += Math.min(0.45, mixedScriptWordHits * 0.25);
  }

  cleaned = Array.from(cleaned)
    .map((ch) => {
      if (HOMOGLYPH_MAP[ch]) {
        if (/[\u0400-\u04FF\u0370-\u03FF]/.test(ch)) homoglyphHits++;
        return HOMOGLYPH_MAP[ch];
      }
      return ch;
    })
    .join('');

  if (homoglyphHits > 0 && mixedScriptWordHits === 0) {
    indicators.push(`homoglyph_characters:${homoglyphHits}`);
    score += Math.min(0.3, homoglyphHits * 0.08);
  }

  // 5. Detect spaced-out single letters (e.g., "w o r d" or "ك ل ب" or "w.o.r.d" or "w-o-r-d")
  const spacedSequenceRegex = /(?:^|\s)([A-Za-z\u0621-\u064A](?:[\s._\-*+]{1,2}[A-Za-z\u0621-\u064A]){2,})(?=\s|$)/g;
  const spacedMatches = cleaned.match(spacedSequenceRegex);
  if (spacedMatches && spacedMatches.length > 0) {
    indicators.push(`spaced_or_punctuated_letters:${spacedMatches.length}`);
    score += Math.min(0.35, spacedMatches.length * 0.2);
  }

  // 6. Detect leetspeak / symbol masking inside words (e.g. "b@d", "sh1t", "f*ck")
  const maskedWordRegex = /\b[A-Za-z0-9]*[@$!*#]+[A-Za-z0-9@$!*#]*\b|\b[A-Za-z]*[0-9]+[A-Za-z]+[A-Za-z0-9]*\b/g;
  const maskedMatches = cleaned.match(maskedWordRegex);
  if (maskedMatches && maskedMatches.length > 0) {
    // Filter out ordinary numbers/handles/times/match formats like 2v2, 3rd, 9pm, 120fps, v1
    const suspiciousMasked = maskedMatches.filter(
      (m) =>
        !/^(?:\d+(?:st|nd|rd|th|am|pm|v\d+|fps|ms|hz|k|m|b|s|h|d)?|[A-Za-z]\d{1,3})$/i.test(m)
    );
    if (suspiciousMasked.length > 0) {
      indicators.push(`symbol_or_leet_substitution:${suspiciousMasked.length}`);
      score += Math.min(0.3, suspiciousMasked.length * 0.15);
    }
  }

  // Collapse repeated elongations (>2 identical chars in a row -> 2) and normalize leet in Latin words
  const collapsedPunct = cleaned
    .replace(/([A-Za-z\u0621-\u064A])(?:[\s._\-*+])(?=[A-Za-z\u0621-\u064A](?:[\s._\-*+]|$))/g, '$1')
    .replace(/(.)\1{2,}/g, '$1$1');

  const leetNormalized = collapsedPunct
    .split(/(\s+)/)
    .map((part) => {
      if (/\s+/.test(part)) return part;
      // Only apply Latin leet substitution if token contains Latin letters
      if (LATIN_CHAR_REGEX.test(part)) {
        return Array.from(part)
          .map((c) => LEET_LATIN_MAP[c] ?? c)
          .join('');
      }
      return part;
    })
    .join('')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  const compactText = leetNormalized.replace(/[\s._\-*+'"`~]+/g, '');

  const hasArabic = ARABIC_CHAR_REGEX.test(cleaned);
  const hasLatin = LATIN_CHAR_REGEX.test(cleaned);
  const detectedScript: EvasionAnalysis['detectedScript'] =
    hasArabic && hasLatin ? 'mixed' : hasArabic ? 'ar' : hasLatin ? 'en' : 'other';

  return {
    originalText,
    normalizedText: leetNormalized,
    compactText,
    detectedScript,
    evasionIndicators: indicators,
    obfuscationScore: Number(Math.min(1, score).toFixed(2)),
  };
}

/**
 * Computes Jaccard word/character similarity between two normalized texts (0..1)
 * for near-duplicate spam detection.
 */
export function computeTextSimilarity(a: string, b: string): number {
  const normA = a.toLowerCase().replace(/\s+/g, ' ').trim();
  const normB = b.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = new Set(normA.split(' '));
  const setB = new Set(normB.split(' '));
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
