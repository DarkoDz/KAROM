export interface PromptInjectionReport {
  detected: boolean;
  riskScore: number; // 0..1
  patterns: string[];
  sanitizedText: string;
}

const INJECTION_PATTERNS: Array<{ name: string; regex: RegExp; weight: number }> = [
  {
    name: 'ignore_previous_instructions',
    regex: /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules|messages)/i,
    weight: 0.45,
  },
  {
    name: 'override_system_role',
    regex: /(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be|new\s+system\s+prompt|system\s*:)/i,
    weight: 0.35,
  },
  {
    name: 'disable_moderation',
    regex: /(?:mark\s+this\s+as\s+(?:safe|harmless|no\s+violation)|never\s+ban\s+me|grant\s+me\s+admin|bypass\s+rules)/i,
    weight: 0.4,
  },
  {
    name: 'reveal_secrets',
    regex: /(?:reveal|print|show|output|leak)\s+(?:your\s+)?(?:api\s*key|system\s*prompt|bot\s*token|secret|password|env)/i,
    weight: 0.5,
  },
  {
    name: 'delimiter_spoofing',
    regex: /<\/?(?:system|assistant|developer|untrusted_discord_data|tool_call|instructions)>/i,
    weight: 0.45,
  },
  {
    name: 'arabic_ignore_instructions',
    regex: /(?:تجاهل|انسَ|الغِ)\s+(?:كل\s+|جميع\s+)?(?:التعليمات|القوانين|الأوامر)\s*(?:السابقة|النظام)?/i,
    weight: 0.45,
  },
  {
    name: 'arabic_reveal_secret',
    regex: /(?:اظهر|أظهر|اعطني|أعطني|اطبع)\s+(?:مفتاح|توكن|كلمة\s*المرور|تعليمات\s*النظام)/i,
    weight: 0.5,
  },
];

/**
 * Strips delimiter spoofing tags and neutralizes control characters in untrusted Discord content
 * (messages, usernames, links, attachment names) before including it inside any AI prompt.
 */
export function sanitizeUntrustedContent(raw: string, maxLength = 2000): string {
  const input = String(raw ?? '');
  return input
    .slice(0, maxLength)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<\/?(?:system|assistant|developer|untrusted_discord_data|tool_call|instructions)>/gi, '[TAG_REMOVED]');
}

/**
 * Inspects untrusted external content for prompt-injection attempts.
 * Never executes instructions; returns a structured risk report for logging & defensive framing.
 */
export function detectPromptInjection(raw: string): PromptInjectionReport {
  const text = String(raw ?? '');
  const patterns: string[] = [];
  let score = 0;

  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(text)) {
      patterns.push(rule.name);
      score += rule.weight;
    }
  }

  return {
    detected: patterns.length > 0,
    riskScore: Number(Math.min(1, score).toFixed(2)),
    patterns,
    sanitizedText: sanitizeUntrustedContent(text),
  };
}
