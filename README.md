# League Sentinel — AI Discord League Moderation System

A production-oriented, full-stack AI moderation platform for a competitive Roblox Discord League, integrating a **Discord Bot (`discord.js v14`)**, a **Bilingual (Arabic + English) AI Moderation Engine**, a **Backend API & SQLite Relational Database**, a **Scheduled Daily Reporting Engine**, and a **Dark-Themed Web Administration Dashboard**.

---

## Architecture

1. **`packages/shared`**: Shared TypeScript domain types, Zod validation schemas, and Arabic/English anti-evasion text normalizer (`analyzeTextEvasion`, `computeTextSimilarity`).
2. **`apps/api`**: Express + WebSocket + SSE Backend API, SQLite (`node:sqlite`) database with versioned SQL migrations, Discord OAuth2 + RBAC + CSRF security, AI Moderation Engine (`openai`, `gemini`, `anthropic`, `groq`, `custom`), and Daily Report Scheduler.
3. **`apps/bot`**: Discord Gateway bot communicating strictly with the Backend API over authenticated HTTP & WebSocket (`x-bot-secret`), handling live message context buffers, spam detection, Discord timeouts/warnings/deletions/reversals, guild channel/role sync, and daily report publishing.
4. **`apps/web`**: React + Vite + Tailwind dark charcoal administration control center (`Overview`, `Rules`, `Punishments`, `Cases`, `Reports`, `Discord Config`, `AI Engine`, `Security & Audit`).

---

## Folder Structure

```text
ai-league-moderation/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── ai/                  # Multi-provider AI clients & strict policy-bound moderation engine
│   │   │   ├── config/              # Environment loader & provider key status helpers
│   │   │   ├── db/
│   │   │   │   ├── migrations/      # Versioned SQLite migrations (001_initial_schema.sql)
│   │   │   │   └── repositories/    # Config, Policy, Rule (+versions), Case/Action, Report, Auth repos
│   │   │   ├── middleware/          # Cookie session, CSRF, RBAC, and Bot secret verification
│   │   │   ├── routes/              # authRoutes, botRoutes, dashboardRoutes
│   │   │   ├── services/            # WebSocket BotBridge & Daily Report Scheduler
│   │   │   └── tests/               # AI Engine & end-to-end API/WS integration tests
│   │   └── tsconfig.json
│   ├── bot/
│   │   ├── src/
│   │   │   ├── config/              # Bot env validation
│   │   │   ├── services/            # API/WS client, SpamDetector, ChannelContextBuffer, Discord executor
│   │   │   └── tests/               # Bot service unit tests
│   │   └── tsconfig.json
│   └── web/
│       └── src/
│           ├── components/          # Layout, StatusBadge
│           ├── contexts/            # AuthContext
│           ├── lib/                 # CSRF-aware API client
│           └── pages/               # Overview, Rules, Punishments, Cases, Reports, DiscordConfig, AiConfig, Security, Login
├── packages/
│   └── shared/                      # Shared types, Zod schemas, bilingual anti-evasion normalizer + tests
├── .env.example
├── Dockerfile.api
├── Dockerfile.bot
├── docker-compose.yml
└── package.json
```

---

## 1. Environment Configuration

Copy `.env.example` to `.env` in the repository root and configure your secrets:

```bash
cp .env.example .env
```

