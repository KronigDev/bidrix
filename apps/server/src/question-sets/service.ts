import { QuestionSetFileSchema, type Question, type QuestionSetFile } from '@bidrix/shared';
import { and, asc, count, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Executor } from '../db/pool.ts';
import {
  answerAliases,
  answers,
  questionSets,
  questions,
  questionSetVersions,
  rooms,
  seedTombstones,
  users,
} from '../db/schema.ts';
import { AppError } from '../http/errors.ts';

/**
 * Fragensets: Verwaltung, Rechte, Versionen. Sichtbarkeit: Eigentümer und Admins sehen alles,
 * andere Moderatoren nur instanzweit veröffentlichte Sets. Nicht sichtbare Sets sind „nicht gefunden“.
 */

export interface Actor {
  id: string;
  role: 'admin' | 'moderator';
}

const SetMetaFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  category: z.string().trim().min(1).max(80),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  language: z.enum(['de', 'en']),
  visibility: z.enum(['private', 'instance']),
};
export const SetMetaSchema = z.strictObject({
  ...SetMetaFields,
  description: SetMetaFields.description.default(''),
  difficulty: SetMetaFields.difficulty.default('medium'),
  tags: SetMetaFields.tags.default([]),
  language: SetMetaFields.language.default('de'),
  visibility: SetMetaFields.visibility.default('private'),
});
export type SetMeta = z.infer<typeof SetMetaSchema>;
/** Ohne Standardwerte: Zod 4 setzt Defaults auch in `.partial()`, ein Teil-Update würde sonst Felder zurücksetzen. */
export const SetMetaPatchSchema = z.strictObject(SetMetaFields).partial();

export const ListFilterSchema = z.object({
  q: z.string().max(100).optional(),
  category: z.string().max(80).optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  tag: z.string().max(40).optional(),
});
export type ListFilter = z.infer<typeof ListFilterSchema>;

type SetRow = typeof questionSets.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function notFound(): AppError {
  return new AppError('NOT_FOUND', 404, 'Fragenset nicht gefunden');
}

export function canRead(actor: Actor, s: SetRow): boolean {
  return (
    actor.role === 'admin' ||
    s.ownerId === actor.id ||
    (s.visibility === 'instance' && s.status === 'published')
  );
}

export function canEdit(actor: Actor, s: SetRow): boolean {
  return actor.role === 'admin' || s.ownerId === actor.id;
}

function readableWhere(actor: Actor): SQL | undefined {
  if (actor.role === 'admin') return undefined;
  return or(
    eq(questionSets.ownerId, actor.id),
    and(eq(questionSets.visibility, 'instance'), eq(questionSets.status, 'published')),
  );
}

async function loadRow(db: Executor, actor: Actor, id: string): Promise<SetRow> {
  if (!UUID.test(id)) throw notFound();
  const [row] = await db.select().from(questionSets).where(eq(questionSets.id, id)).limit(1);
  if (!row || !canRead(actor, row)) throw notFound();
  return row;
}

async function loadEditable(db: Executor, actor: Actor, id: string): Promise<SetRow> {
  const row = await loadRow(db, actor, id);
  if (!canEdit(actor, row))
    throw new AppError('FORBIDDEN', 403, 'Nur Eigentümer und Administratoren dürfen dieses Set bearbeiten');
  return row;
}

