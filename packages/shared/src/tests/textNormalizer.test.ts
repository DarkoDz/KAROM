import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTextEvasion, computeTextSimilarity } from '../textNormalizer.js';

test('analyzeTextEvasion strips zero-width characters and flags obfuscation', () => {
  const input = 'k\u200Bi\u200Bl\u200Bl yourself';
  const result = analyzeTextEvasion(input);
  assert.equal(result.normalizedText, 'kill yourself');
  assert.ok(result.evasionIndicators.some((i) => i.startsWith('zero_width_chars:')));
  assert.ok(result.obfuscationScore > 0);
});

test('analyzeTextEvasion normalizes Arabic tatweel, diacritics, and letter variants', () => {
  const input = 'أَنْتَ كَـلْـبٌ غَـبِـي';
  const result = analyzeTextEvasion(input);
  assert.equal(result.detectedScript, 'ar');
  assert.equal(result.normalizedText, 'انت كلب غبي');
  assert.ok(result.evasionIndicators.some((i) => i.startsWith('arabic_tatweel_stretching:')));
});

test('analyzeTextEvasion detects mixed-script Cyrillic homoglyphs and spaced letters', () => {
  // 'а' (Cyrillic) mixed with Latin 'ss'
  const homoglyph = 'you are \u0430ss';
  const hRes = analyzeTextEvasion(homoglyph);
  assert.equal(hRes.normalizedText, 'you are ass');
  assert.ok(hRes.evasionIndicators.some((i) => i.startsWith('mixed_script_homoglyphs:')));

  const spaced = 's t u p i d';
  const sRes = analyzeTextEvasion(spaced);
  assert.equal(sRes.compactText, 'stupid');
  assert.ok(sRes.evasionIndicators.some((i) => i.startsWith('spaced_or_punctuated_letters:')));
});

test('analyzeTextEvasion does not false-flag normal Roblox league banter', () => {
  const clean = 'gg bro 2v2 rematch at 9pm?';
  const res = analyzeTextEvasion(clean);
  assert.equal(res.obfuscationScore, 0);
  assert.equal(res.evasionIndicators.length, 0);
});

test('computeTextSimilarity identifies near-duplicate spam messages', () => {
  assert.equal(computeTextSimilarity('join my server now', 'join my server now'), 1);
  assert.ok(
    computeTextSimilarity('join my roblox league server fast', 'join my roblox league server now') >= 0.7
  );
  assert.ok(computeTextSimilarity('nice goal', 'what time is the match') < 0.2);
});
