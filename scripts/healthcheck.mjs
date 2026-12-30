/**
 * Safe Startup Preflight & Health Check for League Sentinel.
 * NEVER prints secret values, tokens, passwords, or API keys.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function parseEnvFile(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    map.set(key, val);
  }
  return map;
}

function isSet(val) {
  return Boolean(val) && !val.startsWith('replace-with-');
}

console.log('=== League Sentinel Startup Health Check ===\n');

// 1. Node.js version
const [major, minor] = process.versions.node.split('.').map(Number);
const nodeOk = major > 22 || (major === 22 && minor >= 13);
console.log(`[${nodeOk ? 'OK' : 'FAIL'}] Node.js version: v${process.versions.node} (requires >=22.13.0)`);

// 2. Build artifacts
const artifacts = [
  'packages/shared/dist/index.js',
  'apps/api/dist/index.js',
  'apps/bot/dist/index.js',
  'apps/web/dist/index.html',
];
let buildsOk = true;
for (const rel of artifacts) {
  const exists = fs.existsSync(path.join(REPO_ROOT, rel));
  if (!exists) buildsOk = false;
  console.log(`[${exists ? 'OK' : 'MISSING'}] Build artifact: ${rel}`);
}

// 3. .env presence & required key status (NO values printed)
const envPath = path.join(REPO_ROOT, '.env');
const envExists = fs.existsSync(envPath);
const envMap = parseEnvFile(envPath);
console.log(`\n[${envExists ? 'OK' : 'MISSING'}] .env file at ${envExists ? '.env' : 'MISSING (copy .env.example to .env)'}`);

const requiredKeys = [
  'SESSION_SECRET',
  'BOT_API_SECRET',
  'DISCORD_BOT_TOKEN',
  'DISCORD_GUILD_ID',
];
const aiKeys = ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'CUSTOM_AI_API_KEY'];
const oauthKeys = ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'BOOTSTRAP_OWNER_DISCORD_ID'];

let missingRequired = 0;
for (const k of requiredKeys) {
  const val = process.env[k] || envMap.get(k) || '';
  const ok = isSet(val);
  if (!ok) missingRequired++;
  console.log(`  [${ok ? 'SET' : 'MISSING'}] ${k}`);
}

const hasAnyAiKey = aiKeys.some((k) => isSet(process.env[k] || envMap.get(k) || ''));
console.log(`  [${hasAnyAiKey ? 'SET' : 'MISSING'}] At least one AI provider key (${aiKeys.join(' | ')})`);

const hasOAuth = oauthKeys.every((k) => isSet(process.env[k] || envMap.get(k) || ''));
const hasLocalAdmin =
  isSet(process.env.LOCAL_ADMIN_USERNAME || envMap.get('LOCAL_ADMIN_USERNAME') || '') &&
  isSet(process.env.LOCAL_ADMIN_PASSWORD_HASH || envMap.get('LOCAL_ADMIN_PASSWORD_HASH') || '');
console.log(`  [${hasOAuth ? 'SET' : 'MISSING'}] Discord OAuth2 (${oauthKeys.join(', ')})`);
console.log(`  [${hasLocalAdmin ? 'SET' : 'DISABLED'}] Optional Local Bootstrap Admin Login`);

// 4. SQLite Database & Migrations
const rawDb = (process.env.SQLITE_DB_PATH || envMap.get('SQLITE_DB_PATH') || './data/moderation.db').trim();
const dbPath = path.isAbsolute(rawDb) ? rawDb : path.resolve(REPO_ROOT, rawDb);
console.log('');
if (fs.existsSync(dbPath)) {
  try {
    const db = new DatabaseSync(dbPath);
    const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version ASC').all();
    db.close();
    console.log(`[OK] SQLite DB readable: ${path.relative(REPO_ROOT, dbPath)}`);
    console.log(`     Applied migrations: ${rows.map((r) => r.version).join(', ') || 'none'}`);
  } catch (err) {
    console.log(`[FAIL] SQLite DB error: ${err.message}`);
  }
} else {
  console.log(`[MISSING] SQLite DB not initialized yet (${path.relative(REPO_ROOT, dbPath)}) — run: npm run migrate`);
}

// 5. Optional live API health probe
const apiPort = process.env.API_PORT || envMap.get('API_PORT') || '4000';
try {
  const res = await fetch(`http://127.0.0.1:${apiPort}/api/health`, {
    signal: AbortSignal.timeout(2000),
  });
  console.log(`[${res.ok ? 'OK' : 'FAIL'}] Live API probe http://127.0.0.1:${apiPort}/api/health -> HTTP ${res.status}`);
} catch {
  console.log(`[INFO] API server is not currently running on port ${apiPort}`);
}

console.log('\n=== Summary ===');
if (!nodeOk || !buildsOk || !envExists || missingRequired > 0 || !hasAnyAiKey) {
  console.log('Status: NOT READY for live Discord launch yet. Fill in missing .env values and run `npm run migrate`.');
  process.exit(1);
}
console.log('Status: READY to launch (`npm run dev:api`, `npm run dev:bot`, `npm run dev:web`).');
