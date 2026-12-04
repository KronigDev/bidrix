import { shuffleWithSeed, type GameState } from '@bidrix/game-engine';
import type { Question } from '@bidrix/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { GameService } from '../src/game/service.ts';
import { loadQuestions, publishSet, replaceQuestions } from '../src/question-sets/service.ts';
import { RoomService } from '../src/rooms/service.ts';
import { Browser, createUser, errorCode, fakeClock, loggedIn, testApp, testConfig } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { sampleFile } from './helpers/fixtures.ts';
import { silentLog } from './helpers/table.ts';

/** Raumoption „Fragen auswählen und mischen“ über HTTP, Datenbank und Engine. */

let t: TestDatabase;
let app: FastifyInstance;
let host: Browser;
let hostId: string;
let setId: string;
let ids: string[];

const base = sampleFile().questions[0] as Question;
const eight = sampleFile({
  title: 'Acht Fragen',
  questions: Array.from({ length: 8 }, (_, i) => ({
    ...base,
    id: `q${String(i)}`,
    prompt: `Frage ${String(i)}`,
  })),
});

interface PublishedQuestions {
  versionNo: number;
  questions: { id: string; prompt: string; category: string; answerCount: number }[];
}
interface Detail {
  room: { id: string; code: string; questionSetId: string };
  game: GameState & { questionSeed: number | null };
}

async function publishedIds(id = setId): Promise<string[]> {
  const r = await host.get(`/api/question-sets/${id}/published-questions`);
  return r.json<PublishedQuestions>().questions.map((q) => q.id);
}
async function create(config: Record<string, unknown>, questionSetId = setId) {
  return host.post('/api/rooms', { name: 'Auswahl', questionSetId, config });
}
async function detail(roomId: string): Promise<Detail> {
  return (await host.get(`/api/rooms/${roomId}`)).json<Detail>();
}
const questionIds = (g: GameState) => g.questions.map((q) => q.id);

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  hostId = await createUser(t, 'host', 'moderator');
  host = await loggedIn(app, 'host');
  setId = (await host.post('/api/question-sets/import/json', eight)).json<{ id: string }>().id;
  await host.post(`/api/question-sets/${setId}/publish`);
  ids = await publishedIds();
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

describe('published questions for the picker', () => {
  test('lists the latest published version in set order without solutions', async () => {
    const r = await host.get(`/api/question-sets/${setId}/published-questions`);
    expect(r.statusCode).toBe(200);
    const body = r.json<PublishedQuestions>();
    expect(body.versionNo).toBe(1);
    expect(body.questions.map((q) => q.prompt)).toEqual(eight.questions.map((q) => q.prompt));
    expect(body.questions[0]).toEqual({
      id: ids[0],
      prompt: 'Frage 0',
      category: base.category,
      answerCount: 3,
    });
    expect(r.body).not.toContain('Gelb');
  });

  test('unpublished sets have no picker list; foreign private sets are not found', async () => {
    const draft = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
    expect(errorCode(await host.get(`/api/question-sets/${draft}/published-questions`))).toBe(
      'SET_NOT_PUBLISHED',
    );
    await createUser(t, 'other', 'moderator');
    const other = await loggedIn(app, 'other');
    expect((await other.get(`/api/question-sets/${setId}/published-questions`)).statusCode).toBe(404);
  });
});

describe('creating a room with a question selection', () => {
  test('the game holds exactly the selected questions in the selected order', async () => {
    const pick = [ids[5], ids[1], ids[3]];
    const r = await create({ rounds: 3, questionIds: pick });
    expect(r.statusCode).toBe(201);
    const d = await detail(r.json<Detail>().room.id);
    expect(questionIds(d.game)).toEqual(pick);
    expect(d.game.config.questionIds).toEqual(pick);
  });

  test('without a selection all questions are used in set order', async () => {
    const r = await create({});
    expect(questionIds((await detail(r.json<Detail>().room.id)).game)).toEqual(ids);
  });

  test('ids from outside the set, duplicates and too few questions are rejected', async () => {
    const unknown = await create({
      rounds: 1,
      questionIds: [ids[0], '00000000-0000-4000-8000-000000000000'],
    });
    expect(unknown.statusCode).toBe(400);
    expect(errorCode(unknown)).toBe('VALIDATION');
    expect(unknown.json<{ error: { details: { path: string }[] } }>().error.details[0]?.path).toBe(
      'config.questionIds',
    );
    expect((await create({ rounds: 1, questionIds: [ids[0], ids[0]] })).statusCode).toBe(400);
    expect((await create({ rounds: 3, questionIds: [ids[0], ids[1]] })).statusCode).toBe(400);
  });
});

