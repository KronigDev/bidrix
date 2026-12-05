import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Browser, createUser, errorCode, loggedIn, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { sampleFile } from './helpers/fixtures.ts';

let t: TestDatabase;
let app: FastifyInstance;
let mia: Browser;
let tom: Browser;

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await createUser(t, 'mia', 'moderator');
  await createUser(t, 'tom', 'moderator');
  mia = await loggedIn(app, 'mia');
  tom = await loggedIn(app, 'tom');
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

async function token(
  br: Browser,
  scopes = ['question-sets:read', 'question-sets:write'],
  name = 'KI',
): Promise<{ id: string; token: string }> {
  const r = await br.post('/api/auth/api-tokens', { name, scopes });
  expect(r.statusCode).toBe(201);
  return r.json();
}

function api(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  bearer: string | null,
  payload?: unknown,
  extra: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...extra },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

describe('token management', () => {
  test('the plain token is only shown once and never listed', async () => {
    const created = await token(mia);
    expect(created.token).toMatch(/^bxp_[\w-]{43}$/u);
    const list = await mia.get('/api/auth/api-tokens');
    expect(list.body).not.toContain(created.token);
    expect(list.json<{ tokens: { id: string; name: string; scopes: string[] }[] }>().tokens).toEqual([
      expect.objectContaining({
        id: created.id,
        name: 'KI',
        scopes: ['question-sets:read', 'question-sets:write'],
      }),
    ]);
    const stored = await t.db.pool.query<{ h: Buffer }>('SELECT token_hash AS h FROM bidrix.api_tokens');
    expect(stored.rows.every((r) => !r.h.toString('utf8').includes(created.token))).toBe(true);
  });

  test('invalid scopes are rejected and management needs a session', async () => {
    expect((await mia.post('/api/auth/api-tokens', { name: 'x', scopes: ['admin'] })).statusCode).toBe(400);
    const anon = await app.inject({ method: 'GET', url: '/api/auth/api-tokens' });
    expect(anon.statusCode).toBe(401);
  });
});

describe('question-set api for assistants', () => {
  test('create, read, append questions and publish with a bearer token, no csrf needed', async () => {
    const { token: tk } = await token(mia);
    const file = sampleFile({ title: 'Von der KI' });
    const created = await api('POST', '/api/v1/question-sets', tk, file);
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    const got = await api('GET', `/api/v1/question-sets/${id}`, tk);
    expect(got.json()).toMatchObject({
      id,
      status: 'draft',
      set: { title: 'Von der KI', format: 'bidrix.question-set' },
    });
    const more = sampleFile()
      .questions.slice(0, 1)
      .map((q) => ({ ...q, prompt: 'Noch eine Frage' }));
    const appended = await api('POST', `/api/v1/question-sets/${id}/questions`, tk, { questions: more });
    expect(appended.statusCode).toBe(200);
    expect(appended.json()).toMatchObject({ questionCount: 3 });
    const pub = await api('POST', `/api/v1/question-sets/${id}/publish`, tk, {});
    expect(pub.json()).toMatchObject({ version: 1 });
    const list = await api('GET', '/api/v1/question-sets', tk);
    expect(list.json<{ sets: { id: string }[] }>().sets.map((s) => s.id)).toContain(id);
    const ui = (await mia.get(`/api/question-sets/${id}`)).json<{ questions: unknown[] }>();
    expect(ui.questions).toHaveLength(3);
  });

  test('replace and delete', async () => {
    const { token: tk } = await token(mia);
    const id = (await api('POST', '/api/v1/question-sets', tk, sampleFile())).json<{ id: string }>().id;
    const put = await api(
      'PUT',
      `/api/v1/question-sets/${id}`,
      tk,
      sampleFile({ title: 'Neu', questions: sampleFile().questions.slice(1) }),
    );
    expect(put.statusCode).toBe(200);
    expect((await api('GET', `/api/v1/question-sets/${id}`, tk)).json()).toMatchObject({
      set: { title: 'Neu' },
    });
    expect((await api('DELETE', `/api/v1/question-sets/${id}`, tk)).statusCode).toBe(204);
    expect((await api('GET', `/api/v1/question-sets/${id}`, tk)).statusCode).toBe(404);
  });

  test('missing, malformed, revoked and expired tokens are 401', async () => {
    expect((await api('GET', '/api/v1/question-sets', null)).statusCode).toBe(401);
    expect((await api('GET', '/api/v1/question-sets', 'bxp_nope')).statusCode).toBe(401);
    const { id, token: tk } = await token(mia);
    expect((await mia.delete(`/api/auth/api-tokens/${id}`)).statusCode).toBe(204);
    expect((await api('GET', '/api/v1/question-sets', tk)).statusCode).toBe(401);
    const exp = await mia.post('/api/auth/api-tokens', {
      name: 'alt',
      scopes: ['question-sets:read'],
      expiresAt: '2020-01-01T00:00:00Z',
    });
    expect(exp.statusCode).toBe(400);
    const short = (
      await mia.post('/api/auth/api-tokens', {
        name: 'kurz',
        scopes: ['question-sets:read'],
        expiresAt: new Date(Date.now() + 1000).toISOString(),
      })
    ).json<{ id: string; token: string }>();
    await t.db.pool.query(
      "UPDATE bidrix.api_tokens SET expires_at = now() - interval '1 second' WHERE id = $1",
      [short.id],
    );
    expect((await api('GET', '/api/v1/question-sets', short.token)).statusCode).toBe(401);
  });

  test('a read-only token cannot write', async () => {
    const { token: tk } = await token(mia, ['question-sets:read']);
    expect((await api('GET', '/api/v1/question-sets', tk)).statusCode).toBe(200);
    expect((await api('GET', '/api/v1/question-sets?status=bogus', tk)).statusCode).toBe(400);
    const r = await api('POST', '/api/v1/question-sets', tk, sampleFile());
    expect(r.statusCode).toBe(403);
    expect(errorCode(r)).toBe('INSUFFICIENT_SCOPE');
  });

  test('a cookie session alone does not authenticate /api/v1', async () => {
    const r = await mia.get('/api/v1/question-sets');
    expect(r.statusCode).toBe(401);
  });

  test('tokens of a disabled user stop working', async () => {
    const id = await createUser(t, 'bot', 'moderator');
    const br = await loggedIn(app, 'bot');
    const { token: tk } = await token(br);
    await t.db.pool.query('UPDATE bidrix.users SET disabled = true WHERE id = $1', [id]);
    expect((await api('GET', '/api/v1/question-sets', tk)).statusCode).toBe(401);
  });

  test("another user's private set is not found", async () => {
    const { token: miaToken } = await token(mia);
    const { token: tomToken } = await token(tom);
    const id = (await api('POST', '/api/v1/question-sets', miaToken, sampleFile())).json<{ id: string }>().id;
    expect((await api('GET', `/api/v1/question-sets/${id}`, tomToken)).statusCode).toBe(404);
    expect(
      (
        await api('POST', `/api/v1/question-sets/${id}/questions`, tomToken, {
          questions: sampleFile().questions,
        })
      ).statusCode,
    ).toBe(404);
  });

  test('validate reports paths without storing anything', async () => {
    const { token: tk } = await token(mia);
    const before = await t.db.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM bidrix.question_sets',
    );
    const bad = sampleFile();
    const q = bad.questions[0];
    if (q?.answers[1]) q.answers[1].aliases = ['ROT'];
    const r = await api('POST', '/api/v1/question-sets/validate', tk, bad);
    expect(r.statusCode).toBe(200);
    const body = r.json<{ valid: boolean; errors: { path: string; message: string }[] }>();
    expect(body.valid).toBe(false);
    expect(body.errors[0]?.path).toBe('questions.0.answers');
    expect((await api('POST', '/api/v1/question-sets/validate', tk, sampleFile())).json()).toEqual({
      valid: true,
      errors: [],
      warnings: [
        { path: 'questions.0', code: 'TOO_FEW_ANSWERS', message: 'Zu wenige Antworten zum Bieten' },
        { path: 'questions.1', code: 'TOO_FEW_ANSWERS', message: 'Zu wenige Antworten zum Bieten' },
      ],
      questionCount: 2,
    });
    const after = await t.db.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM bidrix.question_sets');
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });

  test('requests are rate limited per token', async () => {
    const { token: tk } = await token(mia, ['question-sets:read'], 'eilig');
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await api('GET', '/api/v1/question-sets', tk)).statusCode;
    expect(last).toBe(429);
  });
});

