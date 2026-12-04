import { randomUUID } from 'node:crypto';
import type { Command, GameState } from '@bidrix/game-engine';
import { desc, eq } from 'drizzle-orm';
import type { Db } from '../../src/db/pool.ts';
import { gameSessions } from '../../src/db/schema.ts';
import { GameService } from '../../src/game/service.ts';
import { importFile, publishSet } from '../../src/question-sets/service.ts';
import { RoomService } from '../../src/rooms/service.ts';
import { TeamService } from '../../src/rooms/teams.ts';
import { createUser, testConfig, type Clock } from './app.ts';
import type { TestDatabase } from './db.ts';
import { sampleFile } from './fixtures.ts';

export const silentLog = { error: () => undefined };

export interface World {
  db: Db;
  games: GameService;
  rooms: RoomService;
  teams: TeamService;
  hostId: string;
  setId: string;
}

export async function world(t: TestDatabase, clock: Clock, hostName = 'host'): Promise<World> {
  const games = new GameService({ db: t.db.db, now: clock.fn, random: Math.random, log: silentLog });
  const rooms = new RoomService({
    db: t.db.db,
    config: testConfig(),
    games,
    now: clock.fn,
    random: Math.random,
  });
  const teams = new TeamService({ db: t.db.db, games, rooms, now: clock.fn });
  const hostId = await createUser(t, hostName, 'moderator');
  const setId = await importFile(t.db.db, hostId, sampleFile());
  await publishSet(t.db.db, null, setId);
  return { db: t.db.db, games, rooms, teams, hostId, setId };
}

export interface Table {
  roomId: string;
  players: string[];
  /** Team-IDs in Positionsreihenfolge (Teammodus); leer im Einzelmodus. */
  teams: string[];
  state(): Promise<GameState>;
  host(cmd: Command, actionId?: string): ReturnType<GameService['execute']>;
  player(id: string, cmd: Command): ReturnType<GameService['execute']>;
}

let ipCounter = 0;

/**
 * Raum mit Spielern. Im Teammodus (Standard) werden die Spieler abwechselnd den beiden Standardteams zugeordnet
 * (Anna → Team 1, Ben → Team 2, …).
 */
export async function table(
  w: World,
  config: Record<string, unknown> = {},
  names = ['Anna', 'Ben'],
): Promise<Table> {
  const host = { id: w.hostId, role: 'moderator' as const };
  const room = await w.rooms.createRoom(host, {
    name: 'Tisch',
    questionSetId: w.setId,
    config,
    spectatorsEnabled: false,
  });
  const players: string[] = [];
  for (const name of names) {
    ipCounter++;
    const j = await w.rooms.join(
      room.code,
      `10.8.${String(Math.floor(ipCounter / 250))}.${String(ipCounter % 250)}`,
      { name, avatarSeed: name },
    );
    players.push(j.participantId);
  }
  const teams = (await w.teams.list(room.id)).map((x) => x.id);
  const state = async (): Promise<GameState> => {
    const g = await w.games.active(room.id);
    if (g) return g.state;
    // Beendete Spiele sind nicht mehr aktiv: dann der zuletzt gespeicherte Stand.
    const [last] = await w.db
      .select({ state: gameSessions.state })
      .from(gameSessions)
      .where(eq(gameSessions.roomId, room.id))
      .orderBy(desc(gameSessions.createdAt))
      .limit(1);
    if (!last) throw new Error('no game');
    return last.state as GameState;
  };
  const tb: Table = {
    roomId: room.id,
    players,
    teams: (await state()).config.teamMode === 'teams' ? teams : [],
    state,
    async host(cmd, actionId = randomUUID()) {
      const s = await state();
      return w.games.execute({
        roomId: room.id,
        actor: { role: 'host' },
        actorRef: w.hostId,
        actionId,
        command: { ...cmd, expectedVersion: s.version },
      });
    },
    player(id, cmd) {
      return w.games.execute({
        roomId: room.id,
        actor: { role: 'player', playerId: id },
        actorRef: id,
        actionId: randomUUID(),
        command: cmd,
      });
    },
  };
  for (const [i, id] of tb.teams.length > 0 ? players.entries() : []) {
    await w.teams.assignTeam(host, room.id, id, { teamId: tb.teams[i % tb.teams.length] ?? null });
  }
  return tb;
}

async function ok(r: Promise<{ ok: boolean; error?: string }>, what: string): Promise<void> {
  const res = await r;
  if (!res.ok) throw new Error(`${what} failed: ${res.error ?? ''}`);
}

/** Spielstart bis in die Bietphase der ersten Runde. */
export async function toBidding(w: World, tb: Table): Promise<void> {
  await ok(w.games.startGame(tb.roomId), 'game.start');
  for (const type of ['round.intro', 'thinking.start', 'thinking.end'] as const) {
    await ok(tb.host({ type }), type);
  }
}

/** Bis in die Beweisphase: die eröffnende Seite bietet `amount`, alle anderen passen (über die Regie). */
export async function toProving(w: World, tb: Table, amount = 1): Promise<string> {
  await toBidding(w, tb);
  const opener = (await tb.state()).round?.bidding?.turnSideId ?? '';
  await ok(tb.host({ type: 'bid.place', amount, sideId: opener }), 'bid.place');
  for (;;) {
    const s = await tb.state();
    if (s.phase !== 'bidding') break;
    await ok(tb.host({ type: 'bid.pass', sideId: s.round?.bidding?.turnSideId ?? '' }), 'bid.pass');
  }
  return opener;
}

/** Antwort-ID einer Lösung der aktuellen Frage nach Text. */
export function answerId(s: GameState, text: string): string {
  const q = s.round ? s.questions[s.round.questionIndex] : undefined;
  return q?.answers.find((a) => a.text === text)?.id ?? '';
}