describe('lobby changes, shuffling, set updates and restarts', () => {
  const clock = fakeClock();
  let games: GameService;
  let rooms: RoomService;
  const actor = () => ({ id: hostId, role: 'moderator' as const });
  let joined = 0;
  const join = async (code: string) => {
    joined++;
    await rooms.join(code, `10.9.0.${String(joined)}`, {
      name: `Spieler ${String(joined)}`,
      avatarSeed: 'x',
    });
  };

  beforeAll(() => {
    games = new GameService({ db: t.db.db, now: clock.fn, random: Math.random, log: silentLog });
    rooms = new RoomService({ db: t.db.db, config: testConfig(), games, now: clock.fn, random: Math.random });
  });

  test('the selection can be changed in the lobby and is validated against the set', async () => {
    const room = await rooms.createRoom(actor(), {
      name: 'Lobby',
      questionSetId: setId,
      config: {},
      spectatorsEnabled: false,
    });
    await rooms.updateRoom(actor(), room.id, { config: { rounds: 2, questionIds: [ids[7], ids[6]] } });
    expect(questionIds((await games.active(room.id))?.state as GameState)).toEqual([ids[7], ids[6]]);
    await expect(
      rooms.updateRoom(actor(), room.id, { config: { rounds: 1, questionIds: ['fremd'] } }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    // Zurück zu „alle Fragen“.
    await rooms.updateRoom(actor(), room.id, { config: { rounds: 2 } });
    expect(questionIds((await games.active(room.id))?.state as GameState)).toEqual(ids);
  });

  test('switching the set drops a selection that belongs to the old set', async () => {
    const room = await rooms.createRoom(actor(), {
      name: 'Wechsel',
      questionSetId: setId,
      config: { rounds: 1, questionIds: [ids[2]] },
      spectatorsEnabled: false,
    });
    const otherSet = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>()
      .id;
    await host.post(`/api/question-sets/${otherSet}/publish`);
    await rooms.updateRoom(actor(), room.id, { questionSetId: otherSet });
    const g = (await games.active(room.id))?.state as GameState;
    expect(g.config.questionIds).toBeNull();
    expect(questionIds(g)).toEqual(await publishedIds(otherSet));
  });

  test('a newer set version without the selected questions does not empty the game', async () => {
    const own = (await host.post('/api/question-sets/import/json', eight)).json<{ id: string }>().id;
    await host.post(`/api/question-sets/${own}/publish`);
    const v1 = await publishedIds(own);
    const room = await rooms.createRoom(actor(), {
      name: 'Versionen',
      questionSetId: own,
      config: { rounds: 2, minPlayers: 1, questionIds: [v1[4], v1[0]] },
      spectatorsEnabled: false,
    });
    await join(room.code);
    // Bearbeiten vergibt neue Fragen-IDs; die neue Version enthält die Auswahl nicht mehr. Ohne inhaltliche Änderung
    // entstünde keine neue Version – daher wird eine Frage leicht umformuliert.
    const edited = (await loadQuestions(t.db.db, own)).map((q, i) =>
      i === 1 ? { ...q, prompt: `${q.prompt} (überarbeitet)` } : q,
    );
    await replaceQuestions(t.db.db, actor(), own, edited);
    await publishSet(t.db.db, actor(), own);
    expect(await publishedIds(own)).not.toContain(v1[4]);
    const r = await games.startGame(room.id);
    expect(r.ok).toBe(true);
    expect(questionIds((await games.active(room.id))?.state as GameState)).toEqual([v1[4], v1[0]]);
    // Ein Neustart behält die Auswahl ebenfalls (ältere Version, die sie enthält).
    await rooms.restartGame(actor(), room.id);
    const restarted = (await games.active(room.id))?.state as GameState;
    expect(restarted.phase).toBe('lobby');
    expect(questionIds(restarted)).toEqual([v1[4], v1[0]]);
  });

  test('starting shuffles the selection with a stored seed that reproduces the order', async () => {
    const pick = ids.slice(0, 6);
    const room = (
      await create({ rounds: 2, minPlayers: 1, questionIds: pick, shuffleQuestions: true })
    ).json<Detail>().room;
    await join(room.code);
    const lobby = await detail(room.id);
    expect(questionIds(lobby.game)).toEqual(pick);
    expect((await games.startGame(room.id)).ok).toBe(true);
    const started = await detail(room.id);
    const seed = started.game.questionSeed;
    expect(seed).toEqual(expect.any(Number));
    expect(questionIds(started.game)).toEqual(shuffleWithSeed(pick, seed ?? 0));
    // Wiederherstellung aus der Datenbank liefert dieselbe Reihenfolge.
    const reloaded = (await games.active(room.id))?.state as GameState;
    expect(questionIds(reloaded)).toEqual(questionIds(started.game));
    expect(reloaded.questionSeed).toBe(seed);
  });

  test('a restart keeps the selection and the shuffle option', async () => {
    const room = await rooms.createRoom(actor(), {
      name: 'Neustart',
      questionSetId: setId,
      config: { rounds: 2, questionIds: [ids[3], ids[2]], shuffleQuestions: true },
      spectatorsEnabled: false,
    });
    await rooms.restartGame(actor(), room.id);
    const g = (await games.active(room.id))?.state as GameState;
    expect(questionIds(g)).toEqual([ids[3], ids[2]]);
    expect(g.config.shuffleQuestions).toBe(true);
  });
});
