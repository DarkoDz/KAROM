import { loadEnv } from './config/env.js';
import { createApp } from './app.js';

const env = loadEnv();
const instance = createApp({ env });

instance.server.listen(env.apiPort, () => {
  console.log(`[api] AI League Moderation API listening on http://localhost:${env.apiPort}`);
  console.log(`[api] Primary Discord Guild ID: ${env.discordGuildId}`);
});

const shutdown = async () => {
  console.log('[api] Shutting down gracefully...');
  await instance.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
