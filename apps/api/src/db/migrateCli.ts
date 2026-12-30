import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppDatabase } from './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../../');
dotenv.config({ path: path.join(REPO_ROOT, '.env') });

const rawDbPath = (process.env.SQLITE_DB_PATH || './data/moderation.db').trim();
const dbPath =
  rawDbPath === ':memory:' || path.isAbsolute(rawDbPath)
    ? rawDbPath
    : path.resolve(REPO_ROOT, rawDbPath);
const defaultServerId = process.env.DISCORD_GUILD_ID || 'default-league';

const db = new AppDatabase(dbPath);
const applied = db.migrate();
db.ensureServerInitialized(defaultServerId, true);
console.log('Migrations complete. Newly applied:', applied.length ? applied : 'none (up to date)');
db.close();
