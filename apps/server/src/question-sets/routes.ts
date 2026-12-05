import { QuestionSchema, QuestionSetFileSchema, questionSetWarnings } from '@bidrix/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAuth, requireUser } from '../auth/guards.ts';
import type { Db } from '../db/pool.ts';
import { AppError } from '../http/errors.ts';
import { parseBody } from '../http/validate.ts';
import { exportCsv, previewCsv } from './csv.ts';
import {
  archiveSet,
  createSet,
  deleteSet,
  duplicateSet,
  exportSet,
  getSet,
  importFile,
  ListFilterSchema,
  listSets,
  publishedQuestions,
  publishSet,
  replaceQuestions,
  SetMetaPatchSchema,
  SetMetaSchema,
  updateSetMeta,
  type Actor,
} from './service.ts';

const QuestionsBody = z.strictObject({ questions: z.array(QuestionSchema).max(500) });
const CsvText = z.string().max(900_000);
const CsvPreviewBody = z.strictObject({ text: CsvText });
const CsvImportBody = z.strictObject({ meta: SetMetaSchema, text: CsvText });
const ExportQuery = z.object({ format: z.enum(['json', 'csv']).default('json') });

type IdParams = { Params: { id: string } };

function actorOf(req: Parameters<typeof currentAuth>[0]): Actor {
  const { user } = currentAuth(req);
  return { id: user.id, role: user.role };
}

function fileSlug(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[^\w\s-]/gu, '')
      .trim()
      .replace(/\s+/gu, '-')
      .toLowerCase()
      .slice(0, 60) || 'fragenset'
  );
}

export function registerQuestionSets(app: FastifyInstance, db: Db): void {
  void app.register((s, _opts, done) => {
    s.addHook('preHandler', requireUser);

    s.get('/api/question-sets', async (req) => {
      const filter = parseBody(ListFilterSchema, req.query);
      return { sets: await listSets(db, actorOf(req), filter) };
    });

    s.post('/api/question-sets', async (req, reply) => {
      const meta = parseBody(SetMetaSchema, req.body);
      const id = await db.transaction((tx) => createSet(tx, actorOf(req).id, meta));
      return reply.status(201).send({ id });
    });

    s.get<IdParams>('/api/question-sets/:id', (req) => getSet(db, actorOf(req), req.params.id));
    s.get<IdParams>('/api/question-sets/:id/published-questions', (req) =>
      publishedQuestions(db, actorOf(req), req.params.id),
    );

    s.patch<IdParams>('/api/question-sets/:id', async (req) => {
      await updateSetMeta(db, actorOf(req), req.params.id, parseBody(SetMetaPatchSchema, req.body));
      return { ok: true };
    });

    s.put<IdParams>('/api/question-sets/:id/questions', async (req) => {
      const body = parseBody(QuestionsBody, req.body);
      await replaceQuestions(db, actorOf(req), req.params.id, body.questions);
      return { ok: true };
    });

    s.delete<IdParams>('/api/question-sets/:id', async (req, reply) => {
      await deleteSet(db, actorOf(req), req.params.id);
      return reply.status(204).send();
    });

    s.post<IdParams>('/api/question-sets/:id/duplicate', async (req, reply) => {
      const id = await duplicateSet(db, actorOf(req), req.params.id);
      return reply.status(201).send({ id });
    });

    s.post<IdParams>('/api/question-sets/:id/publish', async (req) =>
      publishSet(db, actorOf(req), req.params.id),
    );

    s.post<IdParams>('/api/question-sets/:id/archive', async (req) => {
      await archiveSet(db, actorOf(req), req.params.id);
      return { ok: true };
    });

    s.get<IdParams>('/api/question-sets/:id/export', async (req, reply) => {
      const { format } = parseBody(ExportQuery, req.query);
      const file = await exportSet(db, actorOf(req), req.params.id);
      const name = fileSlug(file.title);
      if (format === 'csv') {
        return reply
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="${name}.csv"`)
          .send(exportCsv(file.questions));
      }
      return reply.header('content-disposition', `attachment; filename="${name}.bidrix.json"`).send(file);
    });

    s.post('/api/question-sets/import/json', async (req, reply) => {
      const file = parseBody(QuestionSetFileSchema, req.body);
      const id = await importFile(db, actorOf(req).id, file);
      return reply.status(201).send({ id, warnings: questionSetWarnings(file) });
    });

    s.post('/api/question-sets/import/csv/preview', (req) =>
      previewCsv(parseBody(CsvPreviewBody, req.body).text),
    );

    s.post('/api/question-sets/import/csv', async (req, reply) => {
      const body = parseBody(CsvImportBody, req.body);
      const preview = previewCsv(body.text);
      if (preview.errors.length > 0)
        throw new AppError('VALIDATION', 400, 'Die CSV-Datei enthält Fehler', preview.errors);
      if (preview.questions.length === 0)
        throw new AppError('VALIDATION', 400, 'Die CSV-Datei enthält keine Fragen');
      const id = await db.transaction((tx) => createSet(tx, actorOf(req).id, body.meta, preview.questions));
      return reply.status(201).send({ id });
    });

    done();
  });
}
