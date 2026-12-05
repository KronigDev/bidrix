import { QuestionSchema, QuestionSetFileSchema, questionSetWarnings } from '@bidrix/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentAuth, requireUser } from '../auth/guards.ts';
import { hashToken } from '../auth/tokens.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/pool.ts';
import { AppError } from '../http/errors.ts';
import { parseBody } from '../http/validate.ts';
import {
  appendQuestions,
  deleteSet,
  getSetAsFile,
  importFile,
  ListFilterSchema,
  listSets,
  publishSet,
  replaceSetContent,
  updateSetMeta,
  type Actor,
} from '../question-sets/service.ts';
import { openApiDocument, questionSetJsonSchema } from './openapi.ts';
import {
  bearerToken,
  createApiToken,
  CreateTokenSchema,
  listApiTokens,
  requireScope,
  resolveBearer,
  revokeApiToken,
} from './tokens.ts';

const AppendBody = z.strictObject({ questions: z.array(QuestionSchema).min(1).max(500) });
const PublishBody = z.strictObject({ visibility: z.enum(['private', 'instance']).optional() }).default({});
type IdParams = { Params: { id: string } };

export interface ApiV1Deps {
  db: Db;
  config: Config;
  now: () => number;
}

function actor(req: FastifyRequest): Actor {
  const b = req.bearer;
  if (!b) throw new AppError('UNAUTHORIZED', 401, 'Gültiges API-Token erforderlich');
  return { id: b.user.id, role: b.user.role };
}

/** Token-Verwaltung (Cookie-Sitzung + CSRF) und die Bearer-API unter /api/v1. */
export function registerApiV1(app: FastifyInstance, deps: ApiV1Deps): void {
  const { db } = deps;
  app.decorateRequest('bearer', null);

  void app.register((s, _o, done) => {
    s.addHook('preHandler', requireUser);
    s.get('/api/auth/api-tokens', async (req) => ({
      tokens: await listApiTokens(db, currentAuth(req).user.id),
    }));
    s.post('/api/auth/api-tokens', async (req, reply) => {
      const input = parseBody(CreateTokenSchema, req.body);
      const created = await createApiToken(db, currentAuth(req).user.id, input, deps.now());
      return reply.status(201).send(created);
    });
    s.delete<IdParams>('/api/auth/api-tokens/:id', async (req, reply) => {
      if (!(await revokeApiToken(db, currentAuth(req).user.id, req.params.id, deps.now()))) {
        throw new AppError('NOT_FOUND', 404, 'Token nicht gefunden');
      }
      return reply.status(204).send();
    });
    done();
  });

  // Öffentliche Beschreibungen für Maschinen – ohne Anmeldung, ohne Geheimnisse.
  app.get('/api/v1/schema/question-set.json', () => questionSetJsonSchema());
  app.get('/api/v1/openapi.json', () => openApiDocument(deps.config.publicOrigin));

  void app.register((s, _o, done) => {
    s.addHook('onRequest', async (req) => {
      req.bearer = await resolveBearer(db, bearerToken(req), deps.now());
    });
    const limited = {
      rateLimit: {
        max: 60,
        timeWindow: 60_000,
        keyGenerator: (req: FastifyRequest) => {
          const tk = bearerToken(req);
          return tk ? `tok:${hashToken(tk).toString('base64url')}` : `ip:${req.ip}`;
        },
      },
    };
    const readOpts = { config: limited, preHandler: requireScope('question-sets:read') };
    const writeOpts = { config: limited, preHandler: requireScope('question-sets:write') };

    s.get('/api/v1/question-sets', readOpts, async (req) => ({
      sets: await listSets(db, actor(req), parseBody(ListFilterSchema, req.query)),
    }));

    s.post('/api/v1/question-sets/validate', readOpts, (req) => {
      const r = QuestionSetFileSchema.safeParse(req.body);
      return r.success
        ? {
            valid: true,
            errors: [],
            warnings: questionSetWarnings(r.data),
            questionCount: r.data.questions.length,
          }
        : {
            valid: false,
            errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
            warnings: [],
            questionCount: null,
          };
    });

    s.post('/api/v1/question-sets', writeOpts, async (req, reply) => {
      const file = parseBody(QuestionSetFileSchema, req.body);
      const id = await importFile(db, actor(req).id, file);
      return reply.status(201).send({ id, status: 'draft', warnings: questionSetWarnings(file) });
    });

    s.get<IdParams>('/api/v1/question-sets/:id', readOpts, (req) =>
      getSetAsFile(db, actor(req), req.params.id),
    );

    s.put<IdParams>('/api/v1/question-sets/:id', writeOpts, async (req) => {
      const file = parseBody(QuestionSetFileSchema, req.body);
      await replaceSetContent(db, actor(req), req.params.id, file);
      return { ok: true, questionCount: file.questions.length };
    });

    s.delete<IdParams>('/api/v1/question-sets/:id', writeOpts, async (req, reply) => {
      await deleteSet(db, actor(req), req.params.id);
      return reply.status(204).send();
    });

    s.post<IdParams>('/api/v1/question-sets/:id/questions', writeOpts, async (req) => {
      const body = parseBody(AppendBody, req.body);
      return { questionCount: await appendQuestions(db, actor(req), req.params.id, body.questions) };
    });

    s.post<IdParams>('/api/v1/question-sets/:id/publish', writeOpts, async (req) => {
      const body = parseBody(PublishBody, req.body ?? {});
      const a = actor(req);
      if (body.visibility) await updateSetMeta(db, a, req.params.id, { visibility: body.visibility });
      return publishSet(db, a, req.params.id);
    });

    done();
  });
}
