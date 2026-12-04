import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Browser, createUser, loggedIn, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';

let t: TestDatabase;
let app: FastifyInstance;
let modId: string;
let otherId: string;
let adminId: string;

const PAYLOAD = {
  teamMode: 'teams',
  sides: [{ name: 'Rot', color: 'coral', score: 3, members: ['Anna'] }],
  rounds: [
    { prompt: 'Frage', bid: 3, bidderName: 'Rot', result: 'success', awards: [{ name: 'Rot', points: 3 }] },
  ],
};

async function addHistory(hostUserId: string | null, roomName: string, playedAt: string): Promise<string> {
  const r = await t.db.pool.query<{ id: string }>(
    `INSERT INTO bidrix.game_history (room_name, question_set_title, host_user_id, played_at, mode, rounds, results, payload)
     VALUES ($1, 'Set', $2, $3, 'teams', 2, '{"rows":[],"winners":[],"tie":false}', $4) RETURNING id`,
    [roomName, hostUserId, playedAt, JSON.stringify(PAYLOAD)],
  );
  return r.rows[0]?.id ?? '';
}

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  adminId = await createUser(t, 'root', 'admin');
  modId = await createUser(t, 'mod', 'moderator');
  otherId = await createUser(t, 'other', 'moderator');
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

type Item = { id: string; roomName: string; host: string | null };

describe('GET /api/history', () => {
  test('moderators see only their own history', async () => {
    const own1 = await addHistory(modId, 'Eigen 1', '2026-12-01T10:00:00Z');
    const own2 = await addHistory(modId, 'Eigen 2', '2026-12-02T10:00:00Z');
    await addHistory(otherId, 'Fremd', '2026-12-02T11:00:00Z');
    await addHistory(adminId, 'Admin', '2026-12-02T12:00:00Z');
    await addHistory(null, 'Verwaist', '2026-12-02T13:00:00Z');

    const mod = await loggedIn(app, 'mod');
    const r = await mod.get('/api/history');
    expect(r.statusCode).toBe(200);
    const items = r.json<{ items: Item[] }>().items;
    expect(items.map((i) => i.id)).toEqual([own2, own1]);
    expect(items[0]).toMatchObject({
      roomName: 'Eigen 2',
      questionSetTitle: 'Set',
      mode: 'teams',
      rounds: 2,
      host: 'mod',
      results: { rows: [], winners: [], tie: false },
      payload: PAYLOAD,
    });

    const admin = await loggedIn(app, 'root');
    const a = (await admin.get('/api/history')).json<{ items: Item[] }>().items;
    expect(a.map((i) => i.roomName)).toEqual(['Admin']);
  });

  test('pages with limit and offset like the admin route', async () => {
    const mod = await loggedIn(app, 'mod');
    const first = (await mod.get('/api/history?limit=1')).json<{ items: Item[] }>().items;
    const second = (await mod.get('/api/history?limit=1&offset=1')).json<{ items: Item[] }>().items;
    expect(first.map((i) => i.roomName)).toEqual(['Eigen 2']);
    expect(second.map((i) => i.roomName)).toEqual(['Eigen 1']);
    expect((await mod.get('/api/history?limit=0')).statusCode).toBe(400);
    const admin = await loggedIn(app, 'root');
    expect((await admin.get('/api/admin/history?limit=0')).statusCode).toBe(400);
  });

  test('requires a session', async () => {
    const r = await new Browser(app).get('/api/history');
    expect(r.statusCode).toBe(401);
  });
});