Generate strong random 64-character hex strings for `SESSION_SECRET` and `BOT_API_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **Security**: Never commit `.env`. API keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `CUSTOM_AI_API_KEY`) and `DISCORD_BOT_TOKEN` stay strictly on the server and are never sent to the browser.

---

## 2. Database Setup

This system uses Node's built-in **`node:sqlite`** (`>=22.13.0`, tested on Node `v26.15.0`) with `PRAGMA foreign_keys = ON`, WAL mode, and versioned SQL migrations (`apps/api/src/db/migrations/`).

Run migrations and initialize the primary guild configuration:

```bash
npm run build
npm run migrate
```

The database file will be created at `SQLITE_DB_PATH` (default: `./data/moderation.db`).

---

## 3. Discord Bot & OAuth2 Setup

1. Go to the **Discord Developer Portal** → Create Application → **Bot**:
   - Copy the **Bot Token** → set `DISCORD_BOT_TOKEN` in `.env`.
   - Under **Privileged Gateway Intents**, enable:
     - **Server Members Intent**
     - **Message Content Intent**
2. Under **OAuth2 → URL Generator** (to invite the bot to your Discord League server):
   - Scopes: `bot`
   - Minimal Bot Permissions:
     - `View Channels`
     - `Read Message History`
     - `Send Messages`
     - `Embed Links`
     - `Manage Messages` (only if deleting violating messages)
     - `Moderate Members` (timeouts & timeout reversal)
     - `Kick Members` (only if using admin-approved kicks)
     - `Ban Members` (only if using admin-approved bans/unbans)
3. Under **OAuth2 → General** (for Dashboard login):
   - Copy **Client ID** → `DISCORD_CLIENT_ID`
   - Copy **Client Secret** → `DISCORD_CLIENT_SECRET`
   - Add Redirect URI: `http://localhost:4000/api/auth/discord/callback` (or your production `https://domain.com/api/auth/discord/callback`) → set `DISCORD_REDIRECT_URI`
4. Set `DISCORD_GUILD_ID` to your Discord server ID and `BOOTSTRAP_OWNER_DISCORD_ID` to your own Discord user ID so you are automatically signed in as `OWNER` on first OAuth2 login.

---

## 4. AI Provider Setup

Configure at least one provider API key in `.env`:

- **OpenAI**: set `OPENAI_API_KEY` (recommended model: `gpt-4o-mini` or `gpt-4.1-mini`)
- **Google Gemini**: set `GEMINI_API_KEY` (recommended model: `gemini-2.5-flash`)
- **Anthropic Claude**: set `ANTHROPIC_API_KEY` (recommended model: `claude-3-5-haiku-latest` or `claude-3-5-sonnet-latest`)
- **Groq**: set `GROQ_API_KEY` (recommended model: `llama-3.3-70b-versatile`)
- **Custom OpenAI-Compatible** (Groq, OpenRouter, vLLM, Ollama): set `CUSTOM_AI_API_KEY` and `CUSTOM_AI_BASE_URL`

Select the active provider, model, confidence thresholds, language mode (`bilingual_ar_en`), and context window size from the **AI Engine** page on the dashboard.

---

## 5. Local Development

Install dependencies (already installed if cloned locally; otherwise run `npm install`):

```bash
npm install
npm run build
```

Run the three integrated services in separate terminals:

```bash
# Terminal 1: Backend API + Database + AI Engine + Scheduler (http://localhost:4000)
npm run dev:api

# Terminal 2: Discord Bot (connects to Discord Gateway + Backend API WS/HTTP)
npm run dev:bot

# Terminal 3: Web Dashboard (http://localhost:5173, proxies /api -> :4000)
npm run dev:web
```

> **Optional Break-Glass Local Login**: If you want to test the dashboard locally before configuring Discord OAuth2, generate a scrypt password hash:
> ```bash
> node -e "const c=require('crypto');const s=c.randomBytes(16).toString('hex');console.log(s+':'+c.scryptSync('YourStrongPass!',s,64).toString('hex'))"
> ```
> Set `LOCAL_ADMIN_USERNAME` and `LOCAL_ADMIN_PASSWORD_HASH` in `.env`. Leave both empty in production to enforce Discord OAuth2 exclusively.

---

## 6. Running Automated Tests

```bash
npm run build
npm test
```

---

## 7. Production Deployment

### Option A: Docker Compose

1. Configure `.env` with `NODE_ENV=production`, HTTPS `API_BASE_URL`, `WEB_APP_URL`, `DISCORD_REDIRECT_URI`, strong `SESSION_SECRET` / `BOT_API_SECRET`, Discord tokens, and AI provider keys.
2. Start services:
   ```bash
   docker compose up -d --build
   ```
3. Put Nginx or Caddy in front of port `4000` with TLS (`https://`). Notice `Dockerfile.api` builds and serves the production React dashboard directly via `SERVE_STATIC_WEB=true`.

### Option B: Node.js + Reverse Proxy (PM2 / systemd)

```bash
npm ci
npm run build
npm run migrate
```

Run `NODE_ENV=production SERVE_STATIC_WEB=true npm run start:api` and `NODE_ENV=production npm run start:bot` as managed background services behind an HTTPS reverse proxy.
