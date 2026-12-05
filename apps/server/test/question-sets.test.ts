import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QuestionSetFileSchema, type QuestionSetFile } from '@bidrix/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildGameSnapshot, latestVersionId } from '../src/question-sets/service.ts';
import { seedContent } from '../src/question-sets/seed.ts';
import { type Browser, createUser, errorCode, loggedIn, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { sampleFile } from './helpers/fixtures.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

let t: TestDatabase;
let app: FastifyInstance;
let mia: Browser;
let tom: Browser;
let admin: Browser;

type SetDetail = {
  set: { id: string; status: string; title: string; latestVersion: number | null };
  questions: QuestionSetFile['questions'];
};

async function importSet(br: Browser, file: QuestionSetFile = sampleFile()): Promise<string> {
  const r = await br.post('/api/question-sets/import/json', file);
  if (r.statusCode !== 201) throw new Error(r.body);
  return r.json<{ id: string }>().id;
}

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await createUser(t, 'mia', 'moderator');
  await createUser(t, 'tom', 'moderator');
  await createUser(t, 'boss', 'admin');
  mia = await loggedIn(app, 'mia');
  tom = await loggedIn(app, 'tom');
  admin = await loggedIn(app, 'boss');
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

describe('crud and permissions', () => {
  test('create, edit meta, replace questions and duplicate', async () => {
    const created = await mia.post('/api/question-sets', {
      title: 'Leer',
      description: '',
      category: 'Test',
      difficulty: 'medium',
      tags: [],
      language: 'de',
      visibility: 'private',
    });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    expect((await mia.patch(`/api/question-sets/${id}`, { title: 'Umbenannt' })).statusCode).toBe(200);
    const put = await mia.put(`/api/question-sets/${id}/questions`, { questions: sampleFile().questions });
    expect(put.statusCode).toBe(200);
    const detail = (await mia.get(`/api/question-sets/${id}`)).json<SetDetail>();
    expect(detail.set.title).toBe('Umbenannt');
    expect(detail.questions.map((q) => q.prompt)).toEqual(['Nenne die Grundfarben', 'Größte Planeten']);
    expect(detail.questions[0]?.answers[0]).toMatchObject({ text: 'Rot', aliases: ['rot'] });
    expect(detail.questions[0]?.thinkingSeconds).toBeNull();
    expect(detail.questions[1]?.thinkingSeconds).toBeUndefined();
    const dup = await mia.post(`/api/question-sets/${id}/duplicate`);
    expect(dup.statusCode).toBe(201);
    const copy = (await mia.get(`/api/question-sets/${dup.json<{ id: string }>().id}`)).json<SetDetail>();
    expect(copy.set.title).toBe('Umbenannt (Kopie)');
    expect(copy.questions).toHaveLength(2);
  });

  test('a private set of another moderator is invisible (404, not 403)', async () => {
    const id = await importSet(mia);
    expect((await tom.get(`/api/question-sets/${id}`)).statusCode).toBe(404);
    expect((await tom.patch(`/api/question-sets/${id}`, { title: 'x' })).statusCode).toBe(404);
    expect((await tom.delete(`/api/question-sets/${id}`)).statusCode).toBe(404);
    const list = (await tom.get('/api/question-sets')).json<{ sets: { id: string }[] }>().sets;
    expect(list.map((s) => s.id)).not.toContain(id);
    expect((await admin.get(`/api/question-sets/${id}`)).statusCode).toBe(200);
  });

  test('instance-wide published sets are readable and duplicable but not editable by others', async () => {
    const id = await importSet(mia);
    await mia.patch(`/api/question-sets/${id}`, { visibility: 'instance' });
    expect((await tom.get(`/api/question-sets/${id}`)).statusCode).toBe(404);
    await mia.post(`/api/question-sets/${id}/publish`);
    expect((await tom.get(`/api/question-sets/${id}`)).statusCode).toBe(200);
    expect((await tom.patch(`/api/question-sets/${id}`, { title: 'x' })).statusCode).toBe(403);
    expect((await tom.post(`/api/question-sets/${id}/duplicate`)).statusCode).toBe(201);
  });

  test('patching one field keeps all other metadata', async () => {
    const id = await importSet(mia, sampleFile({ description: 'Bleibt', difficulty: 'hard', tags: ['x'] }));
    await mia.patch(`/api/question-sets/${id}`, { visibility: 'instance', language: 'en' });
    expect((await mia.patch(`/api/question-sets/${id}`, { title: 'Nur Titel' })).statusCode).toBe(200);
    const s = (await mia.get(`/api/question-sets/${id}`)).json<{ set: Record<string, unknown> }>().set;
    expect(s).toMatchObject({
      title: 'Nur Titel',
      description: 'Bleibt',
      difficulty: 'hard',
      tags: ['x'],
      language: 'en',
      visibility: 'instance',
    });
  });

  test("others only see the published version of a shared set, never the owner's working copy", async () => {
    const id = await importSet(mia, sampleFile({ title: 'Geteilt' }));
    await mia.patch(`/api/question-sets/${id}`, { visibility: 'instance' });
    await mia.post(`/api/question-sets/${id}/publish`);
    // Unveröffentlichte Arbeit der Eigentümerin: neuer Titel und geänderte erste Frage.
    await mia.patch(`/api/question-sets/${id}`, { title: 'Geheimer Entwurf' });
    const changed = sampleFile().questions.map((q, i) => (i === 0 ? { ...q, prompt: 'Noch geheim' } : q));
    await mia.put(`/api/question-sets/${id}/questions`, { questions: changed });

    const own = (await mia.get(`/api/question-sets/${id}`)).json<SetDetail>();
    expect(own.set.title).toBe('Geheimer Entwurf');
    expect(own.questions[0]?.prompt).toBe('Noch geheim');

    const foreign = await tom.get(`/api/question-sets/${id}`);
    expect(foreign.statusCode).toBe(200);
    expect(foreign.body).not.toContain('Noch geheim');
    expect(foreign.body).not.toContain('Geheimer Entwurf');
    const seen = foreign.json<SetDetail & { set: { hasUnpublishedChanges: boolean } }>();
    expect(seen.set.title).toBe('Geteilt');
    expect(seen.questions[0]?.prompt).toBe('Nenne die Grundfarben');
    expect(seen.set.hasUnpublishedChanges).toBe(false);

    const exported = await tom.get(`/api/question-sets/${id}/export`);
    expect(exported.body).not.toContain('Noch geheim');
    const listed = (await tom.get('/api/question-sets')).body;
    expect(listed).not.toContain('Geheimer Entwurf');
    const dup = (await tom.post(`/api/question-sets/${id}/duplicate`)).json<{ id: string }>().id;
    const copy = (await tom.get(`/api/question-sets/${dup}`)).json<SetDetail>();
    expect(copy.set.title).toBe('Geteilt (Kopie)');
    expect(copy.questions[0]?.prompt).toBe('Nenne die Grundfarben');
  });

  test('list filters by search text and status', async () => {
    await importSet(mia, sampleFile({ title: 'Einzigartiger Titel XYZ' }));
    const r = (await mia.get('/api/question-sets?q=xyz')).json<{
      sets: { title: string; questionCount: number }[];
    }>();
    expect(r.sets).toEqual([expect.objectContaining({ title: 'Einzigartiger Titel XYZ', questionCount: 2 })]);
    const drafts = (await mia.get('/api/question-sets?status=draft')).json<{ sets: { status: string }[] }>()
      .sets;
    expect(drafts.every((s) => s.status === 'draft')).toBe(true);
  });

  test('invalid list and export query parameters are a 400, not a server error', async () => {
    const id = await importSet(mia, sampleFile());
    for (const url of [
      '/api/question-sets?status=bogus',
      `/api/question-sets?q=${'x'.repeat(101)}`,
      `/api/question-sets/${id}/export?format=xml`,
    ]) {
      const r = await mia.get(url);
      expect(r.statusCode, url).toBe(400);
      expect(errorCode(r), url).toBe('VALIDATION');
    }
  });
});

describe('import and export', () => {
  test('colliding aliases are rejected with a path', async () => {
    const bad = sampleFile();
    const q = bad.questions[0];
    if (q?.answers[1]) q.answers[1].aliases = ['ROT'];
    const r = await mia.post('/api/question-sets/import/json', bad);
    expect(r.statusCode).toBe(400);
    const details = r.json<{ error: { details: { path: string }[] } }>().error.details;
    expect(details[0]?.path).toBe('questions.0.answers');
  });

  test('export then import yields the same content', async () => {
    const id = await importSet(mia);
    const exported = (await mia.get(`/api/question-sets/${id}/export`)).json<QuestionSetFile>();
    expect(QuestionSetFileSchema.safeParse(exported).success).toBe(true);
    const id2 = await importSet(mia, exported);
    const strip = (d: SetDetail) =>
      d.questions.map(({ id: _q, answers, ...rest }) => ({
        ...rest,
        answers: answers.map(({ id: _a, ...a }) => a),
      }));
    const a = (await mia.get(`/api/question-sets/${id}`)).json<SetDetail>();
    const b = (await mia.get(`/api/question-sets/${id2}`)).json<SetDetail>();
    expect(strip(b)).toEqual(strip(a));
  });

  test('imports a real listrix file, exports it as bidrix, and warns about short lists', async () => {
    const listrix = JSON.parse(
      readFileSync(new URL('./fixtures/listrix-deutschland.json', import.meta.url), 'utf8'),
    ) as { format: string; questions: Record<string, unknown>[] };
    expect(listrix.format).toBe('listrix.question-set');
    // Felder, die Bidrix nicht mehr kennt, werden beim Listrix-Import angenommen und verworfen.
    listrix.questions[0] = { ...listrix.questions[0], answerSeconds: 45, thinkingSeconds: 20 };
    const r = await mia.post('/api/question-sets/import/json', listrix);
    expect(r.statusCode).toBe(201);
    const body = r.json<{ id: string; warnings: { path: string; message: string }[] }>();
    expect(body.warnings).toContainEqual({
      path: 'questions.2',
      code: 'TOO_FEW_ANSWERS',
      message: 'Zu wenige Antworten zum Bieten',
    });
    expect(body.warnings.some((w) => w.path === 'questions.0')).toBe(false);
    const exported = (await mia.get(`/api/question-sets/${body.id}/export`)).json<QuestionSetFile>();
    expect(exported.format).toBe('bidrix.question-set');
    expect(exported.questions[0]).not.toHaveProperty('answerSeconds');
    expect(exported.questions[0]?.thinkingSeconds).toBe(30);
    expect(exported.questions).toHaveLength(listrix.questions.length);
  });

  test('the bidrix format stays strict about listrix-only fields', async () => {
    const bad = { ...sampleFile() } as Record<string, unknown>;
    bad.questions = sampleFile().questions.map((q) => ({ ...q, answerSeconds: 30 }));
    expect((await mia.post('/api/question-sets/import/json', bad)).statusCode).toBe(400);
  });

  test('csv preview reports the line of a missing answer', async () => {
    const csv = [
      'prompt;category;answer;aliases;points;rank;hint;source;as_of',
      'Farben;Kunst;Rot;rot|red;;;;Quelle;',
      'Farben;Kunst;;;;;;;',
      'Tiere;Natur;Hund;;;;;;',
    ].join('\n');
    const r = await mia.post('/api/question-sets/import/csv/preview', { text: csv });
    expect(r.statusCode).toBe(200);
    const body = r.json<{ questions: unknown[]; errors: { line: number; message: string }[] }>();
    expect(body.errors).toEqual([expect.objectContaining({ line: 3 })]);
  });

  test('csv import with quotes and commas creates a set; csv export guards formulas', async () => {
    const csv = [
      'prompt,category,answer,aliases,points,rank,hint,source,as_of',
      '"Städte, groß",Geo,Berlin,,,1,,Destatis,2024-12-31',
      '"Städte, groß",Geo,"=Hamburg",,,2,,Destatis,2024-12-31',
    ].join('\r\n');
    const r = await mia.post('/api/question-sets/import/csv', {
      meta: {
        title: 'CSV',
        description: '',
        category: 'Geo',
        difficulty: 'easy',
        tags: [],
        language: 'de',
        visibility: 'private',
      },
      text: csv,
    });
    expect(r.statusCode).toBe(201);
    const id = r.json<{ id: string }>().id;
    const detail = (await mia.get(`/api/question-sets/${id}`)).json<SetDetail>();
    expect(detail.questions[0]).toMatchObject({ prompt: 'Städte, groß', ordered: true, asOf: '2024-12-31' });
    const exp = await mia.get(`/api/question-sets/${id}/export?format=csv`);
    expect(exp.headers['content-type']).toContain('text/csv');
    expect(exp.body).toContain("'=Hamburg");
    expect(exp.body).not.toMatch(/[;,]=Hamburg/u);
  });
});

describe('versions and snapshots', () => {
  test('publishing creates version 1 which later edits do not change', async () => {
    const id = await importSet(mia);
    expect((await mia.post(`/api/question-sets/${id}/publish`)).statusCode).toBe(200);
    const v1 = await latestVersionId(t.db.db, id);
    expect(v1).toBeTruthy();
    const changed = sampleFile().questions.slice(0, 1);
    await mia.put(`/api/question-sets/${id}/questions`, { questions: changed });
    const snap = await buildGameSnapshot(t.db.db, v1 ?? '', { shuffle: false, random: Math.random });
    expect(snap).toHaveLength(2);
    const detail = (await mia.get(`/api/question-sets/${id}`)).json<
      SetDetail & { set: { hasUnpublishedChanges: boolean } }
    >();
    expect(detail.set).toMatchObject({ latestVersion: 1, hasUnpublishedChanges: true });
    await mia.post(`/api/question-sets/${id}/publish`);
    expect((await mia.get(`/api/question-sets/${id}`)).json<SetDetail>().set.latestVersion).toBe(2);
  });

  test('publishing without content changes creates no new version, even after an unchanged save', async () => {
    const id = await importSet(mia);
    const first = await mia.post(`/api/question-sets/${id}/publish`);
    expect(first.json()).toEqual({ version: 1, created: true });
    const again = await mia.post(`/api/question-sets/${id}/publish`);
    expect(again.json()).toEqual({ version: 1, created: false });

    // Speichern ohne inhaltliche Änderung vergibt neue Fragen-IDs – das ist keine neue Version.
    const same = (await mia.get(`/api/question-sets/${id}`)).json<SetDetail>().questions;
    await mia.put(`/api/question-sets/${id}/questions`, { questions: same });
    const detail = (await mia.get(`/api/question-sets/${id}`)).json<
      SetDetail & { set: { hasUnpublishedChanges: boolean } }
    >();
    expect(detail.set).toMatchObject({ latestVersion: 1, hasUnpublishedChanges: false });
    expect((await mia.post(`/api/question-sets/${id}/publish`)).json()).toEqual({
      version: 1,
      created: false,
    });

    await mia.patch(`/api/question-sets/${id}`, { title: 'Neuer Titel' });
    expect((await mia.post(`/api/question-sets/${id}/publish`)).json()).toEqual({
      version: 2,
      created: true,
    });
  });

  test('snapshot ids are uuids and selection/shuffle are honoured', async () => {
    const id = await importSet(mia);
    await mia.post(`/api/question-sets/${id}/publish`);
    const v = (await latestVersionId(t.db.db, id)) ?? '';
    const all = await buildGameSnapshot(t.db.db, v, { shuffle: false, random: Math.random });
    for (const q of all) {
      expect(q.id).toMatch(UUID);
      for (const a of q.answers) expect(a.id).toMatch(UUID);
    }
    const second = all[1]?.id ?? '';
    const picked = await buildGameSnapshot(t.db.db, v, {
      questionIds: [second],
      shuffle: false,
      random: Math.random,
    });
    expect(picked.map((q) => q.id)).toEqual([second]);
    const shuffled = await buildGameSnapshot(t.db.db, v, { shuffle: true, random: () => 0 });
    expect(shuffled.map((q) => q.id)).toEqual([all[1]?.id, all[0]?.id]);
  });

  test('publishing an empty set is rejected', async () => {
    const r = await mia.post('/api/question-sets', {
      title: 'Leer2',
      description: '',
      category: 'T',
      difficulty: 'easy',
      tags: [],
      language: 'de',
      visibility: 'private',
    });
    expect(errorCode(await mia.post(`/api/question-sets/${r.json<{ id: string }>().id}/publish`))).toBe(
      'VALIDATION',
    );
  });

  test('deleting a set used by an open room conflicts; archived sets stay readable', async () => {
    const id = await importSet(mia);
    const u = await t.db.pool.query<{ id: string }>("SELECT id FROM bidrix.users WHERE username = 'mia'");
    await t.db.pool.query(
      `INSERT INTO bidrix.rooms (code, name, host_user_id, question_set_id, config, status, spectator_token, display_token)
       VALUES ('SET234', 'R', $1, $2, '{}', 'open', md5(random()::text), md5(random()::text))`,
      [u.rows[0]?.id, id],
    );
    expect((await mia.delete(`/api/question-sets/${id}`)).statusCode).toBe(409);
    expect((await mia.post(`/api/question-sets/${id}/archive`)).statusCode).toBe(200);
    expect((await mia.get(`/api/question-sets/${id}`)).json<SetDetail>().set.status).toBe('archived');
    const free = await importSet(mia);
    expect((await mia.delete(`/api/question-sets/${free}`)).statusCode).toBe(204);
    expect((await mia.get(`/api/question-sets/${free}`)).statusCode).toBe(404);
  });
});

describe('seed', () => {
  // Die mitgelieferten Sets aus content/question-sets, wie main.ts sie beim ersten Start importiert.
  const BUNDLED = fileURLToPath(new URL('../../../content/question-sets', import.meta.url));
  const bundledFiles = readdirSync(BUNDLED).filter((f) => f.endsWith('.json'));

  test('imports the bundled sets once as published instance sets', async () => {
    const first = await seedContent(t.db.db, BUNDLED);
    expect(first.imported).toBe(bundledFiles.length);
    expect(first.imported).toBeGreaterThanOrEqual(15);
    const second = await seedContent(t.db.db, BUNDLED);
    expect(second).toMatchObject({ imported: 0, updated: 0 });
    const list = (await tom.get('/api/question-sets?status=published')).json<{
      sets: { title: string; owner: string | null }[];
    }>().sets;
    expect(list.map((s) => s.title)).toContain('Deutschland');
    const de = list.find((s) => s.title === 'Deutschland');
    expect(de?.owner).toBeNull();
    const counted = await t.db.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM bidrix.question_sets WHERE seed_key IS NOT NULL',
    );
    expect(counted.rows[0]?.n).toBe(bundledFiles.length);
  });

  test('a deleted shipped set stays deleted after a restart', async () => {
    const dir = BUNDLED;
    await seedContent(t.db.db, dir);
    const keyed = async () =>
      (
        await t.db.pool.query<{ id: string; seed_key: string }>(
          'SELECT id, seed_key FROM bidrix.question_sets WHERE seed_key IS NOT NULL ORDER BY seed_key',
        )
      ).rows;
    const before = await keyed();
    const victim = before[0];
    if (!victim) throw new Error('no seeded set');
    expect((await admin.delete(`/api/question-sets/${victim.id}`)).statusCode).toBe(204);

    // Neustart: neue App-Instanz auf derselben Datenbank, Seed-Import wie in main.ts beim Start.
    const restarted = await testApp(t);
    try {
      const again = await seedContent(t.db.db, dir);
      expect(again.imported).toBe(0);
      const after = await keyed();
      expect(after.map((r) => r.seed_key)).not.toContain(victim.seed_key);
      expect(after).toHaveLength(before.length - 1);
    } finally {
      await restarted.close();
    }
  });

  /** Eigenes Seed-Verzeichnis mit genau einer Datei (Schlüssel = Dateiname). */
  async function seedDir(key: string, file: QuestionSetFile): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'bidrix-seed-'));
    await writeFile(join(dir, `${key}.json`), JSON.stringify(file));
    return dir;
  }
  async function seededSet(key: string) {
    const r = await t.db.pool.query<{ id: string }>(
      'SELECT id FROM bidrix.question_sets WHERE seed_key = $1',
      [key],
    );
    const id = r.rows[0]?.id;
    if (!id) throw new Error(`kein Set für ${key}`);
    return (await admin.get(`/api/question-sets/${id}`)).json<SetDetail>();
  }

  test('an untouched shipped set is updated when its file changes, and only then', async () => {
    const key = 'seed-update';
    await seedContent(t.db.db, await seedDir(key, sampleFile({ title: 'Alt' })));
    expect((await seedContent(t.db.db, await seedDir(key, sampleFile({ title: 'Alt' })))).updated).toBe(0);

    const changed = sampleFile({ title: 'Neu' });
    const second = await seedContent(t.db.db, await seedDir(key, changed));
    expect(second).toMatchObject({ imported: 0, updated: 1 });
    const now = await seededSet(key);
    expect(now.set).toMatchObject({ title: 'Neu', latestVersion: 2, status: 'published' });
    expect(now.questions.map((q) => q.prompt)).toEqual(changed.questions.map((q) => q.prompt));
  });

  test('a shipped set someone edited is never overwritten by a newer file', async () => {
    const key = 'seed-edited';
    await seedContent(t.db.db, await seedDir(key, sampleFile({ title: 'Original' })));
    const { set } = await seededSet(key);
    expect((await admin.patch(`/api/question-sets/${set.id}`, { title: 'Von Hand' })).statusCode).toBe(200);
    await admin.post(`/api/question-sets/${set.id}/publish`);

    const r = await seedContent(t.db.db, await seedDir(key, sampleFile({ title: 'Aus der Datei' })));
    expect(r.updated).toBe(0);
    expect((await seededSet(key)).set.title).toBe('Von Hand');
  });

  test('sets seeded before content hashes existed are updated while unedited', async () => {
    const key = 'seed-legacy';
    await seedContent(t.db.db, await seedDir(key, sampleFile({ title: 'Früher' })));
    await t.db.pool.query('UPDATE bidrix.question_sets SET seed_hash = NULL WHERE seed_key = $1', [key]);

    const r = await seedContent(t.db.db, await seedDir(key, sampleFile({ title: 'Heute' })));
    expect(r.updated).toBe(1);
    expect((await seededSet(key)).set.title).toBe('Heute');
  });
});
