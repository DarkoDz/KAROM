import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import type { AppEnv } from './config/env.js';
import { AppDatabase } from './db/database.js';
import { AuthRepository } from './db/repositories/authRepo.js';
import { CaseRepository } from './db/repositories/caseRepo.js';
import { ChatRepository } from './db/repositories/chatRepo.js';
import { CommunityRepository } from './db/repositories/communityRepo.js';
import { ConfigRepository } from './db/repositories/configRepo.js';
import { FeedbackRepository } from './db/repositories/feedbackRepo.js';
import { MemberRepository } from './db/repositories/memberRepo.js';
import { PolicyRepository } from './db/repositories/policyRepo.js';
import { ReportRepository } from './db/repositories/reportRepo.js';
import { RuleRepository } from './db/repositories/ruleRepo.js';
import { AiAdminBrainService } from './ai/adminBrain.js';
import { AiModerationEngine } from './ai/moderationEngine.js';
import { LiveAiProviderClient, type AiCompletionClient } from './ai/providers.js';
import { BotBridgeService } from './services/botBridge.js';
import { RaidDetectorService } from './services/raidDetector.js';
import { ReportSchedulerService } from './services/reportScheduler.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRoutes, type DiscordOAuthClient } from './routes/authRoutes.js';
import { createBotRoutes } from './routes/botRoutes.js';
import { createDashboardRoutes } from './routes/dashboardRoutes.js';
import { createPhase2Routes } from './routes/phase2Routes.js';

export interface AppInstance {
  app: express.Express;
  server: http.Server;
  db: AppDatabase;
  botBridge: BotBridgeService;
  reportScheduler: ReportSchedulerService;
  repos: {
    authRepo: AuthRepository;
    configRepo: ConfigRepository;
    policyRepo: PolicyRepository;
    ruleRepo: RuleRepository;
    caseRepo: CaseRepository;
    reportRepo: ReportRepository;
    feedbackRepo: FeedbackRepository;
    memberRepo: MemberRepository;
    communityRepo: CommunityRepository;
    chatRepo: ChatRepository;
  };
  close: () => Promise<void>;
}

export function createApp(options: {
  env: AppEnv;
  aiClient?: AiCompletionClient;
  oauthClient?: DiscordOAuthClient;
  startScheduler?: boolean;
}): AppInstance {
  const { env } = options;
  const db = new AppDatabase(env.sqliteDbPath);
  db.migrate();
  db.ensureServerInitialized(env.discordGuildId, true);

  const authRepo = new AuthRepository(db.sqlite);
  const configRepo = new ConfigRepository(db.sqlite);
  const policyRepo = new PolicyRepository(db.sqlite);
  const ruleRepo = new RuleRepository(db.sqlite);
  const caseRepo = new CaseRepository(db.sqlite);
  const reportRepo = new ReportRepository(db.sqlite);
  const feedbackRepo = new FeedbackRepository(db.sqlite);
  const memberRepo = new MemberRepository(db.sqlite);
  const communityRepo = new CommunityRepository(db.sqlite);
  const chatRepo = new ChatRepository(db.sqlite);

  const aiClient = options.aiClient ?? new LiveAiProviderClient(env);
  const aiEngine = new AiModerationEngine(aiClient);
  const raidDetector = new RaidDetectorService();
  const adminBrain = new AiAdminBrainService({
    aiClient,
    authRepo,
    configRepo,
    ruleRepo,
    caseRepo,
    reportRepo,
    feedbackRepo,
    memberRepo,
    communityRepo,
  });

  const botBridge = new BotBridgeService({
    botApiSecret: env.botApiSecret,
    authRepo,
    configRepo,
    caseRepo,
    reportRepo,
  });

  const reportScheduler = new ReportSchedulerService({
    configRepo,
    reportRepo,
    caseRepo,
    authRepo,
    botBridge,
  });

  const ensureServer = (serverId: string) => {
    db.ensureServerInitialized(serverId, true);
  };

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: env.webAppUrl,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts, please try again later.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const { requireAuth, requireCsrf, requireRole, requireBotSecret } = createAuthMiddleware(
    authRepo,
    botBridge
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'league-mod-api', timestamp: new Date().toISOString() });
  });

  app.use(
    '/api/auth',
    authLimiter,
    createAuthRoutes({
      env,
      authRepo,
      configRepo,
      requireAuth,
      requireCsrf,
      oauthClient: options.oauthClient,
    })
  );

  app.use(
    '/api/bot',
    requireBotSecret,
    createBotRoutes({
      env,
      authRepo,
      configRepo,
      ruleRepo,
      caseRepo,
      reportRepo,
      feedbackRepo,
      memberRepo,
      communityRepo,
      adminBrain,
      raidDetector,
      aiEngine,
      botBridge,
      ensureServer,
    })
  );

  // Enforce multi-server isolation for explicit and default dashboard server scopes.
  const enforceServerIsolation: express.RequestHandler = (req, res, next) => {
    const requested =
      typeof req.query.serverId === 'string' && req.query.serverId.trim()
        ? req.query.serverId.trim()
        : typeof req.headers['x-server-id'] === 'string' && req.headers['x-server-id'].trim()
        ? req.headers['x-server-id'].trim()
        : configRepo.getPrimaryServerId(env.discordGuildId);

    const serverRole = req.admin ? authRepo.getRoleForServer(req.admin, requested) : null;
    if (!serverRole) {
      res.status(403).json({ error: 'Access denied: you are not authorized for this Discord server.' });
      return;
    }
    req.serverRole = serverRole;
    next();
  };

  app.use(
    '/api',
    apiLimiter,
    requireAuth,
    requireCsrf,
    enforceServerIsolation,
    createPhase2Routes({
      env,
      authRepo,
      configRepo,
      feedbackRepo,
      memberRepo,
      communityRepo,
      chatRepo,
      adminBrain,
      botBridge,
      ensureServer,
    }),
    createDashboardRoutes({
      env,
      authRepo,
      configRepo,
      policyRepo,
      ruleRepo,
      caseRepo,
      reportRepo,
      feedbackRepo,
      aiEngine,
      botBridge,
      reportScheduler,
      ensureServer,
      requireRole,
    })
  );

  // Serve built React dashboard in production when static bundle is present
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(currentDir, '../../web/dist');
  const shouldServeStatic =
    (env.nodeEnv === 'production' || process.env.SERVE_STATIC_WEB === 'true') &&
    fs.existsSync(path.join(webDistDir, 'index.html'));

  if (shouldServeStatic) {
    app.use(express.static(webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  botBridge.attach(server);

  if (options.startScheduler !== false) {
    reportScheduler.start();
  }

  const close = async () => {
    reportScheduler.stop();
    botBridge.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    db.close();
  };

  return {
    app,
    server,
    db,
    botBridge,
    reportScheduler,
    repos: {
      authRepo,
      configRepo,
      policyRepo,
      ruleRepo,
      caseRepo,
      reportRepo,
      feedbackRepo,
      memberRepo,
      communityRepo,
      chatRepo,
    },
    close,
  };
}