/** Fragen eines Sets in Positionsreihenfolge, mit DB-UUIDs als IDs. */
export async function loadQuestions(db: Executor, setId: string): Promise<Question[]> {
  const qs = await db
    .select()
    .from(questions)
    .where(eq(questions.setId, setId))
    .orderBy(asc(questions.position));
  if (qs.length === 0) return [];
  const as = await db
    .select()
    .from(answers)
    .where(
      inArray(
        answers.questionId,
        qs.map((q) => q.id),
      ),
    )
    .orderBy(asc(answers.position));
  const al =
    as.length === 0
      ? []
      : await db
          .select()
          .from(answerAliases)
          .where(
            inArray(
              answerAliases.answerId,
              as.map((a) => a.id),
            ),
          )
          .orderBy(asc(answerAliases.alias));
  const aliasesBy = new Map<string, string[]>();
  for (const a of al) aliasesBy.set(a.answerId, [...(aliasesBy.get(a.answerId) ?? []), a.alias]);
  const answersBy = new Map<string, Question['answers']>();
  for (const a of as) {
    answersBy.set(a.questionId, [
      ...(answersBy.get(a.questionId) ?? []),
      { id: a.id, text: a.text, aliases: aliasesBy.get(a.id) ?? [], points: a.points, rank: a.rank },
    ]);
  }
  return qs.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    category: q.category,
    description: q.description,
    hints: q.hints,
    source: q.source,
    asOf: q.asOf,
    ...(q.inheritThinking ? {} : { thinkingSeconds: q.thinkingSeconds }),
    ...(q.inheritAnswer ? {} : { answerSeconds: q.answerSeconds }),
    ordered: q.ordered,
    mediaRef: q.mediaRef,
    answers: answersBy.get(q.id) ?? [],
  }));
}

/** Ersetzt alle Fragen eines Sets in einer Transaktion; Positionen werden neu vergeben. */
export async function writeQuestions(tx: Executor, setId: string, list: Question[]): Promise<void> {
  await tx.delete(questions).where(eq(questions.setId, setId));
  for (const [position, q] of list.entries()) {
    const [row] = await tx
      .insert(questions)
      .values({
        setId,
        position,
        prompt: q.prompt,
        category: q.category,
        description: q.description,
        hints: q.hints,
        source: q.source,
        asOf: q.asOf,
        thinkingSeconds: q.thinkingSeconds ?? null,
        // Bidrix kennt keine Antwortzeit je Frage; die Spalten räumt Task 12 (Fragensets) auf.
        answerSeconds: null,
        inheritThinking: q.thinkingSeconds === undefined,
        inheritAnswer: true,
        ordered: q.ordered,
        mediaRef: q.mediaRef,
      })
      .returning({ id: questions.id });
    if (!row) continue;
    const inserted = await tx
      .insert(answers)
      .values(
        q.answers.map((a, i) => ({
          questionId: row.id,
          position: i,
          text: a.text,
          points: a.points,
          rank: a.rank,
        })),
      )
      .returning({ id: answers.id, position: answers.position });
    const aliasRows = inserted.flatMap((a) => {
      const src = q.answers[a.position];
      const unique = [...new Map((src?.aliases ?? []).map((x) => [x.toLowerCase(), x])).values()];
      return unique.map((alias) => ({ answerId: a.id, alias }));
    });
    if (aliasRows.length > 0) await tx.insert(answerAliases).values(aliasRows);
  }
  await tx.update(questionSets).set({ updatedAt: new Date() }).where(eq(questionSets.id, setId));
}

export async function listSets(db: Db, actor: Actor, filter: ListFilter) {
  const conds: (SQL | undefined)[] = [readableWhere(actor)];
  if (filter.q) {
    const like = `%${filter.q.replace(/[\\%_]/gu, (c) => `\\${c}`)}%`;
    conds.push(or(ilike(questionSets.title, like), ilike(questionSets.description, like)));
  }
  if (filter.category) conds.push(eq(questionSets.category, filter.category));
  if (filter.status) conds.push(eq(questionSets.status, filter.status));
  if (filter.tag) conds.push(sql`${filter.tag} = any(${questionSets.tags})`);
  const rows = await db
    .select({
      set: questionSets,
      owner: users.username,
      questionCount: sql<number>`(select count(*)::int from ${questions} q where q.set_id = ${questionSets.id})`,
      latestVersion: sql<
        number | null
      >`(select max(v.version_no) from ${questionSetVersions} v where v.set_id = ${questionSets.id})`,
      // Metadaten der neuesten veröffentlichten Version (ohne Fragen) für Leser, die nicht bearbeiten dürfen.
      published: sql<
        (PublishedMeta & { questionCount: number }) | null
      >`(select (v.snapshot - 'questions') || jsonb_build_object('questionCount', jsonb_array_length(v.snapshot -> 'questions')) from ${questionSetVersions} v where v.set_id = ${questionSets.id} order by v.version_no desc limit 1)`,
    })
    .from(questionSets)
    .leftJoin(users, eq(users.id, questionSets.ownerId))
    .where(and(...conds))
    .orderBy(desc(questionSets.updatedAt))
    .limit(500);
  return rows.map((r) => {
    const own = canEdit(actor, r.set);
    const p = own ? null : r.published;
    const meta: PublishedMeta | null = p
      ? {
          title: p.title,
          description: p.description,
          category: p.category,
          difficulty: p.difficulty,
          tags: p.tags,
          language: p.language,
        }
      : null;
    return {
      ...summary(meta ? { ...r.set, ...meta } : r.set, r.latestVersion),
      owner: r.owner,
      questionCount: p ? p.questionCount : r.questionCount,
      canEdit: own,
    };
  });
}

