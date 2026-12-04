import type { GameState, HostView } from '@bidrix/game-engine';
import type { FastifyInstance } from 'fastify';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Browser, createUser, errorCode, loggedIn, ORIGIN, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { sampleFile } from './helpers/fixtures.ts';

let t: TestDatabase;
let app: FastifyInstance;
let url: string;
let host: Browser;
let other: Browser;
let setId: string;

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  url = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`;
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

interface TeamRow {
  id: string;
  name: string;
  color: string;
  position: number;
}

async function createRoom(body: Record<string, unknown> = {}): Promise<{ id: string; code: string }> {
  const r = await host.post('/api/rooms', { name: 'Teams', questionSetId: setId, config: {}, ...body });
  if (r.statusCode !== 201) throw new Error(r.body);
  return r.json<{ room: { id: string; code: string } }>().room;
}

async function state(roomId: string): Promise<HostView> {
  return (await host.get(`/api/rooms/${roomId}`)).json<{ game: HostView }>().game;
}

async function dbTeams(roomId: string): Promise<TeamRow[]> {
  const r = await t.db.pool.query<TeamRow>(
    'SELECT id, name, color, position FROM bidrix.room_teams WHERE room_id = $1 ORDER BY position',
    [roomId],
  );
  return r.rows;
}

async function participants(roomId: string) {
  const r = await t.db.pool.query<{
    id: string;
    display_name: string;
    kind: string;
    token_hash: Buffer | null;
    team_id: string | null;
  }>(
    'SELECT id, display_name, kind, token_hash, team_id FROM bidrix.room_participants WHERE room_id = $1 ORDER BY joined_at',
    [roomId],
  );
  return r.rows;
}

function sidesOf(s: GameState | HostView) {
  return s.sides.map((x) => ({ id: x.id, name: x.name, color: x.color, position: x.position }));
}

let ip = 0;
async function join(code: string, name: string): Promise<{ browser: Browser; id: string }> {
  ip++;
  const b = new Browser(app, `10.70.${String(Math.floor(ip / 250))}.${String(ip % 250)}`);
  const r = await b.post(`/api/join/${code}`, { name, avatarSeed: name });
  if (r.statusCode !== 201) throw new Error(r.body);
  return { browser: b, id: r.json<{ participantId: string }>().participantId };
}

async function startToThinking(roomId: string): Promise<void> {
  // Start über die Regie-Steuerung wie die Oberfläche (Socket); hier direkt über den Dienst.
  const games = app.bidrix?.games;
  if (!games) throw new Error('no services');
  const start = await games.startGame(roomId);
  if (!start.ok) throw new Error(start.error);
  for (const type of ['round.intro', 'thinking.start'] as const) {
    const s = (await games.active(roomId))?.state;
    const r = await games.execute({
      roomId,
      actor: { role: 'host' },
      actorRef: null,
      actionId: crypto.randomUUID(),
      command: { type, expectedVersion: s?.version ?? 0 },
    });
    if (!r.ok) throw new Error(r.error);
  }
}

describe('teams at room creation', () => {
  test('team mode creates "Team 1"/"Team 2" in coral/azure at positions 0/1, in the database and the game', async () => {
    const room = await createRoom();
    const teams = await dbTeams(room.id);
    expect(teams.map(({ name, color, position }) => ({ name, color, position }))).toEqual([
      { name: 'Team 1', color: 'coral', position: 0 },
      { name: 'Team 2', color: 'azure', position: 1 },
    ]);
    expect(sidesOf(await state(room.id))).toEqual(teams);
  });

  test('team names localized by the client are stored as given', async () => {
    const room = await createRoom({ teamNames: ['Team Rot', 'Team Blau'] });
    expect((await dbTeams(room.id)).map((x) => x.name)).toEqual(['Team Rot', 'Team Blau']);
    expect((await state(room.id)).sides.map((x) => x.name)).toEqual(['Team Rot', 'Team Blau']);
    const dup = await host.post('/api/rooms', {
      name: 'X',
      questionSetId: setId,
      config: {},
      teamNames: ['Gleich', 'gleich'],
    });
    expect(dup.statusCode).toBe(400);
  });

  test('solo mode creates no teams', async () => {
    const room = await createRoom({ config: { teamMode: 'solo' } });
    expect(await dbTeams(room.id)).toEqual([]);
    expect((await state(room.id)).sides).toEqual([]);
  });

  test('a restart keeps teams and assignments', async () => {
    const room = await createRoom();
    const [team1] = await dbTeams(room.id);
    const anna = await join(room.code, 'Anna');
    await host.patch(`/api/rooms/${room.id}/participants/${anna.id}`, { teamId: team1?.id });
    expect((await host.post(`/api/rooms/${room.id}/restart`)).statusCode).toBe(200);
    const s = await state(room.id);
    expect(sidesOf(s)).toEqual(await dbTeams(room.id));
    expect(s.players.find((p) => p.id === anna.id)?.sideId).toBe(team1?.id);
  });
});

describe('team routes', () => {
  test('create, rename, recolor and delete keep database and game state in sync', async () => {
    const room = await createRoom();
    const created = await host.post(`/api/rooms/${room.id}/teams`, { name: '  Team   Grün ', color: 'lime' });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ team: { id: string } }>().team.id;
    expect(sidesOf(await state(room.id))).toEqual(await dbTeams(room.id));
    expect((await dbTeams(room.id)).at(-1)).toEqual({ id, name: 'Team Grün', color: 'lime', position: 2 });

    const patched = await host.patch(`/api/rooms/${room.id}/teams/${id}`, { name: 'Grüne', color: 'teal' });
    expect(patched.statusCode).toBe(200);
    expect((await dbTeams(room.id)).at(-1)).toMatchObject({ name: 'Grüne', color: 'teal' });
    expect(sidesOf(await state(room.id))).toEqual(await dbTeams(room.id));

    // Löschen des ersten Teams: Positionen rücken nach, in Datenbank und Engine gleich.
    const first = (await dbTeams(room.id))[0]?.id ?? '';
    expect((await host.delete(`/api/rooms/${room.id}/teams/${first}`)).statusCode).toBe(200);
    const left = await dbTeams(room.id);
    expect(left.map((x) => x.position)).toEqual([0, 1]);
    expect(left.map((x) => x.name)).toEqual(['Team 2', 'Grüne']);
    expect(sidesOf(await state(room.id))).toEqual(left);
  });

  test('a rejected engine command leaves the database untouched', async () => {
    const room = await createRoom();
    const before = await dbTeams(room.id);
    const dup = await host.post(`/api/rooms/${room.id}/teams`, { name: 'team 1', color: 'lime' });
    expect(dup.statusCode).toBe(400);
    expect(errorCode(dup)).toBe('VALIDATION');
    const tooLong = await host.post(`/api/rooms/${room.id}/teams`, { name: 'x'.repeat(41), color: 'lime' });
    expect(tooLong.statusCode).toBe(400);
    expect(await dbTeams(room.id)).toEqual(before);
    expect(sidesOf(await state(room.id))).toEqual(before);

    const solo = await createRoom({ config: { teamMode: 'solo' } });
    const r = await host.post(`/api/rooms/${solo.id}/teams`, { name: 'X', color: 'lime' });
    expect(r.statusCode).toBe(409);
    expect(await dbTeams(solo.id)).toEqual([]);
  });

  test('a unique violation in the database is a 409 NAME_TAKEN and rolls the game state back', async () => {
    const room = await createRoom();
    // Eine Zeile, die der Spielzustand nicht kennt: Die Engine nimmt den Namen an, die Datenbank nicht.
    await t.db.pool.query(
      "INSERT INTO bidrix.room_teams (id, room_id, name, color, position, created_at) VALUES ($1, $2, 'Geist', 'lime', 9, now())",
      [crypto.randomUUID(), room.id],
    );
    const before = await state(room.id);
    const r = await host.post(`/api/rooms/${room.id}/teams`, { name: 'geist', color: 'teal' });
    expect(r.statusCode).toBe(409);
    expect(errorCode(r)).toBe('NAME_TAKEN');
    const after = await state(room.id);
    expect(after.version).toBe(before.version);
    expect(sidesOf(after)).toEqual(sidesOf(before));
  });

  test('after the start teams can be renamed but not added or removed', async () => {
    const room = await createRoom();
    await startToThinking(room.id);
    const before = await dbTeams(room.id);
    const add = await host.post(`/api/rooms/${room.id}/teams`, { name: 'Spät', color: 'lime' });
    expect(add.statusCode).toBe(409);
    expect(errorCode(add)).toBe('SIDES_FROZEN');
    const del = await host.delete(`/api/rooms/${room.id}/teams/${before[0]?.id ?? ''}`);
    expect(errorCode(del)).toBe('SIDES_FROZEN');
    expect(await dbTeams(room.id)).toEqual(before);
    const ren = await host.patch(`/api/rooms/${room.id}/teams/${before[0]?.id ?? ''}`, { name: 'Neu' });
    expect(ren.statusCode).toBe(200);
    expect((await dbTeams(room.id))[0]?.name).toBe('Neu');
  });

  test('a stale expectedVersion is rejected', async () => {
    const room = await createRoom();
    const r = await host.post(`/api/rooms/${room.id}/teams`, {
      name: 'Alt',
      color: 'lime',
      expectedVersion: 0,
    });
    // Raum-Erstellung hat Version 0; die erste Änderung mit 0 klappt, die zweite nicht mehr.
    expect(r.statusCode).toBe(201);
    const stale = await host.post(`/api/rooms/${room.id}/teams`, {
      name: 'Neu',
      color: 'teal',
      expectedVersion: 0,
    });
    expect(errorCode(stale)).toBe('STALE_VERSION');
  });

  test('routes need the room owner, a session and CSRF', async () => {
    const room = await createRoom();
    const [team] = await dbTeams(room.id);
    expect((await other.post(`/api/rooms/${room.id}/teams`, { name: 'X', color: 'lime' })).statusCode).toBe(
      404,
    );
    expect(
      (await other.patch(`/api/rooms/${room.id}/teams/${team?.id ?? ''}`, { name: 'X' })).statusCode,
    ).toBe(404);
    expect((await other.post(`/api/rooms/${room.id}/participants`, { name: 'X' })).statusCode).toBe(404);
    expect(
      (await new Browser(app).post(`/api/rooms/${room.id}/teams`, { name: 'X', color: 'lime' })).statusCode,
    ).toBe(401);
    const noCsrf = await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/teams`,
      headers: { origin: ORIGIN, cookie: host.cookieHeader() },
      payload: { name: 'X', color: 'lime' },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(await dbTeams(room.id)).toHaveLength(2);
  });
});