describe('machine-readable descriptions', () => {
  test('json schema and openapi are public and valid', async () => {
    const schema = await api('GET', '/api/v1/schema/question-set.json', null);
    expect(schema.statusCode).toBe(200);
    expect(schema.body).toContain('bidrix.question-set');
    expect(schema.json<{ $schema: string }>().$schema).toContain('json-schema.org');
    const oa = await api('GET', '/api/v1/openapi.json', null);
    const doc = oa.json<{
      openapi: string;
      paths: Record<string, unknown>;
      components: { securitySchemes: Record<string, unknown> };
    }>();
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/question-sets',
        '/question-sets/{id}',
        '/question-sets/{id}/questions',
        '/question-sets/validate',
      ]),
    );
    expect(doc.components.securitySchemes).toHaveProperty('bearer');
  });
});

describe('pending password change (must_change_password)', () => {
  test('only me, password change and logout work until the password is changed; tokens are refused', async () => {
    const id = await createUser(t, 'otp', 'moderator');
    const br = await loggedIn(app, 'otp');
    const { token: tk } = await token(br);
    await t.db.pool.query('UPDATE bidrix.users SET must_change_password = true WHERE id = $1', [id]);

    for (const url of ['/api/rooms', '/api/question-sets', '/api/auth/sessions', '/api/auth/api-tokens']) {
      const r = await br.get(url);
      expect(r.statusCode, url).toBe(403);
      expect(errorCode(r), url).toBe('PASSWORD_CHANGE_REQUIRED');
    }
    const create = await br.post('/api/auth/api-tokens', { name: 'x', scopes: ['question-sets:read'] });
    expect(errorCode(create)).toBe('PASSWORD_CHANGE_REQUIRED');
    const viaToken = await api('GET', '/api/v1/question-sets', tk);
    expect(viaToken.statusCode).toBe(403);
    expect(errorCode(viaToken)).toBe('PASSWORD_CHANGE_REQUIRED');

    const me = await br.get('/api/auth/me');
    expect(me.statusCode).toBe(200);
    expect(me.json<{ user: { mustChangePassword: boolean } }>().user.mustChangePassword).toBe(true);
    const changed = await br.post('/api/auth/password', {
      current: 'test-password-123',
      next: 'a-brand-new-password',
    });
    expect(changed.statusCode).toBe(204);
    expect((await br.get('/api/rooms')).statusCode).toBe(200);
    expect((await api('GET', '/api/v1/question-sets', tk)).statusCode).toBe(200);

    await t.db.pool.query('UPDATE bidrix.users SET must_change_password = true WHERE id = $1', [id]);
    expect((await br.post('/api/auth/logout')).statusCode).toBe(204);
    expect((await br.get('/api/auth/me')).statusCode).toBe(401);
  });
});