function summary(s: SetRow, latestVersion: number | null) {
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    category: s.category,
    difficulty: s.difficulty,
    tags: s.tags,
    language: s.language,
    visibility: s.visibility,
    status: s.status,
    ownerId: s.ownerId,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    latestVersion,
  };
}

async function latestVersion(db: Executor, setId: string) {
  const [v] = await db
    .select({
      id: questionSetVersions.id,
      no: questionSetVersions.versionNo,
      at: questionSetVersions.createdAt,
    })
    .from(questionSetVersions)
    .where(eq(questionSetVersions.setId, setId))
    .orderBy(desc(questionSetVersions.versionNo))
    .limit(1);
  return v ?? null;
}

async function versionSnapshot(db: Executor, versionId: string): Promise<QuestionSetFile | null> {
  const [v] = await db
    .select({ snapshot: questionSetVersions.snapshot })
    .from(questionSetVersions)
    .where(eq(questionSetVersions.id, versionId));
  return v ? QuestionSetFileSchema.parse(v.snapshot) : null;
}

/**
 * Inhalt eines Sets ohne Fragen- und Antwort-IDs. Speichern vergibt neue IDs, auch wenn sich nichts geändert hat;
 * ob es etwas zu veröffentlichen gibt, entscheidet deshalb nur der Inhalt.
 */
export function contentKey(file: QuestionSetFile): string {
  return JSON.stringify({
    ...file,
    questions: file.questions.map(({ id: _q, answers, ...q }) => ({
      ...q,
      answers: answers.map(({ id: _a, ...a }) => a),
    })),
  });
}

export async function latestVersionId(db: Executor, setId: string): Promise<string | null> {
  return (await latestVersion(db, setId))?.id ?? null;
}

/**
 * Neueste veröffentlichte Version, die alle gewählten Fragen enthält (`null` = keine Auswahl → neueste).
 * Bearbeiten vergibt neue Fragen-IDs; eine Auswahl bleibt so an der Version, gegen die sie getroffen wurde.
 */
export async function latestVersionWith(
  db: Executor,
  setId: string,
  questionIds: readonly string[] | null,
): Promise<{ id: string; no: number } | null> {
  if (questionIds === null) return latestVersion(db, setId);
  const wanted = JSON.stringify(questionIds.map((id) => ({ id })));
  const [v] = await db
    .select({ id: questionSetVersions.id, no: questionSetVersions.versionNo })
    .from(questionSetVersions)
    .where(
      and(
        eq(questionSetVersions.setId, setId),
        sql`${questionSetVersions.snapshot} -> 'questions' @> ${wanted}::jsonb`,
      ),
    )
    .orderBy(desc(questionSetVersions.versionNo))
    .limit(1);
  return v ?? null;
}

