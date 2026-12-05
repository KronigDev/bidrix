import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.ts';
import type { Db } from '../db/pool.ts';
import { users } from '../db/schema.ts';
import { AppError } from '../http/errors.ts';
import { CSRF_COOKIE } from '../http/security.ts';
import { parseBody } from '../http/validate.ts';
import { adminExists, consumeSetupToken, SETUP_TOKEN_FILE } from './bootstrap.ts';
import { currentAuth, requireSession, requireUser, SESSION_COOKIE } from './guards.ts';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.ts';
import { LoginSchema, PasswordChangeSchema, SetupSchema } from './schemas.ts';
import {
  createSession,
  listSessions,
  resolveSession,
  revokeAllForUser,
  revokeSession,
  revokeSessionById,
  type SessionPolicy,
} from './sessions.ts';

export const APP_VERSION = (
  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }
).version;

const FIFTEEN_MIN = 15 * 60_000;
const INVALID = () => new AppError('INVALID_CREDENTIALS', 401, 'Benutzername oder Passwort ist falsch');

export interface AuthDeps {
  db: Db;
  config: Config;
  now: () => number;
}

export function sessionPolicy(config: Config, now: () => number): SessionPolicy {
  return { idleHours: config.sessionIdleHours, absoluteDays: config.sessionAbsoluteDays, now };
}

export function registerAuth(app: FastifyInstance, deps: AuthDeps): void {
  const { db, config } = deps;
  const policy = sessionPolicy(config, deps.now);

  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (req) => {
    // Wie beim CSRF-Schutz zählt die gefundene Route (`/%61pi/…` ist `/api/…`); ohne Route die rohe URL.
    const path = req.routeOptions.url ?? req.url;
    req.auth =
      path.startsWith('/api/') && !path.startsWith('/api/v1/')
        ? await resolveSession(db, policy, req.cookies[SESSION_COOKIE])
        : null;
  });

  async function startSession(req: FastifyRequest, reply: FastifyReply, userId: string): Promise<void> {
    const old = req.cookies[SESSION_COOKIE];
    if (old) await revokeSession(db, old);
    const s = await createSession(db, policy, userId, req.headers['user-agent']);
    void reply.setCookie(SESSION_COOKIE, s.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      expires: s.expiresAt,
    });
    void reply.setCookie(CSRF_COOKIE, s.csrf, {
      path: '/',
      sameSite: 'strict',
      secure: config.secureCookies,
    });
  }

  app.get('/api/instance', async () => ({
    setupRequired: !(await adminExists(db)),
    version: APP_VERSION,
    authorName: config.authorName,
    authorUrl: config.authorUrl,
    repositoryUrl: config.repositoryUrl,
  }));

  app.post(
    '/api/setup',
    { config: { rateLimit: { max: 5, timeWindow: FIFTEEN_MIN } } },
    async (req, reply) => {
      if (await adminExists(db)) throw new AppError('CONFLICT', 409, 'Die Instanz ist bereits eingerichtet');
      const body = parseBody(SetupSchema, req.body);
      const hash = await hashPassword(body.password);
      const now = deps.now();
      const userId = await db.transaction(async (tx) => {
        if (!(await consumeSetupToken(tx, body.token, now))) {
          throw new AppError('INVALID_SETUP_TOKEN', 401, 'Setup-Token ist ungültig oder abgelaufen');
        }
        const exists = await tx.execute(sql`select 1 from bidrix.users where role = 'admin' limit 1`);
        if (exists.rows.length > 0)
          throw new AppError('CONFLICT', 409, 'Die Instanz ist bereits eingerichtet');
        const [u] = await tx
          .insert(users)
          .values({
            username: body.username,
            usernameLower: body.username.toLowerCase(),
            passwordHash: hash,
            role: 'admin',
          })
          .returning({ id: users.id });
        return u?.id ?? '';
      });
      await rm(join(config.dataDir, SETUP_TOKEN_FILE), { force: true });
      await startSession(req, reply, userId);
      return reply.status(201).send({ ok: true });
    },
  );

  app.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: FIFTEEN_MIN,
          keyGenerator: (req: FastifyRequest) => {
            const u = (req.body as { username?: unknown } | undefined)?.username;
            return `${req.ip}|${typeof u === 'string' ? u.trim().toLowerCase().slice(0, 40) : ''}`;
          },
        },
      },
    },
    async (req, reply) => {
      const body = parseBody(LoginSchema, req.body);
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.usernameLower, body.username.trim().toLowerCase()))
        .limit(1);
      const ok = u
        ? await verifyPassword(u.passwordHash, body.password)
        : await burnPasswordCheck(body.password);
      if (!u || !ok || u.disabled) throw INVALID();
      await startSession(req, reply, u.id);
      return {
        user: { id: u.id, username: u.username, role: u.role, mustChangePassword: u.mustChangePassword },
      };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await revokeSession(db, token);
    void reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.status(204).send();
  });

  app.get('/api/auth/me', { preHandler: requireSession }, (req) => ({
    user: currentAuth(req, { allowPendingPasswordChange: true }).user,
  }));

  app.post('/api/auth/password', { preHandler: requireSession }, async (req, reply) => {
    const auth = currentAuth(req, { allowPendingPasswordChange: true });
    const body = parseBody(PasswordChangeSchema, req.body);
    const [u] = await db.select().from(users).where(eq(users.id, auth.user.id)).limit(1);
    if (!u || !(await verifyPassword(u.passwordHash, body.current))) throw INVALID();
    await db
      .update(users)
      .set({
        passwordHash: await hashPassword(body.next),
        mustChangePassword: false,
        updatedAt: new Date(deps.now()),
      })
      .where(eq(users.id, u.id));
    await revokeAllForUser(db, u.id);
    await startSession(req, reply, u.id);
    return reply.status(204).send();
  });

  app.get('/api/auth/sessions', { preHandler: requireUser }, async (req) => {
    const auth = currentAuth(req);
    return { sessions: await listSessions(db, auth.user.id, auth.session.id) };
  });

  app.delete<{ Params: { id: string } }>(
    '/api/auth/sessions/:id',
    { preHandler: requireUser },
    async (req, reply) => {
      const auth = currentAuth(req);
      if (
        !/^[0-9a-f-]{36}$/u.test(req.params.id) ||
        !(await revokeSessionById(db, auth.user.id, req.params.id))
      ) {
        throw new AppError('NOT_FOUND', 404, 'Sitzung nicht gefunden');
      }
      return reply.status(204).send();
    },
  );
}
