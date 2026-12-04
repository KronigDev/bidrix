import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { recoverGames, startHeartbeat } from '../src/game/recovery.ts';
import { GameService } from '../src/game/service.ts';
import { NotesService } from '../src/game/notes.ts';
import { fakeClock, type Clock } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { silentLog, table, toAnswering, world, type World } from './helpers/table.ts';

let t: TestDatabase;
let clock: Clock;
let w: World;

beforeAll(async () => {
  t = await createTestDatabase();
  clock = fakeClock();
  w = await world(t, clock);
});
afterAll(async () => {
  await t.drop();
});

async function heartbeatAt(ms: number): Promise<void> {
  await t.db.pool.query('UPDATE bidrix.instance_settings SET last_heartbeat_at = $1 WHERE id = 1', [
    new Date(ms),
  ]);
}

describe('restart recovery', () => {
  test('recovers running game paused at the last heartbeat', async () => {
    const tb = await table(w, { answerSeconds: 30 });
    await toAnswering(w, tb);
    const notes = new NotesService({ db: t.db.db, games: w.games });
    const before = await tb.state();
    expect(before.timer?.running).toBe(true);
    const startedAt = (before.timer?.deadlineAt ?? 0) - 30_000;
    await t.db.pool.query(
      `INSERT INTO bidrix.private_notes (participant_id, game_id, items) VALUES ($1, $2, $3)`,
      [tb.players[0], before.id, JSON.stringify([{ id: randomUUID(), text: 'Rot', used: false }])],
    );
    await heartbeatAt(startedAt + 12_000);
    clock.advance(5 * 60_000);

    const restarted = new GameService({ db: t.db.db, now: clock.fn, random: Math.random, log: silentLog });
    const report = await recoverGames({ db: t.db.db, games: restarted, now: clock.fn, log: silentLog });
    expect(report.paused).toContain(tb.roomId);

    const after = await tb.state();
    expect(after.phase).toBe('paused');
    expect(after.paused?.resumePhase).toBe('answering');
    expect(after.timer?.running).toBe(false);
    expect(after.timer?.remainingMs).toBe(18_000);
    expect(after.players.map((p) => p.score)).toEqual(before.players.map((p) => p.score));
    expect(await notes.get(tb.roomId, tb.players[0] ?? '')).toHaveLength(1);
    const ev = await t.db.pool.query<{ actor_id: string }>(
      "SELECT actor_id FROM bidrix.game_events WHERE command_type = 'game.pause' AND game_id = $1",
      [after.id],
    );
    expect(ev.rows[0]?.actor_id).toBe('recovery');
  });

  test('games in the lobby or already paused are left alone', async () => {
    const lobby = await table(w);
    const paused = await table(w, { answerSeconds: 30 });
    await toAnswering(w, paused);
    await paused.host({ type: 'game.pause' });
    const pv = (await paused.state()).version;
    await heartbeatAt(clock.now);
    const report = await recoverGames({ db: t.db.db, games: w.games, now: clock.fn, log: silentLog });
    expect(report.paused).not.toContain(lobby.roomId);
    expect(report.paused).not.toContain(paused.roomId);
    expect((await lobby.state()).phase).toBe('lobby');
    expect((await paused.state()).version).toBe(pv);
  });

  test('the heartbeat writes the instance timestamp', async () => {
    const hb = startHeartbeat(t.db.db, clock.fn, 60_000);
    await hb.beat();
    hb.stop();
    const r = await t.db.pool.query<{ at: Date }>(
      'SELECT last_heartbeat_at AS at FROM bidrix.instance_settings WHERE id = 1',
    );
    expect(r.rows[0]?.at.getTime()).toBe(clock.now);
  });
});