describe('guest players', () => {
  test('a guest is a host-managed participant without token, in the database and the game', async () => {
    const room = await createRoom({ config: { teamMode: 'solo' } });
    const r = await host.post(`/api/rooms/${room.id}/participants`, { name: '  Oma  Erna ' });
    expect(r.statusCode).toBe(201);
    const id = r.json<{ participant: { id: string; name: string } }>().participant.id;
    expect(await participants(room.id)).toEqual([
      { id, display_name: 'Oma Erna', kind: 'host_managed', token_hash: null, team_id: null },
    ]);
    const s = await state(room.id);
    expect(s.players).toEqual([
      expect.objectContaining({ id, name: 'Oma Erna', hostManaged: true, sideId: null }),
    ]);
  });

  test('names are validated like player names and must be unique', async () => {
    const room = await createRoom();
    await join(room.code, 'Anna');
    expect(errorCode(await host.post(`/api/rooms/${room.id}/participants`, { name: '   ' }))).toBe(
      'VALIDATION',
    );
    expect(errorCode(await host.post(`/api/rooms/${room.id}/participants`, { name: 'x'.repeat(33) }))).toBe(
      'VALIDATION',
    );
    const dup = await host.post(`/api/rooms/${room.id}/participants`, { name: 'ANNA' });
    expect(dup.statusCode).toBe(409);
    expect(errorCode(dup)).toBe('NAME_TAKEN');
    expect((await participants(room.id)).map((p) => p.display_name)).toEqual(['Anna']);
    expect((await state(room.id)).players.map((p) => p.name)).toEqual(['Anna']);
  });

  test('the maximum number of players applies to guests', async () => {
    const room = await createRoom({ config: { maxPlayers: 2 } });
    await join(room.code, 'Anna');
    expect((await host.post(`/api/rooms/${room.id}/participants`, { name: 'Gast' })).statusCode).toBe(201);
    const full = await host.post(`/api/rooms/${room.id}/participants`, { name: 'Gast 2' });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe('ROOM_FULL');
    expect(await participants(room.id)).toHaveLength(2);
  });

  test('a guest can never connect with a cookie', async () => {
    const room = await createRoom();
    const r = await host.post(`/api/rooms/${room.id}/participants`, { name: 'Gast' });
    const id = r.json<{ participant: { id: string } }>().participant.id;
    const cookie = `bx_p_${room.id}`;
    const b = new Browser(app, '10.70.99.1');
    for (const value of ['', id, 'null', 'x'.repeat(43)]) {
      b.cookies.set(cookie, value);
      expect((await b.get(`/api/play/${room.id}/me`)).statusCode).toBe(401);
      const refused = await new Promise<string>((resolve) => {
        const socket = connect(url, {
          path: '/socket.io',
          transports: ['websocket'],
          reconnection: false,
          auth: { kind: 'player', roomId: room.id },
          extraHeaders: { origin: ORIGIN, cookie: `${cookie}=${value}` },
        });
        socket.once('connect', () => {
          socket.disconnect();
          resolve('connected');
        });
        socket.once('connect_error', (e) => {
          socket.disconnect();
          resolve(e.message);
        });
      });
      expect(refused).toBe('UNAUTHORIZED');
    }
  });
});

