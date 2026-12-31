import type { NextFunction, Request, Response } from 'express';
import type { Administrator, AdminRole } from '@league-mod/shared';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { BotBridgeService } from '../services/botBridge.js';

export const SESSION_COOKIE_NAME = 'league_mod_session';

declare global {
  namespace Express {
    interface Request {
      admin?: Administrator;
      serverRole?: AdminRole;
      csrfToken?: string;
      sessionRawToken?: string;
    }
  }
}

export function createAuthMiddleware(authRepo: AuthRepository, botBridge: BotBridgeService) {
  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const session = authRepo.getSession(rawToken);
    if (!session) {
      res.clearCookie(SESSION_COOKIE_NAME);
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    req.admin = session.admin;
    req.csrfToken = session.csrfToken;
    req.sessionRawToken = rawToken;
    next();
  }

  function requireCsrf(req: Request, res: Response, next: NextFunction): void {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    const headerToken = req.headers['x-csrf-token'];
    if (!req.csrfToken || typeof headerToken !== 'string' || headerToken !== req.csrfToken) {
      res.status(403).json({ error: 'Invalid or missing CSRF token' });
      return;
    }
    next();
  }

  function requireRole(...allowedRoles: AdminRole[]) {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!req.admin) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const effectiveRole = req.serverRole ?? req.admin.role;
      if (!allowedRoles.includes(effectiveRole)) {
        res.status(403).json({
          error: `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}`,
        });
        return;
      }
      next();
    };
  }

  function requireBotSecret(req: Request, res: Response, next: NextFunction): void {
    const secret = String(req.headers['x-bot-secret'] || '');
    if (!botBridge.verifySecret(secret)) {
      res.status(401).json({ error: 'Invalid bot authentication secret' });
      return;
    }
    next();
  }

  return { requireAuth, requireCsrf, requireRole, requireBotSecret };
}