/** Fragenliste der neuesten veröffentlichten Version für die Auswahl beim Raum-Anlegen (ohne Lösungen). */
export async function publishedQuestions(db: Executor, actor: Actor, id: string) {
  await loadRow(db, actor, id);
  const [v] = await db
    .select({ no: questionSetVersions.versionNo, snapshot: questionSetVersions.snapshot })
    .from(questionSetVersions)
    .where(eq(questionSetVersions.setId, id))
    .orderBy(desc(questionSetVersions.versionNo))
    .limit(1);
  if (!v) throw new AppError('SET_NOT_PUBLISHED', 409, 'Das Fragenset muss zuerst veröffentlicht werden');
  const file = QuestionSetFileSchema.parse(v.snapshot);
  return {
    versionNo: v.no,
    questions: file.questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      category: q.category,
      answerCount: q.answers.length,
    })),
  };
}

type PublishedMeta = Pick<SetRow, 'title' | 'description' | 'category' | 'difficulty' | 'tags' | 'language'>;

function metaOf(file: QuestionSetFile): PublishedMeta {
  return {
    title: file.title,
    description: file.description,
    category: file.category,
    difficulty: file.difficulty,
    tags: file.tags,
    language: file.language,
  };
}

/**
 * Was ein Akteur von einem lesbaren Set sieht: Eigentümer und Admins die Arbeitskopie, alle anderen ausschließlich
 * die zuletzt veröffentlichte Version (Metadaten und Fragen aus dem Snapshot) – nie unveröffentlichte Änderungen.
 */
async function visibleContent(db: Executor, actor: Actor, row: SetRow) {
  const version = await latestVersion(db, row.id);
  if (canEdit(actor, row)) return { row, questions: await loadQuestions(db, row.id), version, own: true };
  if (!version) throw notFound();
  const [v] = await db
    .select({ snapshot: questionSetVersions.snapshot })
    .from(questionSetVersions)
    .where(eq(questionSetVersions.id, version.id));
  if (!v) throw notFound();
  const file = QuestionSetFileSchema.parse(v.snapshot);
  return { row: { ...row, ...metaOf(file) }, questions: file.questions, version, own: false };
}

/** Weicht die Arbeitskopie inhaltlich von der zuletzt veröffentlichten Version ab? */
async function differsFromPublished(
  db: Executor,
  row: SetRow,
  questions: Question[],
  version: { id: string; at: Date } | null,
): Promise<boolean> {
  if (!version) return true;
  // Seit der Veröffentlichung nicht gespeichert → sicher unverändert, ohne den Snapshot zu laden.
  if (row.updatedAt.getTime() <= version.at.getTime()) return false;
  const published = await versionSnapshot(db, version.id);
  return published === null || contentKey(published) !== contentKey(toFile(row, questions));
}

export async function getSet(db: Db, actor: Actor, id: string) {
  const { row, questions, version: v, own } = await visibleContent(db, actor, await loadRow(db, actor, id));
  return {
    set: {
      ...summary(row, v?.no ?? null),
      canEdit: own,
      hasUnpublishedChanges: own && (await differsFromPublished(db, row, questions, v)),
    },
    questions,
  };
}

export async function createSet(
  db: Executor,
  ownerId: string | null,
  meta: SetMeta,
  list: Question[] = [],
): Promise<string> {
  const [row] = await db
    .insert(questionSets)
    .values({ ...meta, ownerId, status: 'draft' })
    .returning({ id: questionSets.id });
  if (!row) throw new Error('insert failed');
  if (list.length > 0) await writeQuestions(db, row.id, list);
  return row.id;
}

export async function updateSetMeta(
  db: Db,
  actor: Actor,
  id: string,
  patch: Partial<SetMeta>,
): Promise<void> {
  await loadEditable(db, actor, id);
  await db
    .update(questionSets)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(questionSets.id, id));
}

export async function replaceQuestions(db: Db, actor: Actor, id: string, list: Question[]): Promise<void> {
  await db.transaction(async (tx) => {
    await loadEditable(tx, actor, id);
    await tx.execute(sql`select 1 from ${questionSets} where id = ${id} for update`);
    await writeQuestions(tx, id, list);
  });
}

