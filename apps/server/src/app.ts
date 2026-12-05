import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import type { Config } from './config.ts';
import type { Database } from './db/pool.ts';
import { AppError, codeForStatus, type ErrorBody } from './http/errors.ts';
import { CSP_DIRECTIVES, CSRF_COOKIE, csrfGuard } from './http/security.ts';
import { registerAdmin } from './admin/routes.ts';
import { registerApiV1 } from './api-v1/routes.ts';
import { registerAuth } from './auth/routes.ts';
import { registerHistory } from './history/routes.ts';
import { registerQuestionSets } from './question-sets/routes.ts';
import { NotesService } from './game/notes.ts';
import { TeamNotesService } from './game/team-notes.ts';
import { GameService } from './game/service.ts';
import { TimerScheduler } from './game/timers.ts';
import { RealtimeHub } from './realtime/hub.ts';
import { registerRooms } from './rooms/routes.ts';
import { RoomService } from './rooms/service.ts';
import { TeamService } from './rooms/teams.ts';

export interface Pingable {
  ping(): Promise<void>;
}

export interface AppDeps {
  config: Config;
  db: Pingable;
  database?: Database;
  logger?: FastifyBaseLogger;
  clock?: () => number;
  stats?: () => { connectedSockets: number };
  random?: () => number;
  /** Wird nach dem Schließen eines Raums aufgerufen (z. B. Sockets trennen). */
  onRoomClosed?: (roomId: string) => void | Promise<void>;
}

export interface Services {
  games: GameService;
  rooms: RoomService;
  notes: NotesService;
  teamNotes: TeamNotesService;
  teams: TeamService;
  timers: TimerScheduler;
  realtime: RealtimeHub;
}

declare module 'fastify' {
  interface FastifyInstance {
    bidrix: Services | null;
  }
}

export const BODY_LIMIT = 1024 * 1024;

export const LOG_REDACT = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-bidrix-csrf"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  '*.pin',
];

/**
 * Zuschauer- und Präsentationslinks tragen ihr Token im Pfad (`/watch/…`, `/display/…`, `/api/spectate/…`,
 * `/api/display/…`). Das Request-Log nennt stattdessen `…`, damit wer Logs liest, keine gültigen Links erhält.
 */
