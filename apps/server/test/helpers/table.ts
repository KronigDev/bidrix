import { randomUUID } from 'node:crypto';
import type { Command, GameState } from '@bidrix/game-engine';
import { GameService } from '../../src/game/service.ts';
import { importFile, publishSet } from '../../src/question-sets/service.ts';
import { RoomService } from '../../src/rooms/service.ts';
import { createUser, testConfig, type Clock } from './app.ts';
import type { TestDatabase } from './db.ts';
import { sampleFile } from './fixtures.ts';

export const silentLog = { error: () => undefined };

export interface World {
  games: GameService;
  rooms: RoomService;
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
  const hostId = await createUser(t, hostName, 'moderator');
  const setId = await importFile(t.db.db, hostId, sampleFile());
  await publishSet(t.db.db, null, setId);
  return { games, rooms, hostId, setId };
}

export interface Table {
  roomId: string;
  players: string[];
  state(): Promise<GameState>;
  host(cmd: Command): ReturnType<GameService['execute']>;
  player(id: string, cmd: Command): ReturnType<GameService['execute']>;
}

let ipCounter = 0;

export async function table(
  w: World,
  config: Record<string, unknown> = {},
  names = ['Anna', 'Ben'],
): Promise<Table> {
  const room = await w.rooms.createRoom(
    { id: w.hostId, role: 'moderator' },
    { name: 'Tisch', questionSetId: w.setId, config, spectatorsEnabled: false },
  );
  const players: string[] = [];
  for (const name of names) {
    ipCounter++;
    const j = await w.rooms.join(
      room.code,
      `10.8.${String(Math.floor(ipCounter / 250))}.${String(ipCounter % 250)}`,
      {
        name,
        avatarSeed: name,
      },
    );
    players.push(j.participantId);
  }
  const state = async (): Promise<GameState> => {
    const g = await w.games.active(room.id);
    if (!g) throw new Error('no active game');
    return g.state;
  };
  return {
    roomId: room.id,
    players,
    state,
    async host(cmd) {
      const s = await state();
      return w.games.execute({
        roomId: room.id,
        actor: { role: 'host' },
        actorRef: w.hostId,
        actionId: randomUUID(),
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
}

export async function toAnswering(w: World, tb: Table): Promise<void> {
  const steps: Command[] = [
    { type: 'round.intro' },
    { type: 'thinking.start' },
    { type: 'thinking.end' },
    { type: 'turns.open' },
    { type: 'turn.start', playerId: tb.players[0] ?? '' },
  ];
  const start = await w.games.startGame(tb.roomId);
  if (!start.ok) throw new Error(`start failed: ${start.error}`);
  for (const c of steps) {
    const r = await tb.host(c);
    if (!r.ok) throw new Error(`${c.type} failed: ${r.error}`);
  }
}