export async function duplicateSet(db: Db, actor: Actor, id: string): Promise<string> {
  const { row, questions: list } = await visibleContent(db, actor, await loadRow(db, actor, id));
  return db.transaction((tx) =>
    createSet(
      tx,
      actor.id,
      {
        title: `${row.title} (Kopie)`.slice(0, 120),
        description: row.description,
        category: row.category,
        difficulty: row.difficulty as SetMeta['difficulty'],
        tags: row.tags,
        language: row.language as SetMeta['language'],
        visibility: 'private',
      },
      list,
    ),
  );
}

export async function archiveSet(db: Db, actor: Actor, id: string): Promise<void> {
  await loadEditable(db, actor, id);
  await db.update(questionSets).set({ status: 'archived' }).where(eq(questionSets.id, id));
}

export async function deleteSet(db: Db, actor: Actor, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await loadEditable(tx, actor, id);
    const [used] = await tx
      .select({ n: count() })
      .from(rooms)
      .where(and(eq(rooms.questionSetId, id), ne(rooms.status, 'closed')));
    if ((used?.n ?? 0) > 0)
      throw new AppError('SET_IN_USE', 409, 'Das Set wird noch in einem offenen Raum verwendet');
    // Mitgelieferte Sets merken, damit der Seed-Import beim nächsten Start sie nicht wieder anlegt.
    if (row.seedKey) {
      await tx.insert(seedTombstones).values({ seedKey: row.seedKey }).onConflictDoNothing();
    }
    await tx.delete(questionSets).where(eq(questionSets.id, id));
  });
}

function toFile(row: SetRow, list: Question[]): QuestionSetFile {
  return {
    format: 'bidrix.question-set',
    version: 1,
    title: row.title,
    description: row.description,
    category: row.category,
    difficulty: row.difficulty as QuestionSetFile['difficulty'],
    tags: row.tags,
    language: row.language as QuestionSetFile['language'],
    questions: list,
  };
}

/**
 * Veröffentlicht den aktuellen Stand als neue, unveränderliche Version. Unterscheidet er sich inhaltlich nicht von
 * der letzten Version, entsteht keine neue (`created: false`).
 */
export async function publishSet(
  db: Db,
  actor: Actor | null,
  id: string,
): Promise<{ version: number; created: boolean }> {
  return db.transaction(async (tx) => {
    const row = actor
      ? await loadEditable(tx, actor, id)
      : (await tx.select().from(questionSets).where(eq(questionSets.id, id)))[0];
    if (!row) throw notFound();
    await tx.execute(sql`select 1 from ${questionSets} where id = ${id} for update`);
    const list = await loadQuestions(tx, id);
    if (list.length === 0) throw new AppError('VALIDATION', 400, 'Ein Set braucht mindestens eine Frage');
    const snapshot = QuestionSetFileSchema.parse(toFile(row, list));
    const prev = await latestVersion(tx, id);
    if (prev) {
      const published = await versionSnapshot(tx, prev.id);
      if (published && contentKey(published) === contentKey(snapshot)) {
        // Archivierte Sets werden wieder veröffentlicht, ohne eine inhaltsgleiche Version anzulegen.
        if (row.status !== 'published') {
          await tx.update(questionSets).set({ status: 'published' }).where(eq(questionSets.id, id));
        }
        return { version: prev.no, created: false };
      }
    }
    const no = (prev?.no ?? 0) + 1;
    const now = new Date();
    await tx.insert(questionSetVersions).values({ setId: id, versionNo: no, snapshot, createdAt: now });
    await tx.update(questionSets).set({ status: 'published', updatedAt: now }).where(eq(questionSets.id, id));
    return { version: no, created: true };
  });
}

export async function exportSet(db: Db, actor: Actor, id: string): Promise<QuestionSetFile> {
  const { row, questions } = await visibleContent(db, actor, await loadRow(db, actor, id));
  return toFile(row, questions);
}

