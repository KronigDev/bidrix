import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Browser, createUser, errorCode, loggedIn, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';

let t: TestDatabase;
let app: FastifyInstance;
let admin: Browser;
let adminId: string;

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  adminId = await createUser(t, 'root', 'admin');
  await createUser(t, 'mod', 'moderator');
  admin = await loggedIn(app, 'root');
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

const ADMIN_ROUTES: [string, string][] = [
  ['GET', '/api/admin/users'],
  ['POST', '/api/admin/users'],
  ['PATCH', '/api/admin/users/00000000-0000-4000-8000-000000000000'],
  ['POST', '/api/admin/users/00000000-0000-4000-8000-000000000000/reset-password'],
  ['DELETE', '/api/admin/users/00000000-0000-4000-8000-000000000000/sessions'],
  ['GET', '/api/admin/rooms'],
  ['POST', '/api/admin/rooms/00000000-0000-4000-8000-000000000000/close'],
  ['GET', '/api/admin/settings'],
  ['PUT', '/api/admin/settings'],
  ['GET', '/api/admin/system'],
  ['GET', '/api/admin/history'],
  ['DELETE', '/api/admin/history/00000000-0000-4000-8000-000000000000'],
];

describe('access control', () => {
  test('moderators get 403 and anonymous users 401 on every admin route', async () => {
    const mod = await loggedIn(app, 'mod');
    for (const [method, url] of ADMIN_ROUTES) {
      const r = await mod.request(method, url, method === 'GET' || method === 'DELETE' ? undefined : {});
      expect(r.statusCode, `${method} ${url}`).toBe(403);
      const anon = await new Browser(app).request(
        method,
        url,
        method === 'GET' || method === 'DELETE' ? undefined : {},
      );
      expect(anon.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

describe('users', () => {
  test('admin creates a moderator; duplicates conflict case-insensitively', async () => {
    const r = await admin.post('/api/admin/users', {
      username: 'Lena',
      role: 'moderator',
      password: 'lena-password-1',
    });
    expect(r.statusCode).toBe(201);
    expect(r.body).not.toContain('lena-password-1');
    const dup = await admin.post('/api/admin/users', {
      username: 'lena',
      role: 'moderator',
      password: 'lena-password-1',
    });
    expect(dup.statusCode).toBe(409);
    const list = await admin.get('/api/admin/users');
    const names = list.json<{ users: { username: string }[] }>().users.map((u) => u.username);
    expect(names).toContain('Lena');
    expect(list.body).not.toMatch(/argon2|password_?hash/iu);
    await loggedIn(app, 'lena', 'lena-password-1');
  });

  test('creating without a password returns a one-time password that must be changed', async () => {
    const r = await admin.post('/api/admin/users', { username: 'temp', role: 'moderator' });
    const pw = r.json<{ oneTimePassword: string }>().oneTimePassword;
    expect(pw).toHaveLength(16);
    const br = await loggedIn(app, 'temp', pw);
    expect((await br.get('/api/auth/me')).json()).toMatchObject({ user: { mustChangePassword: true } });
  });

  test('reset password returns a new one-time password and revokes sessions', async () => {
    const id = await createUser(t, 'resetme', 'moderator');
    const br = await loggedIn(app, 'resetme');
    const r = await admin.post(`/api/admin/users/${id}/reset-password`);
    expect(r.statusCode).toBe(200);
    const pw = r.json<{ oneTimePassword: string }>().oneTimePassword;
    expect(pw).toHaveLength(16);
    expect((await br.get('/api/auth/me')).statusCode).toBe(401);
    await loggedIn(app, 'resetme', pw);
  });

  test('disabling a user ends their sessions; ending sessions works separately', async () => {
    const id = await createUser(t, 'gone', 'moderator');
    const br = await loggedIn(app, 'gone');
    expect((await admin.patch(`/api/admin/users/${id}`, { disabled: true })).statusCode).toBe(200);
    expect((await br.get('/api/auth/me')).statusCode).toBe(401);
    await admin.patch(`/api/admin/users/${id}`, { disabled: false });
    const br2 = await loggedIn(app, 'gone');
    expect((await admin.delete(`/api/admin/users/${id}/sessions`)).statusCode).toBe(204);
    expect((await br2.get('/api/auth/me')).statusCode).toBe(401);
  });

  test('the last active admin cannot be demoted or disabled', async () => {
    const demote = await admin.patch(`/api/admin/users/${adminId}`, { role: 'moderator' });
    expect(demote.statusCode).toBe(409);
    expect(errorCode(demote)).toBe('LAST_ADMIN');
    expect(errorCode(await admin.patch(`/api/admin/users/${adminId}`, { disabled: true }))).toBe(
      'LAST_ADMIN',
    );
    const second = await createUser(t, 'root2', 'admin');
    expect((await admin.patch(`/api/admin/users/${second}`, { role: 'moderator' })).statusCode).toBe(200);
  });

  test('renaming to a taken name conflicts; unknown user is 404', async () => {
    const id = await createUser(t, 'renamer', 'moderator');
    expect((await admin.patch(`/api/admin/users/${id}`, { username: 'ROOT' })).statusCode).toBe(409);
    expect((await admin.patch(`/api/admin/users/${id}`, { username: 'renamed' })).statusCode).toBe(200);
    expect(
      (await admin.patch('/api/admin/users/00000000-0000-4000-8000-000000000000', { disabled: true }))
        .statusCode,
    ).toBe(404);
    expect((await admin.patch('/api/admin/users/not-a-uuid', { disabled: true })).statusCode).toBe(404);
  });

  test('changes are audited', async () => {
    const r = await t.db.pool.query<{ action: string }>('SELECT action FROM bidrix.audit_log');
    const actions = r.rows.map((x) => x.action);
    expect(actions).toEqual(
      expect.arrayContaining(['user.create', 'user.update', 'user.reset_password', 'user.revoke_sessions']),
    );
  });
});

describe('settings and system', () => {
  test('settings round-trip and are validated', async () => {
    const before = (await admin.get('/api/admin/settings')).json<{ settings: Record<string, unknown> }>()
      .settings;
    expect(before).toMatchObject({
      notesRetentionHours: 1,
      maxRooms: 50,
      maxPlayersPerRoom: 12,
      defaultLanguage: 'de',
    });
    expect((await admin.put('/api/admin/settings', { maxRooms: -1 })).statusCode).toBe(400);
    expect((await admin.put('/api/admin/settings', { unknown: 1 })).statusCode).toBe(400);
    expect((await admin.put('/api/admin/settings', { maxRooms: 10, defaultLanguage: 'en' })).statusCode).toBe(
      200,
    );
    const after = (await admin.get('/api/admin/settings')).json<{ settings: Record<string, unknown> }>()
      .settings;
    expect(after).toMatchObject({ maxRooms: 10, defaultLanguage: 'en', maxPlayersPerRoom: 12 });
  });

  test('game defaults are stored by admins and read by moderators for new rooms', async () => {
    const mod = await loggedIn(app, 'mod');
    const initial = (await mod.get('/api/game-defaults')).json<{ config: Record<string, unknown> }>().config;
    expect(initial).toMatchObject({ rounds: 3, thinkingSeconds: 300, maxStrikes: 3, minBid: 1 });
    expect((await new Browser(app).get('/api/game-defaults')).statusCode).toBe(401);

    const base = (await admin.get('/api/admin/settings')).json<{
      settings: { gameDefaults: Record<string, unknown> };
    }>().settings.gameDefaults;
    const bad = await admin.put('/api/admin/settings', { gameDefaults: { ...base, maxStrikes: 99 } });
    expect(bad.statusCode).toBe(400);
    const ok = await admin.put('/api/admin/settings', {
      gameDefaults: { ...base, rounds: 5, maxStrikes: 2, questionIds: ['q1', 'q2', 'q3', 'q4', 'q5'] },
    });
    expect(ok.statusCode).toBe(200);
    const after = (await mod.get('/api/game-defaults')).json<{ config: Record<string, unknown> }>().config;
    // Die Fragenauswahl gehört zum Raum, nicht zu den Vorgaben.
    expect(after).toMatchObject({ rounds: 5, maxStrikes: 2, questionIds: null, shuffleQuestions: false });
  });

  test('system endpoint reports database size and counts', async () => {
    const r = (await admin.get('/api/admin/system')).json<{
      dbSizeBytes: number;
      tableCounts: Record<string, number>;
      version: string;
    }>();
    expect(r.dbSizeBytes).toBeGreaterThan(0);
    expect(r.tableCounts.users).toBeGreaterThan(0);
    expect(r.version).toMatch(/^\d+\.\d+\.\d+/u);
  });
});

describe('rooms and history', () => {
  test('lists active rooms without secrets and closes them', async () => {
    const room = await t.db.pool.query<{ id: string }>(
      `INSERT INTO bidrix.rooms (code, name, host_user_id, config, status, spectator_token, display_token, pin_hash)
       VALUES ('ADM234', 'Adminraum', $1, '{}', 'open', 'spec-secret', 'disp-secret', 'pin-hash-secret') RETURNING id`,
      [adminId],
    );
    const id = room.rows[0]?.id ?? '';
    const list = await admin.get('/api/admin/rooms');
    expect(list.json<{ rooms: { id: string; participants: number; host: string }[] }>().rooms).toEqual([
      expect.objectContaining({ id, participants: 0, host: 'root', code: 'ADM234' }),
    ]);
    expect(list.body).not.toMatch(/secret/u);
    expect((await admin.post(`/api/admin/rooms/${id}/close`)).statusCode).toBe(204);
    expect((await admin.get('/api/admin/rooms')).json<{ rooms: unknown[] }>().rooms).toEqual([]);
  });

  test('history can be listed and deleted', async () => {
    const h = await t.db.pool.query<{ id: string }>(
      `INSERT INTO bidrix.game_history (room_name, question_set_title, host_user_id, mode, rounds, results)
       VALUES ('R', 'Set', $1, 'classic', 3, '{"rows":[]}') RETURNING id`,
      [adminId],
    );
    const id = h.rows[0]?.id ?? '';
    expect(
      (await admin.get('/api/admin/history')).json<{ items: { id: string }[] }>().items.map((x) => x.id),
    ).toContain(id);
    expect((await admin.delete(`/api/admin/history/${id}`)).statusCode).toBe(204);
    expect((await admin.delete(`/api/admin/history/${id}`)).statusCode).toBe(404);
  });
});
