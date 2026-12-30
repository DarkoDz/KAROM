import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { adminUiPreferencesSchema } from '@league-mod/shared';
import type { AppEnv } from '../config/env.js';
import type { AuthRepository } from '../db/repositories/authRepo.js';
import type { ConfigRepository } from '../db/repositories/configRepo.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';

export interface DiscordOAuthClient {
  exchangeCode(code: string): Promise<{ access_token: string; token_type: string }>;
  fetchUser(accessToken: string): Promise<{
    id: string;
    username: string;
    global_name?: string | null;
    avatar?: string | null;
  }>;
  fetchUserGuilds(accessToken: string): Promise<Array<{ id: string; permissions: string }>>;
}

export function createDefaultDiscordOAuthClient(env: AppEnv): DiscordOAuthClient {
  return {
    async exchangeCode(code: string) {
      const body = new URLSearchParams({
        client_id: env.discordClientId,
        client_secret: env.discordClientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: env.discordRedirectUri,
      });
      const res = await fetch('https://discord.com/api/v10/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Discord token exchange failed (${res.status}): ${text.slice(0, 200)}`);
      }
      return (await res.json()) as { access_token: string; token_type: string };
    },

    async fetchUser(accessToken: string) {
      const res = await fetch('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        throw new Error(`Discord user profile request failed (${res.status})`);
      }
      return (await res.json()) as {
        id: string;
        username: string;
        global_name?: string | null;
        avatar?: string | null;
      };
    },

    async fetchUserGuilds(accessToken: string) {
      const res = await fetch('https://discord.com/api/v10/users/@me/guilds', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        throw new Error(`Discord guilds request failed (${res.status})`);
      }
      return (await res.json()) as Array<{ id: string; permissions: string }>;
    },
  };
}

function verifyScryptPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

const localLoginSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(200),
});

