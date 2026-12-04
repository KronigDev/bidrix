import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { recoverGames, startHeartbeat } from '../src/game/recovery.ts';
import { GameService, type Committed } from '../src/game/service.ts';
import { NotesService } from '../src/game/notes.ts';
import { fakeClock, type Clock } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { silentLog, table, toBidding, toProving, world, type World } from './helpers/table.ts';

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

function restartedService(): { games: GameService; committed: Committed[] } {
  const games = new GameService({ db: t.db.db, now: clock.fn, random: Math.random, log: silentLog });
  const committed: Committed[] = [];
  games.onCommit((c) => {
    committed.push(c);
  });
  return { games, committed };
}

describe('restart recovery', () => {
  // Die erste Frage des Testsets hat keine Zeitbegrenzung (`thinkingSeconds: null`); pausiert wird trotzdem.
  test('a thinking phase is paused even without a time limit; notes and scores survive', async () => {
    const tb = await table(w);
    await w.games.startGame(tb.roomId);
    await tb.host({ type: 'round.intro' });
    await tb.host({ type: 'thinking.start' });
    const notes = new NotesService({ db: t.db.db, games: w.games });
    const before = await tb.state();
    expect(before.phase).toBe('thinking');
    expect(before.timer).toBeNull();
    await t.db.pool.query(
      `INSERT INTO bidrix.private_notes (participant_id, game_id, items) VALUES ($1, $2, $3)`,
      [tb.players[0], before.id, JSON.stringify([{ id: randomUUID(), text: 'Rot', used: false }])],
    );
    await heartbeatAt(clock.now);
    clock.advance(5 * 60_000);

    const { games } = restartedService();
    const report = await recoverGames({ db: t.db.db, games, now: clock.fn, log: silentLog });
    expect(report.paused).toContain(tb.roomId);

    const after = await tb.state();
    expect(after.phase).toBe('paused');
    expect(after.paused?.resumePhase).toBe('thinking');
    expect(after.paused).toEqual({ resumePhase: 'thinking', timerWasRunning: false });
    expect(after.sides.map((x) => x.score)).toEqual(before.sides.map((x) => x.score));
    expect(await notes.get(tb.roomId, tb.players[0] ?? '')).toHaveLength(1);
    const ev = await t.db.pool.query<{ actor_id: string }>(
      "SELECT actor_id FROM bidrix.game_events WHERE command_type = 'game.pause' AND game_id = $1",
      [after.id],
    );
    expect(ev.rows[0]?.actor_id).toBe('recovery');
  });

  test('bidding with a running bid timer is paused; resuming schedules the remaining time', async () => {
    const tb = await table(w, { bidSeconds: 30 });
    await toBidding(w, tb);
    const opener = (await tb.state()).round?.bidding?.turnSideId ?? '';
    await tb.host({ type: 'bid.place', amount: 1, sideId: opener });
    const before = await tb.state();
    expect(before.phase).toBe('bidding');
    expect(before.timer).toMatchObject({ kind: 'bid', running: true });
    const turnStarted = (before.timer?.deadlineAt ?? 0) - 30_000;
    // Letztes Lebenszeichen 10 s nach Zugbeginn; der Neustart kommt viel später.
    await heartbeatAt(turnStarted + 10_000);
    clock.advance(10 * 60_000);

    const { games, committed } = restartedService();
    const report = await recoverGames({ db: t.db.db, games, now: clock.fn, log: silentLog });
    expect(report.paused).toContain(tb.roomId);
    const paused = await tb.state();
    expect(paused.phase).toBe('paused');
    expect(paused.paused).toEqual({ resumePhase: 'bidding', timerWasRunning: true });
    expect(paused.timer).toMatchObject({
      kind: 'bid',
      running: false,
      remainingMs: 20_000,
      deadlineAt: null,
    });
    expect(committed.at(-1)?.timer).toEqual({ kind: 'clear' });

    // Die Regie setzt fort: die Bietzeit läuft mit der Restzeit ab jetzt weiter, der Zug bleibt bei derselben Seite.
    committed.length = 0;
    const r = await games.execute({
      roomId: tb.roomId,
      actor: { role: 'host' },
      actorRef: w.hostId,
      actionId: randomUUID(),
      command: { type: 'game.resume', expectedVersion: paused.version },
    });
    expect(r).toMatchObject({ ok: true });
    const resumed = await tb.state();
    expect(resumed.phase).toBe('bidding');
    expect(resumed.round?.bidding?.turnSideId).toBe(before.round?.bidding?.turnSideId);
    expect(resumed.timer).toMatchObject({ running: true, deadlineAt: clock.now + 20_000 });
    expect(committed.at(-1)?.timer).toEqual({
      kind: 'set',
      deadlineAt: clock.now + 20_000,
      version: resumed.version,
    });
  });

  test('proving with a running proof timer is paused as well', async () => {
    const tb = await table(w, { proofSeconds: 60 });
    await toProving(w, tb, 1);
    const before = await tb.state();
    expect(before.timer).toMatchObject({ kind: 'proof', running: true });
    await heartbeatAt((before.timer?.deadlineAt ?? 0) - 45_000);
    clock.advance(60 * 60_000);
    const report = await recoverGames({
      db: t.db.db,
      games: restartedService().games,
      now: clock.fn,
      log: silentLog,
    });
    expect(report.paused).toContain(tb.roomId);
    const after = await tb.state();
    expect(after.paused?.resumePhase).toBe('proving');
    expect(after.timer?.remainingMs).toBe(45_000);
  });

  test('bidding or proving without a running timer, the lobby and paused games are left alone', async () => {
    const lobby = await table(w);
    const bidding = await table(w);
    await toBidding(w, bidding);
    const proving = await table(w);
    await toProving(w, proving, 1);
    const paused = await table(w);
    await w.games.startGame(paused.roomId);
    await paused.host({ type: 'round.intro' });
    await paused.host({ type: 'thinking.start' });
    await paused.host({ type: 'game.pause' });
    const versions = await Promise.all(
      [bidding, proving, paused].map(async (x) => (await x.state()).version),
    );
    await heartbeatAt(clock.now);
    const report = await recoverGames({ db: t.db.db, games: w.games, now: clock.fn, log: silentLog });
    for (const x of [lobby, bidding, proving, paused]) expect(report.paused).not.toContain(x.roomId);
    expect((await lobby.state()).phase).toBe('lobby');
    expect(await Promise.all([bidding, proving, paused].map(async (x) => (await x.state()).version))).toEqual(
      versions,
    );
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
