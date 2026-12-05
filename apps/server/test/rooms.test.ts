import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { generateRoomCode, ROOM_CODE_ALPHABET } from '../src/rooms/codes.ts';
import { buildApp } from '../src/app.ts';
import { Browser, createUser, errorCode, loggedIn, testApp, testConfig } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { sampleFile } from './helpers/fixtures.ts';

let t: TestDatabase;
let app: FastifyInstance;
let host: Browser;
let other: Browser;
let setId: string;

interface RoomDetail {
  room: {
    id: string;
    code: string;
    name: string;
    locked: boolean;
    spectatorToken: string;
    displayToken: string;
  };
  game: { phase: string; players: { id: string; name: string }[] };
}

async function createRoom(body: Record<string, unknown> = {}): Promise<RoomDetail['room']> {
  const r = await host.post('/api/rooms', { name: 'Spieleabend', questionSetId: setId, config: {}, ...body });
  if (r.statusCode !== 201) throw new Error(r.body);
  return r.json<RoomDetail>().room;
}

let ip = 0;
function guest(): Browser {
  ip++;
  return new Browser(app, `10.50.${String(Math.floor(ip / 250))}.${String(ip % 250)}`);
}

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await createUser(t, 'host', 'moderator');
  await createUser(t, 'other', 'moderator');
  host = await loggedIn(app, 'host');
  other = await loggedIn(app, 'other');
  setId = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
  await host.post(`/api/question-sets/${setId}/publish`);
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

