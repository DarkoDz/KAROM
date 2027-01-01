import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type { AiProvider } from '@league-mod/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../../');

// Load root .env if present
dotenv.config({ path: path.join(REPO_ROOT, '.env') });

function resolveDbPath(raw: string | undefined): string {
  const value = (raw || './data/moderation.db').trim();
  if (value === ':memory:' || path.isAbsolute(value)) return value;
  return path.resolve(REPO_ROOT, value);
}

export interface AppEnv {
  nodeEnv: string;
  apiPort: number;
    apiBaseUrl: (process.env.API_BASE_URL || 'http://localhost:4000').replace(/\/+$/, ''),
    webAppUrl: (process.env.WEB_APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  sqliteDbPath: string;
  sessionSecret: string;
  botApiSecret: string;
  discordGuildId: string;
  discordClientId: string;
  discordClientSecret: string;
  discordRedirectUri: string;
  bootstrapOwnerDiscordId: string;
  allowDiscordAdminAutoProvision: boolean;
  localAdminUsername: string;
  localAdminPasswordHash: string;
  openaiApiKey: string;
  geminiApiKey: string;
  anthropicApiKey: string;
  groqApiKey: string;
  customAiApiKey: string;
  customAiBaseUrl: string;
}

function resolveSecret(envVal: string | undefined, name: string, isProd: boolean): string {
  const trimmed = (envVal ?? '').trim();
  const isPlaceholder = !trimmed || trimmed.startsWith('replace-with-');
  if (!isPlaceholder) return trimmed;
  if (isProd) {
    throw new Error(`Security error: ${name} must be configured to a strong random secret in production.`);
  }
  console.warn(`[security] ${name} is not configured; generating ephemeral dev-only secret.`);
  return crypto.randomBytes(32).toString('hex');
}

export function loadEnv(): AppEnv {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  return {
    nodeEnv,
    // Hosting platforms such as FadeHost provide PORT dynamically.
    apiPort: Number(process.env.PORT || process.env.API_PORT || 4000),
    apiBaseUrl: (process.env.API_BASE_URL || 'http://localhost:4000').replace(/\/+$/, ''),
    webAppUrl: (process.env.WEB_APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
    sqliteDbPath: resolveDbPath(process.env.SQLITE_DB_PATH),
    sessionSecret: resolveSecret(process.env.SESSION_SECRET, 'SESSION_SECRET', isProd),
    botApiSecret: resolveSecret(process.env.BOT_API_SECRET, 'BOT_API_SECRET', isProd),
    discordGuildId: (process.env.DISCORD_GUILD_ID || 'default-league').trim(),
    discordClientId: (process.env.DISCORD_CLIENT_ID || '').trim(),
    discordClientSecret: (process.env.DISCORD_CLIENT_SECRET || '').trim(),
    discordRedirectUri: (
      process.env.DISCORD_REDIRECT_URI || 'http://localhost:4000/api/auth/discord/callback'
    ).trim(),
    bootstrapOwnerDiscordId: (process.env.BOOTSTRAP_OWNER_DISCORD_ID || '').trim(),
    allowDiscordAdminAutoProvision:
      (process.env.ALLOW_DISCORD_ADMINISTRATOR_AUTO_PROVISION || 'false').toLowerCase() === 'true',
    localAdminUsername: (process.env.LOCAL_ADMIN_USERNAME || '').trim(),
    localAdminPasswordHash: (process.env.LOCAL_ADMIN_PASSWORD_HASH || '').trim(),
    openaiApiKey: (process.env.OPENAI_API_KEY || '').trim(),
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    anthropicApiKey: (process.env.ANTHROPIC_API_KEY || '').trim(),
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    customAiApiKey: (process.env.CUSTOM_AI_API_KEY || '').trim(),
    customAiBaseUrl: (process.env.CUSTOM_AI_BASE_URL || '').trim(),
  };
}

export function getProviderKeyAvailability(env: AppEnv): Record<AiProvider, boolean> {
  return {
    openai: Boolean(env.openaiApiKey),
    gemini: Boolean(env.geminiApiKey),
    anthropic: Boolean(env.anthropicApiKey),
    groq: Boolean(env.groqApiKey),
    custom: Boolean(env.customAiApiKey && env.customAiBaseUrl),
  };
}
