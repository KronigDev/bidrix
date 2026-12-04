import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RetentionService } from '../src/game/retention.ts';
import { fakeClock, testConfig, type Clock } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { table, toBidding, world, type World } from './helpers/table.ts';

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

const q = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  t.db.pool.query<T>(sql, params).then((r) => r.rows);

async function note(participantId: string, gameId: string, teamId?: string): Promise<void> {
  const items = JSON.stringify([{ id: randomUUID(), text: 'x', used: false }]);
  await q('INSERT INTO bidrix.private_notes (participant_id, game_id, items) VALUES ($1, $2, $3)', [
    participantId,
    gameId,
    items,
  ]);
  if (teamId) {
    await q('INSERT INTO bidrix.team_notes (team_id, game_id, items) VALUES ($1, $2, $3)', [
      teamId,
      gameId,
      items,
    ]);
  }
}

describe('retention', () => {
  test('private and team notes of games finished longer than the retention period are deleted; running games keep theirs', async () => {
    const done = await table(w);
    await toBidding(w, done);
    const doneId = (await done.state()).id;
    await note(done.players[0] ?? '', doneId, done.teams[0]);
    await done.host({ type: 'game.end' });
    await q('UPDATE bidrix.game_sessions SET finished_at = $1 WHERE id = $2', [
      new Date(clock.now - 2 * 3600_000),
      doneId,
    ]);

    const recent = await table(w);
    await toBidding(w, recent);
    const recentId = (await recent.state()).id;
    await note(recent.players[0] ?? '', recentId, recent.teams[0]);
    await recent.host({ type: 'game.end' });

    const running = await table(w);
    await toBidding(w, running);
    const runningId = (await running.state()).id;
    await note(running.players[0] ?? '', runningId, running.teams[0]);

    const report = await new RetentionService({ db: t.db.db, config: testConfig() }).run(clock.now);
    expect(report.notes).toBe(1);
    expect(report.teamNotes).toBe(1);
    const left = await q<{ game_id: string }>('SELECT game_id FROM bidrix.private_notes');
    expect(left.map((r) => r.game_id).sort()).toEqual([recentId, runningId].sort());
    const teamLeft = await q<{ game_id: string }>('SELECT game_id FROM bidrix.team_notes');
    expect(teamLeft.map((r) => r.game_id).sort()).toEqual([recentId, runningId].sort());
  });

  test('history, events, sessions and closed rooms are pruned after their periods', async () => {
    const old = new Date(clock.now - 400 * 86_400_000);
    const fresh = new Date(clock.now - 10 * 86_400_000);
    await q(
      `INSERT INTO bidrix.game_history (room_name, question_set_title, played_at, mode, rounds, results)
       VALUES ('alt', 'S', $1, 'teams', 1, '{}'), ('neu', 'S', $2, 'teams', 1, '{}')`,
      [old, fresh],
    );
    const finished = await table(w);
    await toBidding(w, finished);
    const gid = (await finished.state()).id;
    await finished.host({ type: 'game.end' });
    await q('UPDATE bidrix.game_events SET created_at = $1 WHERE game_id = $2', [
      new Date(clock.now - 40 * 86_400_000),
      gid,
    ]);
    await q(
      `INSERT INTO bidrix.sessions (token_hash, user_id, csrf, created_at, last_seen_at, expires_at)
       VALUES ($1, $2, 'c', $3, $3, $3)`,
      [Buffer.from(randomUUID()), w.hostId, new Date(clock.now - 86_400_000)],
    );
    const closed = await table(w);
    await q("UPDATE bidrix.rooms SET status = 'closed', closed_at = $1 WHERE id = $2", [
      new Date(clock.now - 31 * 86_400_000),
      closed.roomId,
    ]);
    await q("UPDATE bidrix.game_sessions SET status = 'aborted' WHERE room_id = $1", [closed.roomId]);

    const report = await new RetentionService({ db: t.db.db, config: testConfig() }).run(clock.now);
    expect(report.history).toBe(1);
    expect(report.events).toBeGreaterThan(0);
    expect(report.sessions).toBe(1);
    expect(report.rooms).toBe(1);
    expect(
      (await q<{ room_name: string }>('SELECT room_name FROM bidrix.game_history')).map((r) => r.room_name),
    ).not.toContain('alt');
    expect(await q('SELECT 1 FROM bidrix.game_events WHERE game_id = $1', [gid])).toEqual([]);
    expect(await q('SELECT 1 FROM bidrix.rooms WHERE id = $1', [closed.roomId])).toEqual([]);
  });

  test('closed rooms keep their game data for the configured events retention, not a fixed week', async () => {
    const closeAt = async (daysAgo: number) => {
      const tb = await table(w);
      await toBidding(w, tb);
      await q("UPDATE bidrix.rooms SET status = 'closed', closed_at = $1 WHERE id = $2", [
        new Date(clock.now - daysAgo * 86_400_000),
        tb.roomId,
      ]);
      await q("UPDATE bidrix.game_sessions SET status = 'aborted' WHERE room_id = $1", [tb.roomId]);
      return tb.roomId;
    };
    const eightDays = await closeAt(8);
    const config = testConfig({ EVENTS_RETENTION_DAYS: '30' });
    await new RetentionService({ db: t.db.db, config }).run(clock.now);
    expect(await q('SELECT 1 FROM bidrix.rooms WHERE id = $1', [eightDays])).toHaveLength(1);
    expect(await q('SELECT 1 FROM bidrix.game_sessions WHERE room_id = $1', [eightDays])).toHaveLength(1);

    const short = testConfig({ EVENTS_RETENTION_DAYS: '5' });
    const report = await new RetentionService({ db: t.db.db, config: short }).run(clock.now);
    expect(report.rooms).toBeGreaterThanOrEqual(1);
    expect(await q('SELECT 1 FROM bidrix.rooms WHERE id = $1', [eightDays])).toEqual([]);
  });
});