describe('team assignment', () => {
  test('PATCH in a running game changes the sideId in the state and team_id in the database', async () => {
    const room = await createRoom();
    const [team1, team2] = await dbTeams(room.id);
    const anna = await join(room.code, 'Anna');
    const guest = (await host.post(`/api/rooms/${room.id}/participants`, { name: 'Gast' })).json<{
      participant: { id: string };
    }>().participant.id;
    await host.patch(`/api/rooms/${room.id}/participants/${anna.id}`, { teamId: team1?.id });
    await host.patch(`/api/rooms/${room.id}/participants/${guest}`, { teamId: team2?.id });
    await startToThinking(room.id);

    const r = await host.patch(`/api/rooms/${room.id}/participants/${anna.id}`, { teamId: team2?.id });
    expect(r.statusCode).toBe(200);
    const s = await state(room.id);
    expect(s.phase).toBe('thinking');
    expect(s.players.find((p) => p.id === anna.id)?.sideId).toBe(team2?.id);
    expect((await participants(room.id)).find((p) => p.id === anna.id)?.team_id).toBe(team2?.id);

    const unknownTeam = await host.patch(`/api/rooms/${room.id}/participants/${anna.id}`, {
      teamId: crypto.randomUUID(),
    });
    expect(unknownTeam.statusCode).toBe(404);
    expect((await participants(room.id)).find((p) => p.id === anna.id)?.team_id).toBe(team2?.id);
    const unknownPlayer = await host.patch(`/api/rooms/${room.id}/participants/${crypto.randomUUID()}`, {
      teamId: team1?.id,
    });
    expect(unknownPlayer.statusCode).toBe(404);
  });

  test('a team chosen by the player is mirrored into the database; deleting a team clears it', async () => {
    const room = await createRoom();
    const [team1] = await dbTeams(room.id);
    const anna = await join(room.code, 'Anna');
    const games = app.bidrix?.games;
    const r = await games?.execute({
      roomId: room.id,
      actor: { role: 'player', playerId: anna.id },
      actorRef: anna.id,
      actionId: crypto.randomUUID(),
      command: { type: 'player.chooseTeam', teamId: team1?.id ?? '' },
    });
    expect(r).toMatchObject({ ok: true });
    expect((await participants(room.id))[0]?.team_id).toBe(team1?.id);
    await host.delete(`/api/rooms/${room.id}/teams/${team1?.id ?? ''}`);
    expect((await participants(room.id))[0]?.team_id).toBeNull();
    expect((await state(room.id)).players[0]?.sideId).toBeNull();
  });

  test('switching a room created in solo mode to team mode creates the two default teams', async () => {
    const room = await createRoom({ config: { teamMode: 'solo' } });
    expect(await dbTeams(room.id)).toEqual([]);
    await join(room.code, 'Anna');
    expect((await host.patch(`/api/rooms/${room.id}`, { config: { teamMode: 'teams' } })).statusCode).toBe(
      200,
    );
    const teams = await dbTeams(room.id);
    expect(teams.map(({ name, color, position }) => ({ name, color, position }))).toEqual([
      { name: 'Team 1', color: 'coral', position: 0 },
      { name: 'Team 2', color: 'azure', position: 1 },
    ]);
    const s = await state(room.id);
    expect(sidesOf(s)).toEqual(teams);
    expect(s.players[0]?.sideId).toBeNull();
    // Erneut wechseln legt keine weiteren Teams an.
    await host.patch(`/api/rooms/${room.id}`, { config: { teamMode: 'solo' } });
    await host.patch(`/api/rooms/${room.id}`, { config: { teamMode: 'teams' } });
    expect(await dbTeams(room.id)).toEqual(teams);
  });

  test('switching the room to solo mode and back rebuilds the sides from the database', async () => {
    const room = await createRoom();
    const [team1] = await dbTeams(room.id);
    const anna = await join(room.code, 'Anna');
    await host.patch(`/api/rooms/${room.id}/participants/${anna.id}`, { teamId: team1?.id });
    expect((await host.patch(`/api/rooms/${room.id}`, { config: { teamMode: 'solo' } })).statusCode).toBe(
      200,
    );
    let s = await state(room.id);
    expect(s.sides).toEqual([]);
    expect(s.players[0]?.sideId).toBeNull();
    expect((await host.patch(`/api/rooms/${room.id}`, { config: { teamMode: 'teams' } })).statusCode).toBe(
      200,
    );
    s = await state(room.id);
    expect(sidesOf(s)).toEqual(await dbTeams(room.id));
    expect(s.players[0]?.sideId).toBe(team1?.id);
  });
});