export function createAuthRoutes(deps: {
  env: AppEnv;
  authRepo: AuthRepository;
  configRepo: ConfigRepository;
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>['requireAuth'];
  requireCsrf: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>['requireCsrf'];
  oauthClient?: DiscordOAuthClient;
}) {
  const router = Router();
  const oauthClient = deps.oauthClient ?? createDefaultDiscordOAuthClient(deps.env);
  const isProd = deps.env.nodeEnv === 'production';

  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProd,
    path: '/',
  };

  router.get('/providers', (_req, res) => {
    res.json({
      discordOAuthEnabled: Boolean(deps.env.discordClientId && deps.env.discordClientSecret),
      localAdminEnabled: Boolean(
        deps.env.localAdminUsername && deps.env.localAdminPasswordHash
      ),
    });
  });

  router.get('/discord', (_req, res) => {
    if (!deps.env.discordClientId || !deps.env.discordClientSecret) {
      res.status(503).json({
        error: 'Discord OAuth2 is not configured on the server (DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET missing).',
      });
      return;
    }

    const state = randomBytes(24).toString('hex');
    res.cookie('oauth_state', state, {
      ...cookieOptions,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: deps.env.discordClientId,
      response_type: 'code',
      redirect_uri: deps.env.discordRedirectUri,
      scope: 'identify guilds',
      state,
    });

    res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
  });

  router.get('/discord/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const cookieState = typeof req.cookies?.oauth_state === 'string' ? req.cookies.oauth_state : '';

    res.clearCookie('oauth_state', { path: '/' });

    if (!code || !state || !cookieState || state !== cookieState) {
      res.redirect(`${deps.env.webAppUrl}/login?error=invalid_oauth_state`);
      return;
    }

    try {
      const tokenData = await oauthClient.exchangeCode(code);
      const profile = await oauthClient.fetchUser(tokenData.access_token);
      const avatarUrl = profile.avatar
        ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png`
        : null;

      let admin = deps.authRepo.findAdminByDiscordId(profile.id);
      const primaryServerId = deps.configRepo.getPrimaryServerId(deps.env.discordGuildId);

      if (!admin) {
        if (deps.env.bootstrapOwnerDiscordId && profile.id === deps.env.bootstrapOwnerDiscordId) {
          admin = deps.authRepo.upsertAdmin({
            discordUserId: profile.id,
            username: profile.username,
            displayName: profile.global_name ?? null,
            avatarUrl,
            role: 'OWNER',
            updateLoginTimestamp: true,
          });
        } else if (deps.env.allowDiscordAdminAutoProvision) {
          const guilds = await oauthClient.fetchUserGuilds(tokenData.access_token);
          const targetGuild = guilds.find((g) => g.id === primaryServerId);
          const ADMINISTRATOR_BIT = 0x8n;
          const hasAdminPerm =
            targetGuild !== undefined &&
            (BigInt(targetGuild.permissions) & ADMINISTRATOR_BIT) === ADMINISTRATOR_BIT;

          if (hasAdminPerm) {
            admin = deps.authRepo.upsertAdmin({
              discordUserId: profile.id,
              username: profile.username,
              displayName: profile.global_name ?? null,
              avatarUrl,
              role: 'ADMIN',
              updateLoginTimestamp: true,
            });
          }
        }
      } else if (admin.isActive) {
        admin = deps.authRepo.upsertAdmin({
          discordUserId: profile.id,
          username: profile.username,
          displayName: profile.global_name ?? null,
          avatarUrl,
          role: admin.role,
          updateLoginTimestamp: true,
        });
      }

      if (!admin || !admin.isActive) {
        deps.authRepo.writeAuditLog({
          serverId: primaryServerId,
          actorUsername: profile.username,
          actorType: 'SYSTEM',
          action: 'OAUTH_LOGIN_DENIED',
          entityType: 'administrator',
          entityId: profile.id,
          ipAddress: req.ip ?? null,
        });
        res.redirect(`${deps.env.webAppUrl}/login?error=unauthorized_discord_account`);
        return;
      }

      const session = deps.authRepo.createSession(
        admin.id,
        req.ip ?? null,
        req.get('user-agent') ?? null,
        24
      );

      deps.authRepo.writeAuditLog({
        serverId: primaryServerId,
        adminId: admin.id,
        actorUsername: admin.username,
        actorType: 'ADMIN',
        action: 'ADMIN_LOGIN_DISCORD',
        entityType: 'session',
        ipAddress: req.ip ?? null,
      });

      res.cookie(SESSION_COOKIE_NAME, session.rawToken, {
        ...cookieOptions,
        maxAge: 24 * 3600 * 1000,
      });

      res.redirect(`${deps.env.webAppUrl}/`);
    } catch (err) {
      console.error('[auth] Discord OAuth callback error:', err);
      res.redirect(`${deps.env.webAppUrl}/login?error=oauth_exchange_failed`);
    }
  });

  router.post('/local', (req, res) => {
    if (!deps.env.localAdminUsername || !deps.env.localAdminPasswordHash) {
      res.status(403).json({
        error: 'Local administrator login is disabled. Sign in with Discord OAuth2.',
      });
      return;
    }

    const parsed = localLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid credentials payload' });
      return;
    }

    const usernameMatch = parsed.data.username === deps.env.localAdminUsername;
    const passwordMatch = verifyScryptPassword(
      parsed.data.password,
      deps.env.localAdminPasswordHash
    );

    if (!usernameMatch || !passwordMatch) {
      deps.authRepo.writeAuditLog({
        actorUsername: parsed.data.username,
        actorType: 'SYSTEM',
        action: 'LOCAL_LOGIN_FAILED',
        entityType: 'session',
        ipAddress: req.ip ?? null,
      });
      res.status(401).json({ error: 'Invalid username or password' });
      return;
    }

    const localDiscordId = deps.env.bootstrapOwnerDiscordId || `local:${deps.env.localAdminUsername}`;
    const admin = deps.authRepo.upsertAdmin({
      discordUserId: localDiscordId,
      username: deps.env.localAdminUsername,
      displayName: 'Local Bootstrap Owner',
      role: 'OWNER',
      updateLoginTimestamp: true,
    });

    const session = deps.authRepo.createSession(
      admin.id,
      req.ip ?? null,
      req.get('user-agent') ?? null,
      24
    );

    deps.authRepo.writeAuditLog({
      serverId: deps.configRepo.getPrimaryServerId(deps.env.discordGuildId),
      adminId: admin.id,
      actorUsername: admin.username,
      actorType: 'ADMIN',
      action: 'ADMIN_LOGIN_LOCAL',
      entityType: 'session',
      ipAddress: req.ip ?? null,
    });

    res.cookie(SESSION_COOKIE_NAME, session.rawToken, {
      ...cookieOptions,
      maxAge: 24 * 3600 * 1000,
    });

    res.json({
      admin,
      csrfToken: session.csrfToken,
      activeServerId: deps.configRepo.getPrimaryServerId(deps.env.discordGuildId),
    });
  });

  router.get('/me', deps.requireAuth, (req, res) => {
    res.json({
      admin: req.admin,
      csrfToken: req.csrfToken,
      activeServerId: deps.configRepo.getPrimaryServerId(deps.env.discordGuildId),
    });
  });

  router.patch('/preferences', deps.requireAuth, deps.requireCsrf, (req, res) => {
    const parsed = adminUiPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = deps.authRepo.updateAdminUiPreferences(req.admin!.id, parsed.data);
    res.json({ admin: updated, uiPreferences: updated?.uiPreferences });
  });

  router.post('/logout', deps.requireAuth, deps.requireCsrf, (req, res) => {
    if (req.sessionRawToken) {
      deps.authRepo.deleteSession(req.sessionRawToken);
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  return router;
}