export async function importFile(
  db: Db,
  ownerId: string | null,
  file: QuestionSetFile,
  visibility: SetMeta['visibility'] = 'private',
): Promise<string> {
  return db.transaction((tx) =>
    createSet(
      tx,
      ownerId,
      {
        title: file.title,
        description: file.description,
        category: file.category,
        difficulty: file.difficulty,
        tags: file.tags,
        language: file.language,
        visibility,
      },
      file.questions,
    ),
  );
}

export interface SnapshotOptions {
  questionIds?: string[];
  shuffle: boolean;
  random: () => number;
}

/** Unveränderliche Fragenliste für ein Spiel aus einer veröffentlichten Version. */
export async function buildGameSnapshot(
  db: Executor,
  setVersionId: string,
  opts: SnapshotOptions,
): Promise<Question[]> {
  if (!UUID.test(setVersionId)) throw notFound();
  const [v] = await db
    .select({ snapshot: questionSetVersions.snapshot })
    .from(questionSetVersions)
    .where(eq(questionSetVersions.id, setVersionId));
  if (!v) throw notFound();
  const file = QuestionSetFileSchema.parse(v.snapshot);
  let list = file.questions;
  if (opts.questionIds) {
    const byId = new Map(list.map((q) => [q.id, q]));
    list = opts.questionIds.flatMap((qid) => {
      const q = byId.get(qid);
      return q ? [q] : [];
    });
    if (list.length === 0)
      throw new AppError('VALIDATION', 400, 'Keine der gewählten Fragen ist im Set enthalten');
  }
  list = structuredClone(list);
  if (opts.shuffle) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(opts.random() * (i + 1));
      [list[i], list[j]] = [list[j] as Question, list[i] as Question];
    }
  }
  return list;
}

/** Arbeitskopie eines Sets als Austauschdatei (ohne Rechteprüfung; für den Seed-Import). */
export async function workingCopy(db: Executor, id: string): Promise<QuestionSetFile | null> {
  const [row] = await db.select().from(questionSets).where(eq(questionSets.id, id));
  return row ? toFile(row, await loadQuestions(db, id)) : null;
}

/** Ersetzt Metadaten und Fragen eines Sets durch den Inhalt einer Austauschdatei (`actor` null: System). */
export async function replaceSetContent(
  db: Db,
  actor: Actor | null,
  id: string,
  file: QuestionSetFile,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (actor) await loadEditable(tx, actor, id);
    await tx.execute(sql`select 1 from ${questionSets} where id = ${id} for update`);
    await tx
      .update(questionSets)
      .set({
        title: file.title,
        description: file.description,
        category: file.category,
        difficulty: file.difficulty,
        tags: file.tags,
        language: file.language,
      })
      .where(eq(questionSets.id, id));
    await writeQuestions(tx, id, file.questions);
  });
}

export const MAX_QUESTIONS_PER_SET = 500;

/** Hängt Fragen an; liefert die neue Gesamtzahl. */
export async function appendQuestions(db: Db, actor: Actor, id: string, list: Question[]): Promise<number> {
  return db.transaction(async (tx) => {
    await loadEditable(tx, actor, id);
    await tx.execute(sql`select 1 from ${questionSets} where id = ${id} for update`);
    const existing = await loadQuestions(tx, id);
    const all = [...existing, ...list];
    if (all.length > MAX_QUESTIONS_PER_SET) {
      throw new AppError(
        'VALIDATION',
        400,
        `Ein Set darf höchstens ${String(MAX_QUESTIONS_PER_SET)} Fragen enthalten`,
      );
    }
    await writeQuestions(tx, id, all);
    return all.length;
  });
}

export async function getSetAsFile(db: Db, actor: Actor, id: string) {
  const { row, questions, version: v } = await visibleContent(db, actor, await loadRow(db, actor, id));
  return {
    id: row.id,
    status: row.status,
    visibility: row.visibility,
    latestVersion: v?.no ?? null,
    set: toFile(row, questions),
  };
}
