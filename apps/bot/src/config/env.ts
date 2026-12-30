import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

export interface BotEnv {
  discordBotToken: string;
  discordGuildId: string;
  httpApiUrl: string;
  wsApiUrl: string;
  botApiSecret: string;
}

export function loadBotEnv(): BotEnv {
  const discordBotToken = (process.env.DISCORD_BOT_TOKEN || '').trim();
  const botApiSecret = (process.env.BOT_API_SECRET || '').trim();

  if (!discordBotToken) {
    throw new Error('DISCORD_BOT_TOKEN is required in .env to start the Discord bot.');
  }
  if (!botApiSecret || botApiSecret.startsWith('replace-with-')) {
    throw new Error('BOT_API_SECRET must be set to match the Backend API in .env.');
  }

  return {
    discordBotToken,
    discordGuildId: (process.env.DISCORD_GUILD_ID || 'default-league').trim(),
    httpApiUrl: (process.env.BOT_HTTP_API_URL || 'http://localhost:4000').replace(/\/+$/, ''),
    wsApiUrl: (process.env.BOT_WS_API_URL || 'ws://localhost:4000/ws/bot').replace(/\/+$/, ''),
    botApiSecret,
  };
}