export function maskLogUrl(url: string): string {
  return url.replace(/^(\/(?:api\/spectate|api\/display|watch|display)\/)[^/?#]+/u, '$1…');
}

function requestSerializer(req: FastifyRequest) {
  return {
    method: req.method,
    url: maskLogUrl(req.url),
    host: req.host,
    remoteAddress: req.ip,
    remotePort: req.socket.remotePort,
  };
}

function trustProxyOption(config: Config): FastifyServerOptions['trustProxy'] {
  const tp = config.trustProxy;
  if (typeof tp === 'number') return (_addr: string, hop: number) => hop < tp;
  return tp;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const base: FastifyServerOptions = {
    bodyLimit: BODY_LIMIT,
    trustProxy: trustProxyOption(config),
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    childLoggerFactory: (logger, bindings, opts) =>
      logger.child(bindings, { ...opts, serializers: { ...opts.serializers, req: requestSerializer } }),
  };
  const app: FastifyInstance = deps.logger
    ? Fastify({ ...base, loggerInstance: deps.logger })
    : Fastify({ ...base, logger: { level: config.logLevel, redact: LOG_REDACT } });

  app.addHook('onRequest', async (req, reply) => {
    void reply.header('x-request-id', req.id);
    await Promise.resolve();
  });

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: CSP_DIRECTIVES },
    crossOriginEmbedderPolicy: false,
    hsts: config.secureCookies ? { maxAge: 15552000 } : false,
  });
  await app.register(rateLimit, {
    global: false,
    hook: 'preHandler',
    errorResponseBuilder: () =>
      new AppError('RATE_LIMITED', 429, 'Zu viele Anfragen – bitte später erneut versuchen'),
  });
  app.addHook('preHandler', csrfGuard(config.publicOrigin));

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    const status = err instanceof AppError ? err.status : (err.statusCode ?? 500);
    const code = err instanceof AppError ? err.code : codeForStatus(status);
    if (status >= 500) req.log.error({ err }, 'request failed');
    const body: ErrorBody = {
      error: {
        code,
        message: status >= 500 ? 'Interner Fehler' : err.message,
        requestId: req.id,
        ...(err instanceof AppError && err.details !== undefined ? { details: err.details } : {}),
      },
    };
    return reply.status(status).send(body);
  });

  // Healthchecks (Docker alle 15 s, Monitoring) nur ab Stufe warn loggen, damit sie das Info-Log nicht fluten.
  const probe = { logLevel: 'warn' } as const;
  app.get('/api/health', probe, () => ({ status: 'ok' }));
  app.get('/api/ready', probe, async (_req, reply) => {
    try {
      await deps.db.ping();
      return { status: 'ready' };
    } catch {
      return reply.status(503).send({ status: 'unavailable' });
    }
  });
  app.get('/api/session/csrf', (req, reply) => {
    const existing = req.cookies[CSRF_COOKIE];
    const token =
      existing && /^[\w-]{43}$/u.test(existing) ? existing : randomBytes(32).toString('base64url');
    void reply.setCookie(CSRF_COOKIE, token, {
      path: '/',
      sameSite: 'strict',
      secure: config.secureCookies,
      httpOnly: false,
    });
    return { token };
  });

  app.decorate('bidrix', null);
  if (deps.database) {
    const db = deps.database.db;
    const now = deps.clock ?? Date.now;
    const random = deps.random ?? Math.random;
    const games = new GameService({ db, now, random, log: app.log });
    const rooms = new RoomService({
      db,
      config,
      games,
      now,
      random,
      ...(deps.onRoomClosed ? { onRoomClosed: deps.onRoomClosed } : {}),
    });
    const notes = new NotesService({ db, games });
    const teamNotes = new TeamNotesService({ db });
    const teams = new TeamService({ db, games, rooms, now });
    const timers = new TimerScheduler({ games, now, log: app.log });
    games.onCommit((c) => {
      timers.apply(c.roomId, c.timer);
    });
    const realtime = new RealtimeHub({
      app,
      db,
      config,
      games,
      rooms,
      notes,
      teamNotes,
      now,
      log: app.log,
    });
    app.addHook('preClose', async () => {
      await realtime.close();
    });
    // Abmelden, Passwortwechsel, Sperren, Rollenwechsel, Sitzungswiderruf: Regie-Sockets sofort neu prüfen.
    app.addHook('onResponse', async (req) => {
      if (req.method === 'GET' || !/^\/api\/(auth|admin\/users)\b/u.test(req.routeOptions.url ?? req.url))
        return;
      await realtime.revalidateHosts().catch((err: unknown) => {
        app.log.error({ err }, 'host revalidation failed');
      });
    });
    app.addHook('onClose', async () => {
      timers.clearAll();
      await timers.idle();
    });
    app.bidrix = { games, rooms, notes, teamNotes, teams, timers, realtime };
    registerAuth(app, { db, config, now });
    registerAdmin(app, {
      db: deps.database.db,
      config,
      now: deps.clock ?? Date.now,
      stats: deps.stats ?? (() => ({ connectedSockets: app.bidrix?.realtime.connectedSockets ?? 0 })),
      onRoomClosed: (roomId) => rooms.afterClose(roomId),
    });
    registerHistory(app, deps.database.db);
    registerQuestionSets(app, deps.database.db);
    registerApiV1(app, { db, config, now });
    registerRooms(app, rooms, teams, config);
  }

  const webRoot = resolve(config.webDistDir);
  const hasWeb = existsSync(resolve(webRoot, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webRoot,
      wildcard: false,
      setHeaders(res, path) {
        void res.header(
          'cache-control',
          /[\\/]assets[\\/]/u.test(path) ? 'public, max-age=31536000, immutable' : 'no-store',
        );
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    if (!req.url.startsWith('/api/') && !req.url.startsWith('/socket.io') && hasWeb && req.method === 'GET') {
      return reply.header('cache-control', 'no-store').sendFile('index.html');
    }
    const body: ErrorBody = { error: { code: 'NOT_FOUND', message: 'Nicht gefunden', requestId: req.id } };
    return reply.status(404).send(body);
  });

  return app;
}