describe('room codes', () => {
  test('use only the unambiguous alphabet', () => {
    expect(ROOM_CODE_ALPHABET).toBe('ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    for (let i = 0; i < 200; i++)
      expect(generateRoomCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u);
  });
});

describe('creating and joining', () => {
  test('host creates a room; join info is public and minimal', async () => {
    const room = await createRoom();
    const info = await guest().get(`/api/join/${room.code}`);
    expect(info.json()).toEqual({
      roomName: 'Spieleabend',
      requiresPin: false,
      full: false,
      acceptingPlayers: true,
    });
    expect(info.body).not.toContain(room.id);
    expect((await guest().get('/api/join/ZZZZZZ')).statusCode).toBe(404);
    expect(errorCode(await guest().get('/api/join/ZZZZZZ'))).toBe('ROOM_NOT_FOUND');
  });

  test('an unpublished or foreign set cannot be used', async () => {
    const draft = (await other.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>()
      .id;
    expect((await host.post('/api/rooms', { name: 'X', questionSetId: draft, config: {} })).statusCode).toBe(
      404,
    );
    const own = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
    expect(errorCode(await host.post('/api/rooms', { name: 'X', questionSetId: own, config: {} }))).toBe(
      'SET_NOT_PUBLISHED',
    );
  });

  test('joining adds a participant to the game and sets a room-scoped cookie', async () => {
    const room = await createRoom();
    const p = guest();
    const r = await p.post(`/api/join/${room.code}`, { name: '  Anna  ', avatarSeed: 'fox' });
    expect(r.statusCode).toBe(201);
    const cookie = r.cookies.find((c) => c.name === `bx_p_${room.id}`);
    expect(cookie?.httpOnly).toBe(true);
    const me = await p.get(`/api/play/${room.id}/me`);
    expect(me.json()).toMatchObject({
      participant: { name: 'Anna', avatarSeed: 'fox' },
      roomName: 'Spieleabend',
    });
    const detail = (await host.get(`/api/rooms/${room.id}`)).json<RoomDetail>();
    expect(detail.game.players.map((x) => x.name)).toEqual(['Anna']);
  });

  test('duplicate names conflict case-insensitively', async () => {
    const room = await createRoom();
    await guest().post(`/api/join/${room.code}`, { name: 'Ben', avatarSeed: 'a' });
    const dup = await guest().post(`/api/join/${room.code}`, { name: 'BEN', avatarSeed: 'b' });
    expect(dup.statusCode).toBe(409);
    expect(errorCode(dup)).toBe('NAME_TAKEN');
  });

  test('pin protection with a limit on wrong guesses', async () => {
    const room = await createRoom({ pin: '4711' });
    expect((await guest().get(`/api/join/${room.code}`)).json()).toMatchObject({ requiresPin: true });
    const p = guest();
    const wrong = await p.post(`/api/join/${room.code}`, { name: 'Cem', avatarSeed: 'c', pin: '0000' });
    expect(errorCode(wrong)).toBe('WRONG_PIN');
    expect(wrong.statusCode).toBe(403);
    expect(
      (await p.post(`/api/join/${room.code}`, { name: 'Cem', avatarSeed: 'c', pin: '4711' })).statusCode,
    ).toBe(201);
    const attacker = guest();
    for (let i = 0; i < 10; i++)
      await attacker.post(`/api/join/${room.code}`, { name: `X${String(i)}`, avatarSeed: 'x', pin: '1111' });
    const blocked = await attacker.post(`/api/join/${room.code}`, {
      name: 'Xok',
      avatarSeed: 'x',
      pin: '4711',
    });
    expect(blocked.statusCode).toBe(429);
  });

  test('a full room rejects new players', async () => {
    const room = await createRoom({ config: { maxPlayers: 2 } });
    await guest().post(`/api/join/${room.code}`, { name: 'P1', avatarSeed: 'a' });
    await guest().post(`/api/join/${room.code}`, { name: 'P2', avatarSeed: 'b' });
    expect((await guest().get(`/api/join/${room.code}`)).json()).toMatchObject({ full: true });
    const r = await guest().post(`/api/join/${room.code}`, { name: 'P3', avatarSeed: 'c' });
    expect(errorCode(r)).toBe('ROOM_FULL');
    const rows = await t.db.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM bidrix.room_participants WHERE room_id = $1',
      [room.id],
    );
    expect(rows.rows[0]?.n).toBe(2);
  });

  test('a locked room rejects new players', async () => {
    const room = await createRoom();
    expect((await host.post(`/api/rooms/${room.id}/lock`, { locked: true })).statusCode).toBe(200);
    const r = await guest().post(`/api/join/${room.code}`, { name: 'Dora', avatarSeed: 'd' });
    expect(r.statusCode).toBe(423);
    expect(errorCode(r)).toBe('ROOM_LOCKED');
  });

  test('invalid names are rejected', async () => {
    const room = await createRoom();
    expect((await guest().post(`/api/join/${room.code}`, { name: '   ', avatarSeed: 'd' })).statusCode).toBe(
      400,
    );
    expect(
      (await guest().post(`/api/join/${room.code}`, { name: 'x'.repeat(33), avatarSeed: 'd' })).statusCode,
    ).toBe(400);
  });

  test('rotating the invitation invalidates the old code', async () => {
    const room = await createRoom();
    const r = await host.post(`/api/rooms/${room.id}/invitation/rotate`);
    const code = r.json<{ code: string }>().code;
    expect(code).not.toBe(room.code);
    expect((await guest().get(`/api/join/${room.code}`)).statusCode).toBe(404);
    expect((await guest().get(`/api/join/${code}`)).statusCode).toBe(200);
  });

  test('leaving removes the participant and the cookie stops working', async () => {
    const room = await createRoom();
    const p = guest();
    await p.post(`/api/join/${room.code}`, { name: 'Eva', avatarSeed: 'e' });
    expect((await p.post(`/api/play/${room.id}/leave`)).statusCode).toBe(204);
    expect((await p.get(`/api/play/${room.id}/me`)).statusCode).toBe(401);
    expect((await host.get(`/api/rooms/${room.id}`)).json<RoomDetail>().game.players).toEqual([]);
    expect((await guest().post(`/api/join/${room.code}`, { name: 'Eva', avatarSeed: 'e' })).statusCode).toBe(
      201,
    );
  });
  test('leaving with a malformed room id is a clean no-op, never a server error', async () => {
    for (const id of ['a%3Bb', 'a%20b', 'a%0d%0aSet-Cookie:%20x=1']) {
      const r = await guest().post(`/api/play/${id}/leave`);
      expect(r.statusCode, id).toBe(204);
      expect(r.headers['set-cookie'], id).toBeUndefined();
    }
  });
});

describe('isolation and access', () => {
  test("another moderator cannot see someone else's room", async () => {
    const room = await createRoom();
    expect((await other.get(`/api/rooms/${room.id}`)).statusCode).toBe(404);
    expect((await other.post(`/api/rooms/${room.id}/lock`, { locked: true })).statusCode).toBe(404);
    const list = (await other.get('/api/rooms')).json<{ rooms: { id: string }[] }>().rooms;
    expect(list.map((r) => r.id)).not.toContain(room.id);
  });

  test('a participant cookie only works for its own room', async () => {
    const a = await createRoom();
    const b = await createRoom();
    const p = guest();
    await p.post(`/api/join/${a.code}`, { name: 'Finn', avatarSeed: 'f' });
    const token = p.cookies.get(`bx_p_${a.id}`) ?? '';
    const forged = guest();
    forged.cookies.set(`bx_p_${b.id}`, token);
    expect((await forged.get(`/api/play/${b.id}/me`)).statusCode).toBe(401);
    expect((await p.get(`/api/play/${b.id}/me`)).statusCode).toBe(401);
  });

  test('spectator and display links', async () => {
    const room = await createRoom({ spectatorsEnabled: false });
    expect((await guest().get(`/api/display/${room.displayToken}`)).json()).toEqual({
      roomId: room.id,
      roomName: 'Spieleabend',
      code: room.code,
      joinUrl: expect.stringMatching(new RegExp(`/join/${room.code}$`, 'u')) as unknown,
    });
    expect((await guest().get(`/api/spectate/${room.spectatorToken}`)).statusCode).toBe(404);
    await host.patch(`/api/rooms/${room.id}`, { spectatorsEnabled: true });
    const spectate = await guest().get(`/api/spectate/${room.spectatorToken}`);
    expect(spectate.statusCode).toBe(200);
    // Zuschauerlinks können öffentlich geteilt werden: kein Beitrittscode.
    expect(spectate.json()).toEqual({ roomId: room.id, roomName: 'Spieleabend' });
    expect((await guest().get('/api/display/not-a-token')).statusCode).toBe(404);
  });

  test('spectator and display tokens never appear in the request log', async () => {
    const room = await createRoom({ spectatorsEnabled: true });
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logged = await buildApp({
      config: testConfig(),
      db: t.db,
      database: t.db,
      logger: pino({ level: 'info' }, sink),
    });
    try {
      for (const url of [
        `/api/spectate/${room.spectatorToken}`,
        `/api/display/${room.displayToken}`,
        `/api/display/${room.displayToken}/qr.svg`,
      ])
        expect((await logged.inject({ url })).statusCode, url).toBe(200);
      // Seitenaufrufe der Links (Single-Page-App) ebenso.
      await logged.inject({ url: `/watch/${room.spectatorToken}` });
      await logged.inject({ url: `/display/${room.displayToken}?transparent=1` });
    } finally {
      await logged.close();
    }
    const log = lines.join('');
    expect(log).toContain('/api/display/');
    expect(log).not.toContain(room.spectatorToken);
    expect(log).not.toContain(room.displayToken);
  });

  test('the QR code is a self-contained svg', async () => {
    const room = await createRoom();
    const r = await host.get(`/api/rooms/${room.id}/qr.svg`);
    expect(r.headers['content-type']).toContain('image/svg+xml');
    expect(r.body).toContain('<svg');
    expect(r.body).not.toMatch(/href=|https?:\/\/(?!www\.w3\.org)/u);
  });

  test('the display link serves the join QR code without login', async () => {
    const room = await createRoom();
    const r = await guest().get(`/api/display/${room.displayToken}/qr.svg`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('image/svg+xml');
    expect(r.body).toContain('<svg');
    expect(r.body).toBe((await host.get(`/api/rooms/${room.id}/qr.svg`)).body);
    expect((await guest().get(`/api/display/${room.spectatorToken}/qr.svg`)).statusCode).toBe(404);
    expect((await guest().get('/api/display/not-a-token/qr.svg')).statusCode).toBe(404);
  });
});

describe('lobby management', () => {
  test('config and name can be changed in the lobby; players survive', async () => {
    const room = await createRoom();
    await guest().post(`/api/join/${room.code}`, { name: 'Gil', avatarSeed: 'g' });
    const r = await host.patch(`/api/rooms/${room.id}`, { name: 'Neu', config: { rounds: 1 } });
    expect(r.statusCode).toBe(200);
    const d = (await host.get(`/api/rooms/${room.id}`)).json<
      RoomDetail & { game: { config: { rounds: number } } }
    >();
    expect(d.room.name).toBe('Neu');
    expect(d.game.config.rounds).toBe(1);
    expect(d.game.players.map((p) => p.name)).toEqual(['Gil']);
  });

  test('invalid config is rejected', async () => {
    const room = await createRoom();
    expect((await host.patch(`/api/rooms/${room.id}`, { config: { rounds: 0 } })).statusCode).toBe(400);
  });

  test('closing a room makes its code unusable', async () => {
    const room = await createRoom();
    expect((await host.post(`/api/rooms/${room.id}/close`)).statusCode).toBe(204);
    expect((await guest().get(`/api/join/${room.code}`)).statusCode).toBe(404);
  });

  test('the instance room limit is enforced', async () => {
    const admin = await createUser(t, 'adm', 'admin');
    expect(admin).toBeTruthy();
    const a = await loggedIn(app, 'adm');
    const active = await t.db.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM bidrix.rooms WHERE status <> 'closed'",
    );
    await a.put('/api/admin/settings', { maxRooms: active.rows[0]?.n ?? 1 });
    const r = await host.post('/api/rooms', { name: 'Zu viel', questionSetId: setId, config: {} });
    expect(r.statusCode).toBe(409);
    expect(errorCode(r)).toBe('ROOM_LIMIT');
    await a.put('/api/admin/settings', { maxRooms: 50 });
  });
});
