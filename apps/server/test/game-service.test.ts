import { randomUUID } from 'node:crypto';
import type { Command, GameState } from '@bidrix/game-engine';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDb } from '../src/db/pool.ts';
import { roomParticipants } from '../src/db/schema.ts';
import { GameService, type Committed } from '../src/game/service.ts';
import { NotesService } from '../src/game/notes.ts';
import { TimerScheduler } from '../src/game/timers.ts';
import { publishSet, replaceQuestions } from '../src/question-sets/service.ts';
import { RoomService } from '../src/rooms/service.ts';
import { fakeClock, testConfig, type Clock } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { sampleFile } from './helpers/fixtures.ts';
import {
  answerId,
  silentLog,
  table,
  toBidding,
  toProving,
  world,
  type Table,
  type World,
} from './helpers/table.ts';

let t: TestDatabase;
let clock: Clock;
let w: World;
const committed: Committed[] = [];

beforeAll(async () => {
  t = await createTestDatabase();
  clock = fakeClock();
  w = await world(t, clock);
  w.games.onCommit((c) => {
    committed.push(c);
  });
});
afterAll(async () => {
  await t.drop();
});

async function rows<T extends pg.QueryResultRow>(sql: string, params: unknown[]): Promise<T[]> {
  return (await t.db.pool.query<T>(sql, params)).rows;
}

function memberOf(s: GameState, sideId: string): string {
  const p = s.players.find((x) => x.sideId === sideId && !x.removed);
  if (!p) throw new Error(`no member of ${sideId}`);
  return p.id;
}

async function expectOk(r: Promise<{ ok: boolean; error?: string }>): Promise<void> {
  expect(await r).toMatchObject({ ok: true });
}

/** Σ score_transactions je Seite = Punktestand im Zustand. */
async function expectLedgerMatches(s: GameState): Promise<void> {
  const ledger = await rows<{ side_id: string; total: number }>(
    'SELECT side_id, sum(delta)::int AS total FROM bidrix.score_transactions WHERE game_id = $1 GROUP BY side_id',
    [s.id],
  );
  for (const side of s.sides) {
    expect(ledger.find((l) => l.side_id === side.id)?.total ?? 0, side.name).toBe(side.score);
  }
  expect(ledger.every((l) => s.sides.some((x) => x.id === l.side_id))).toBe(true);
}

describe('a full team game', () => {
  test('two teams play until finished; ledger, bids, attempts and history are persisted', async () => {
    const tb = await table(w);
    const [team1, team2] = tb.teams;
    expect(team1 && team2).toBeTruthy();

    // Runde 1: die eröffnende Seite bietet 2 (als Spieler), die andere passt (Regie stellvertretend).
    await toBidding(w, tb);
    let s = await tb.state();
    const opener1 = s.round?.bidding?.turnSideId ?? '';
    const other1 = opener1 === team1 ? (team2 ?? '') : (team1 ?? '');
    const bidder = memberOf(s, opener1);
    await expectOk(tb.player(bidder, { type: 'bid.place', amount: 2 }));
    await expectOk(tb.host({ type: 'bid.pass', sideId: other1 }));
    s = await tb.state();
    expect(s.phase).toBe('proving');
    await expectOk(tb.host({ type: 'proof.record', text: 'rot', answerId: answerId(s, 'Rot') }));
    await expectOk(tb.player(bidder, { type: 'proof.submit', text: 'Gelb' }));
    s = await tb.state();
    const pending = s.round?.proving?.attempts.find((a) => a.verdict === 'pending');
    await expectOk(
      tb.host({
        type: 'proof.judge',
        attemptId: pending?.id ?? '',
        verdict: 'correct',
        answerId: answerId(s, 'Gelb'),
      }),
    );
    s = await tb.state();
    expect(s.phase).toBe('round_resolution');
    expect(s.sides.find((x) => x.id === opener1)?.score).toBe(2);
    for (const type of ['reveal.all', 'standings.show', 'round.next'] as const)
      await expectOk(tb.host({ type }));

    // Runde 2: Gebot 2 = Länge der Lösungsliste beendet das Bieten sofort; drei falsche Begriffe → gescheitert.
    for (const type of ['round.intro', 'thinking.start', 'thinking.end'] as const) {
      await expectOk(tb.host({ type }));
    }
    s = await tb.state();
    const opener2 = s.round?.bidding?.turnSideId ?? '';
    await expectOk(tb.host({ type: 'bid.place', amount: 2, sideId: opener2 }));
    expect((await tb.state()).phase).toBe('proving');
    for (const text of ['Pluto', 'Mond', 'Sonne']) {
      await expectOk(tb.host({ type: 'proof.record', text }));
      const cur = await tb.state();
      const open = cur.round?.proving?.attempts.find((a) => a.verdict === 'pending');
      await expectOk(tb.host({ type: 'proof.judge', attemptId: open?.id ?? '', verdict: 'wrong' }));
    }
    s = await tb.state();
    expect(s.round?.outcome?.result).toBe('failure');
    for (const type of ['standings.show', 'round.next'] as const) await expectOk(tb.host({ type }));

    s = await tb.state();
    expect(s.phase).toBe('finished');
    await expectLedgerMatches(s);
    const reasons = await rows<{ reason: string; side_id: string; delta: number }>(
      'SELECT reason, side_id, delta FROM bidrix.score_transactions WHERE game_id = $1 ORDER BY id',
      [s.id],
    );
    const opp2 = opener2 === team1 ? team2 : team1;
    expect(reasons).toEqual([
      { reason: 'bid_success', side_id: opener1, delta: 2 },
      { reason: 'bid_failure', side_id: opp2, delta: 2 },
    ]);

    const bidRows = await rows<{
      round_index: number;
      side_id: string;
      amount: number | null;
      source: string;
      player_id: string | null;
    }>(
      'SELECT round_index, side_id, amount, source, player_id FROM bidrix.bids WHERE game_id = $1 ORDER BY id',
      [s.id],
    );
    expect(bidRows).toEqual([
      { round_index: 0, side_id: opener1, amount: 2, source: 'player', player_id: bidder },
      { round_index: 0, side_id: other1, amount: null, source: 'host', player_id: null },
      { round_index: 1, side_id: opener2, amount: 2, source: 'host', player_id: null },
    ]);

    const attempts = await rows<{
      round_index: number;
      side_id: string;
      player_id: string | null;
      verdict: string;
      source: string;
    }>(
      'SELECT round_index, side_id, player_id, verdict, source FROM bidrix.answer_attempts WHERE game_id = $1 ORDER BY at, round_index, text',
      [s.id],
    );
    // Gleicher Zeitstempel (feste Testuhr): sortiert nach Text, „Gelb“ vor „rot“.
    expect(attempts.filter((a) => a.round_index === 0)).toEqual([
      { round_index: 0, side_id: opener1, player_id: bidder, verdict: 'correct', source: 'player' },
      { round_index: 0, side_id: opener1, player_id: null, verdict: 'correct', source: 'host' },
    ]);
    expect(attempts.filter((a) => a.round_index === 1).map((a) => a.verdict)).toEqual([
      'wrong',
      'wrong',
      'wrong',
    ]);

    const [history] = await rows<{ mode: string; rounds: number; payload: unknown; results: unknown }>(
      'SELECT mode, rounds, payload, results FROM bidrix.game_history WHERE game_id = $1',
      [s.id],
    );
    const name = (id: string | undefined) => s.sides.find((x) => x.id === id)?.name;
    expect(history?.mode).toBe('teams');
    expect(history?.rounds).toBe(2);
    expect(history?.payload).toEqual({
      teamMode: 'teams',
      maxStrikes: s.config.maxStrikes,
      // Rangfolge: Punkte absteigend (Team 1 eröffnet Runde 1 und gewinnt, Team 2 scheitert in Runde 2).
      sides: [...s.sides]
        .sort((a, b) => b.score - a.score || a.position - b.position)
        .map((x) => ({
          name: x.name,
          color: x.color,
          score: x.score,
          members: s.players.filter((p) => p.sideId === x.id).map((p) => p.name),
        })),
      rounds: [
        {
          prompt: 'Nenne die Grundfarben',
          bid: 2,
          bidderName: name(opener1),
          result: 'success',
          tiebreak: false,
          correct: 2,
          strikes: 0,
          reason: 'target',
          bids: [
            { name: name(opener1), amount: 2 },
            { name: name(other1), amount: null },
          ],
          awards: [{ name: name(opener1), points: 2 }],
        },
        {
          prompt: 'Größte Planeten',
          bid: 2,
          bidderName: name(opener2),
          result: 'failure',
          tiebreak: false,
          correct: 0,
          strikes: 3,
          reason: 'strikes',
          bids: [{ name: name(opener2), amount: 2 }],
          awards: [{ name: name(opp2), points: 2 }],
        },
      ],
    });
    expect(history?.results).toMatchObject({ tie: false, winners: [opener1] });
    expect(opener1).not.toBe(opener2);
    const room = await rows<{ status: string }>('SELECT status FROM bidrix.rooms WHERE id = $1', [tb.roomId]);
    expect(room[0]?.status).toBe('finished');
    expect(await w.games.active(tb.roomId)).toBeNull();
  });

  test('a repeated round replaces its summary in the history', async () => {
    const tb = await table(w);
    // Runde 1, erster Anlauf: Gebot 1, gescheitert, Stand gezeigt – dann wiederholt.
    await toProving(w, tb, 1);
    await expectOk(tb.host({ type: 'proof.end', result: 'failure' }));
    await expectOk(tb.host({ type: 'standings.show' }));
    await expectOk(tb.host({ type: 'round.repeat' }));
    let s = await tb.state();
    expect(s.phase).toBe('round_prep');
    expect(s.round?.index).toBe(0);
    expect(s.sides.every((x) => x.score === 0)).toBe(true);

    // Zweiter Anlauf derselben Runde: Gebot 1, ein richtiger Begriff → geschafft.
    for (const type of ['round.intro', 'thinking.start', 'thinking.end'] as const)
      await expectOk(tb.host({ type }));
    s = await tb.state();
    const second = s.round?.bidding?.turnSideId ?? '';
    await expectOk(tb.host({ type: 'bid.place', amount: 1, sideId: second }));
    while ((await tb.state()).phase === 'bidding') {
      const cur = await tb.state();
      await expectOk(tb.host({ type: 'bid.pass', sideId: cur.round?.bidding?.turnSideId ?? '' }));
    }
    s = await tb.state();
    await expectOk(tb.host({ type: 'proof.record', text: 'Rot', answerId: answerId(s, 'Rot') }));
    expect((await tb.state()).round?.outcome?.result).toBe('success');
    for (const type of ['standings.show', 'round.next'] as const) await expectOk(tb.host({ type }));

    // Runde 2: sofort gescheitert, Spielende.
    for (const type of ['round.intro', 'thinking.start', 'thinking.end'] as const)
      await expectOk(tb.host({ type }));
    s = await tb.state();
    await expectOk(tb.host({ type: 'bid.place', amount: 2, sideId: s.round?.bidding?.turnSideId ?? '' }));
    for (const type of ['proof.end', 'standings.show', 'round.next'] as const)
      await expectOk(tb.host(type === 'proof.end' ? { type, result: 'failure' } : { type }));
    s = await tb.state();
    expect(s.phase).toBe('finished');
    await expectLedgerMatches(s);

    // Zwei Zusammenfassungen für Runde 0 liegen in game_events; die Historie zeigt nur die der Wiederholung.
    const shown = await rows<{ n: number }>(
      "SELECT count(*)::int AS n FROM bidrix.game_events WHERE game_id = $1 AND command_type = 'standings.show' AND result->'round'->>'roundIndex' = '0'",
      [s.id],
    );
    expect(shown[0]?.n).toBe(2);
    const [history] = await rows<{
      payload: { rounds: { bid: number; bidderName: string; result: string }[] };
    }>('SELECT payload FROM bidrix.game_history WHERE game_id = $1', [s.id]);
    const name = (id: string) => s.sides.find((x) => x.id === id)?.name;
    expect(history?.payload.rounds).toHaveLength(2);
    expect(history?.payload.rounds[0]).toMatchObject({ bid: 1, bidderName: name(second), result: 'success' });
    expect(history?.payload.rounds[1]).toMatchObject({ bid: 2, result: 'failure' });
  });

  test('undo after a success books an undo compensation and resets the attempt verdict', async () => {
    const tb = await table(w);
    const side = await toProving(w, tb, 1);
    let s = await tb.state();
    const member = memberOf(s, side);
    await expectOk(tb.player(member, { type: 'proof.submit', text: 'Rot' }));
    s = await tb.state();
    const attempt = s.round?.proving?.attempts[0]?.id ?? '';
    await expectOk(
      tb.host({ type: 'proof.judge', attemptId: attempt, verdict: 'correct', answerId: answerId(s, 'Rot') }),
    );
    s = await tb.state();
    expect(s.round?.outcome?.result).toBe('success');
    expect(s.sides.find((x) => x.id === side)?.score).toBe(1);

    await expectOk(tb.host({ type: 'undo' }));
    s = await tb.state();
    expect(s.phase).toBe('proving');
    expect(s.sides.find((x) => x.id === side)?.score).toBe(0);
    expect(
      await rows(
        'SELECT side_id, delta, reason FROM bidrix.score_transactions WHERE game_id = $1 ORDER BY id',
        [s.id],
      ),
    ).toEqual([
      { side_id: side, delta: 1, reason: 'bid_success' },
      { side_id: side, delta: -1, reason: 'undo' },
    ]);
    await expectLedgerMatches(s);
    expect(
      await rows('SELECT id, verdict, answer_id FROM bidrix.answer_attempts WHERE game_id = $1', [s.id]),
    ).toEqual([{ id: attempt, verdict: 'pending', answer_id: null }]);
  });

  test('an undone host entry leaves no attempt row behind', async () => {
    const tb = await table(w);
    await toProving(w, tb, 2);
    let s = await tb.state();
    await expectOk(tb.host({ type: 'proof.record', text: 'Rot', answerId: answerId(s, 'Rot') }));
    s = await tb.state();
    expect(await rows('SELECT verdict FROM bidrix.answer_attempts WHERE game_id = $1', [s.id])).toEqual([
      { verdict: 'correct' },
    ]);
    await expectOk(tb.host({ type: 'undo' }));
    expect(await rows('SELECT verdict FROM bidrix.answer_attempts WHERE game_id = $1', [s.id])).toEqual([]);
  });

  test('BID_TOO_HIGH never reveals the maximum to the client', async () => {
    const tb = await table(w);
    await toBidding(w, tb);
    const s = await tb.state();
    const member = memberOf(s, s.round?.bidding?.turnSideId ?? '');
    const r = await tb.player(member, { type: 'bid.place', amount: 99 });
    expect(r).toEqual({ ok: false, error: 'BID_TOO_HIGH' });
    expect(JSON.stringify(r)).not.toMatch(/\d/u);
  });

  test('committed events are grouped per command', async () => {
    const tb = await table(w);
    await toBidding(w, tb);
    const s = await tb.state();
    committed.length = 0;
    await expectOk(tb.host({ type: 'bid.place', amount: 1, sideId: s.round?.bidding?.turnSideId ?? '' }));
    const c = committed.at(-1);
    expect(c?.eventGroups).toHaveLength(1);
    expect(c?.eventGroups[0]?.map((e) => e.type)).toContain('bid.placed');
    expect(c?.events).toEqual(c?.eventGroups.flat());
  });
});

describe('commands', () => {
  test('host commands must carry expectedVersion', async () => {
    const tb = await table(w);
    const r = await w.games.execute({
      roomId: tb.roomId,
      actor: { role: 'host' },
      actorRef: w.hostId,
      actionId: randomUUID(),
      command: { type: 'game.start' },
    });
    expect(r).toMatchObject({ ok: false, error: 'INVALID_PAYLOAD' });
  });

  test('concurrent judge books once', async () => {
    const tb = await table(w);
    const side = await toProving(w, tb, 1);
    let s = await tb.state();
    await expectOk(tb.player(memberOf(s, side), { type: 'proof.submit', text: 'Gelb' }));
    s = await tb.state();
    const cmd: Command = {
      type: 'proof.judge',
      attemptId: s.round?.proving?.attempts[0]?.id ?? '',
      verdict: 'correct',
      answerId: answerId(s, 'Gelb'),
      expectedVersion: s.version,
    };
    const run = () =>
      w.games.execute({
        roomId: tb.roomId,
        actor: { role: 'host' },
        actorRef: w.hostId,
        actionId: randomUUID(),
        command: cmd,
      });
    const [a, b] = await Promise.all([run(), run()]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((x) => !x.ok)).toMatchObject({ error: 'STALE_VERSION' });
    expect(await rows('SELECT delta FROM bidrix.score_transactions WHERE game_id = $1', [s.id])).toEqual([
      { delta: 1 },
    ]);
  });

  test('a repeated action id returns the stored result and is recorded once', async () => {
    const tb = await table(w);
    await w.games.startGame(tb.roomId);
    const id = randomUUID();
    const s = await tb.state();
    const exec = (actionId: string, command: Command) =>
      w.games.execute({ roomId: tb.roomId, actor: { role: 'host' }, actorRef: w.hostId, actionId, command });
    const cmd: Command = { type: 'round.intro', expectedVersion: s.version };
    const first = await exec(id, cmd);
    const second = await exec(id, cmd);
    expect(second).toEqual(first);
    expect(
      await rows('SELECT count(*)::int AS n FROM bidrix.game_events WHERE action_id = $1', [id]),
    ).toEqual([{ n: 1 }]);
    const failId = randomUUID();
    const f1 = await exec(failId, { type: 'game.start', expectedVersion: 0 });
    const f2 = await exec(failId, { type: 'game.start', expectedVersion: 0 });
    expect(f1.ok).toBe(false);
    expect(f2).toEqual(f1);
    expect(
      await rows('SELECT count(*)::int AS n FROM bidrix.game_events WHERE action_id = $1', [failId]),
    ).toEqual([{ n: 0 }]);
  });

  test('a rejected command leaves no trace in the database and does not broadcast', async () => {
    const tb = await table(w);
    const before = await tb.state();
    const seen = committed.length;
    const count = async () =>
      rows('SELECT count(*)::int AS n FROM bidrix.game_events WHERE game_id = $1', [before.id]);
    const events = await count();
    const r = await tb.player(tb.players[0] ?? '', { type: 'thinking.done', done: true });
    expect(r).toMatchObject({ ok: false, error: 'INVALID_TRANSITION' });
    expect(committed.length).toBe(seen);
    expect((await tb.state()).version).toBe(before.version);
    expect(await count()).toEqual(events);
  });

  test('retrying an action whose COMMIT was ambiguous re-publishes the current state and re-arms the timer', async () => {
    const tb = await table(w, { bidSeconds: 30 });
    await toBidding(w, tb);
    // Erster Versuch: COMMIT gelingt, aber die Bestätigung samt Broadcast geht verloren (z. B. Verbindungsabbruch).
    const lost = new GameService({ db: t.db.db, now: clock.fn, random: Math.random, log: silentLog });
    const actionId = randomUUID();
    const s = await tb.state();
    const cmd: Command = {
      type: 'bid.place',
      amount: 1,
      sideId: s.round?.bidding?.turnSideId ?? '',
      expectedVersion: s.version,
    };
    const input = {
      roomId: tb.roomId,
      actor: { role: 'host' as const },
      actorRef: w.hostId,
      actionId,
      command: cmd,
    };
    const first = await lost.execute(input);
    expect(first).toMatchObject({ ok: true });
    const current = await tb.state();
    expect(current.timer?.running).toBe(true);

    committed.length = 0;
    const retry = await w.games.execute(input);
    expect(retry).toEqual(first);
    expect(committed).toHaveLength(1);
    expect(committed[0]?.state.version).toBe(current.version);
    expect(committed[0]?.events).toEqual([]);
    expect(committed[0]?.timer).toEqual({
      kind: 'set',
      deadlineAt: current.timer?.deadlineAt,
      version: current.version,
    });
  });
});

describe('batched execution', () => {
  test('simultaneous player commands share one transaction and one broadcast', async () => {
    const tb = await table(w, {}, ['Anna', 'Ben', 'Cem', 'Dua', 'Eli']);
    const before = await tb.state();
    const seen = committed.length;
    const results = await Promise.all(
      tb.players.map((id) => tb.player(id, { type: 'player.ready', ready: true })),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    const versions = results.map((r) => (r.ok ? r.version : -1));
    expect(versions).toEqual(tb.players.map((_, i) => before.version + 1 + i));
    expect(committed.length).toBe(seen + 1);
    const c = committed.at(-1);
    expect(c?.commands.map((x) => x.command.type)).toEqual(tb.players.map(() => 'player.ready'));
    expect(c?.eventGroups).toHaveLength(tb.players.length);
    expect(c?.state.version).toBe(before.version + tb.players.length);
    const after = await tb.state();
    expect(after.players.every((p) => p.ready)).toBe(true);
    const events = await rows<{ version: number; actor_id: string }>(
      'SELECT version, actor_id FROM bidrix.game_events WHERE game_id = $1 AND version > $2 ORDER BY version',
      [before.id, before.version],
    );
    expect(events).toEqual(tb.players.map((id, i) => ({ version: before.version + 1 + i, actor_id: id })));
  });

  test('each command in a batch sees the state of the previous one', async () => {
    const tb = await table(w);
    const s = await tb.state();
    const ready = (id: string, r: boolean) =>
      w.games.execute({
        roomId: tb.roomId,
        actor: { role: 'player', playerId: id },
        actorRef: id,
        actionId: randomUUID(),
        command: { type: 'player.ready', ready: r },
      });
    const [a, b, h] = await Promise.all([
      ready(tb.players[0] ?? '', true),
      ready(tb.players[0] ?? '', false),
      w.games.execute({
        roomId: tb.roomId,
        actor: { role: 'host' },
        actorRef: w.hostId,
        actionId: randomUUID(),
        command: { type: 'game.start', expectedVersion: s.version },
      }),
    ]);
    expect(a).toEqual({ ok: true, version: s.version + 1 });
    expect(b).toEqual({ ok: true, version: s.version + 2 });
    // Der Moderator kannte nur den Stand vor beiden Spieleraktionen.
    expect(h).toMatchObject({ ok: false, error: 'STALE_VERSION' });
    expect((await tb.state()).players.find((p) => p.id === tb.players[0])?.ready).toBe(false);
  });

  test('a repeated action id inside one batch runs once', async () => {
    const tb = await table(w);
    const s = await tb.state();
    const actionId = randomUUID();
    const send = () =>
      w.games.execute({
        roomId: tb.roomId,
        actor: { role: 'player', playerId: tb.players[0] ?? '' },
        actorRef: tb.players[0] ?? '',
        actionId,
        command: { type: 'player.ready', ready: true },
      });
    const [a, b] = await Promise.all([send(), send()]);
    expect(a).toEqual({ ok: true, version: s.version + 1 });
    expect(b).toEqual(a);
    expect((await tb.state()).version).toBe(s.version + 1);
    expect(
      await rows('SELECT count(*)::int AS n FROM bidrix.game_events WHERE action_id = $1', [actionId]),
    ).toEqual([{ n: 1 }]);
  });

  test('commands queued behind the end of a game find no active game', async () => {
    const tb = await table(w, { rounds: 1 });
    await toBidding(w, tb);
    const s = await tb.state();
    const exec = (command: Command) =>
      w.games.execute({
        roomId: tb.roomId,
        actor: { role: 'host' },
        actorRef: w.hostId,
        actionId: randomUUID(),
        command,
      });
    const end = exec({ type: 'game.end', expectedVersion: s.version });
    const late = exec({
      type: 'score.adjust',
      sideId: tb.teams[0] ?? '',
      delta: 1,
      reason: 'x',
      expectedVersion: s.version + 1,
    });
    expect(await end).toMatchObject({ ok: true });
    expect(await late).toEqual({ ok: false, error: 'NOT_FOUND' });
    expect(
      await rows('SELECT count(*)::int AS n FROM bidrix.score_transactions WHERE game_id = $1', [s.id]),
    ).toEqual([{ n: 0 }]);
  });

  test('a state written by someone else is read again although the game is cached', async () => {
    const tb = await table(w);
    const s = await tb.state();
    await tb.player(tb.players[0] ?? '', { type: 'player.ready', ready: true });
    const cached = await w.games.active(tb.roomId);
    const changed = { ...cached?.state, version: s.version + 5, players: [] };
    await t.db.pool.query('UPDATE bidrix.game_sessions SET state = $1, version = $2 WHERE id = $3', [
      JSON.stringify(changed),
      s.version + 5,
      s.id,
    ]);
    const fresh = await w.games.active(tb.roomId);
    expect(fresh?.state.version).toBe(s.version + 5);
    expect(fresh?.state.players).toEqual([]);
  });
});

describe('failure handling', () => {
  test('db failure is not acknowledged', async () => {
    const tb = await table(w);
    const before = (await tb.state()).version;
    const owner = new pg.Client({ connectionString: t.ownerUrl });
    await owner.connect();
    await owner.query('BEGIN');
    await owner.query('LOCK TABLE bidrix.game_events IN ACCESS EXCLUSIVE MODE');
    const slowDb = createDb(t.url, { statementTimeoutMs: 300 });
    const flaky = new GameService({ db: slowDb.db, now: clock.fn, random: Math.random, log: silentLog });
    let notified = 0;
    flaky.onCommit(() => {
      notified++;
    });
    const r = await flaky.execute({
      roomId: tb.roomId,
      actor: { role: 'host' },
      actorRef: w.hostId,
      actionId: randomUUID(),
      command: { type: 'game.start', expectedVersion: before },
    });
    await owner.query('ROLLBACK');
    await owner.end();
    await slowDb.close();
    expect(r).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect(notified).toBe(0);
    expect((await tb.state()).version).toBe(before);
  });

  test('score ledger matches state scores after a random sequence', async () => {
    const tb = await table(w, {}, ['Anna', 'Ben', 'Cem']);
    await w.games.startGame(tb.roomId);
    let seed = 42;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    const before = await tb.state();
    const baseEvents = (
      await rows<{ n: number }>('SELECT count(*)::int AS n FROM bidrix.game_events WHERE game_id = $1', [
        before.id,
      ])
    )[0]?.n;
    let succeeded = 0;
    for (let i = 0; i < 250; i++) {
      const s = await tb.state();
      if (s.phase === 'finished') break;
      const q = s.round ? s.questions[s.round.questionIndex] : undefined;
      const answer = q ? pick(q.answers) : undefined;
      const side = pick(s.sides).id;
      const p = pick(tb.players);
      const pendingId = s.round?.proving?.attempts.find((a) => a.verdict === 'pending')?.id ?? 'none';
      const options: (() => Promise<{ ok: boolean }>)[] = [
        () =>
          tb.host({
            type: pick([
              'round.intro',
              'thinking.start',
              'thinking.end',
              'bidding.close',
              'round.end',
              'reveal.all',
              'standings.show',
              'round.next',
              'round.repeat',
              'undo',
            ] as const),
          }),
        () => tb.host({ type: 'bid.place', amount: pick([1, 2, 3]), sideId: side }),
        () => tb.host({ type: 'bid.pass', sideId: side }),
        () => tb.player(p, { type: 'bid.place', amount: pick([1, 2, 3]) }),
        () => tb.player(p, { type: 'proof.submit', text: answer?.text ?? 'x' }),
        () => tb.host({ type: 'proof.record', text: answer?.text ?? 'x' }),
        () =>
          tb.host({
            type: 'proof.judge',
            attemptId: pendingId,
            verdict: pick(['correct', 'wrong', 'duplicate'] as const),
            ...(answer ? { answerId: answer.id } : {}),
          }),
        () => tb.host({ type: 'proof.strike', delta: pick([1, -1] as const) }),
        () => tb.host({ type: 'proof.end', result: pick(['success', 'failure'] as const) }),
        () => tb.host({ type: 'score.adjust', sideId: side, delta: pick([-2, -1, 1, 3]), reason: 'Bonus' }),
      ];
      if ((await pick(options)()).ok) succeeded++;
    }
    const s = await tb.state();
    await expectLedgerMatches(s);
    const events = await rows<{ n: number }>(
      'SELECT count(*)::int AS n FROM bidrix.game_events WHERE game_id = $1',
      [s.id],
    );
    // Nur ausgeführte Kommandos stehen im Protokoll; abgelehnte ändern nichts und werden nicht gespeichert.
    expect(events[0]?.n).toBe((baseEvents ?? 0) + succeeded);
    expect(succeeded).toBeGreaterThan(20);
    const proving = s.round?.proving;
    if (s.round && proving) {
      const stored = await rows<{ id: string; verdict: string }>(
        'SELECT id, verdict FROM bidrix.answer_attempts WHERE game_id = $1 AND round_index = $2',
        [s.id, s.round.index],
      );
      for (const a of proving.attempts) {
        expect(stored.find((r) => r.id === a.id)).toEqual({ id: a.id, verdict: a.verdict });
      }
    }
  }, 180_000); // bis zu 250 Spielaktionen nacheinander: unter Docker-Last weit über testTimeout

  test('ending a game early writes history and updates the room', async () => {
    const tb = await table(w, { rounds: 1 });
    await toBidding(w, tb);
    expect(await tb.host({ type: 'game.end' })).toMatchObject({ ok: true });
    const s = await tb.state();
    const history = await rows<{
      room_name: string;
      question_set_title: string;
      mode: string;
      payload: unknown;
    }>('SELECT room_name, question_set_title, mode, payload FROM bidrix.game_history WHERE game_id = $1', [
      s.id,
    ]);
    expect(history).toEqual([
      {
        room_name: 'Tisch',
        question_set_title: 'Farben',
        mode: 'teams',
        payload: {
          teamMode: 'teams',
          maxStrikes: 3,
          sides: [
            { name: 'Team 1', color: 'coral', score: 0, members: ['Anna'] },
            { name: 'Team 2', color: 'azure', score: 0, members: ['Ben'] },
          ],
          rounds: [],
        },
      },
    ]);
    const room = await rows<{ status: string }>('SELECT status FROM bidrix.rooms WHERE id = $1', [tb.roomId]);
    expect(room[0]?.status).toBe('finished');
    expect(await w.games.active(tb.roomId)).toBeNull();
  });

  test('ending from standings after one played round counts it in the history', async () => {
    const tb = await table(w, { rounds: 3 });
    await toProving(w, tb, 1);
    await expectOk(tb.host({ type: 'proof.end', result: 'failure' }));
    await expectOk(tb.host({ type: 'standings.show' }));
    expect(await tb.host({ type: 'game.end' })).toMatchObject({ ok: true });
    const s = await tb.state();
    expect(s.roundsPlayed).toBe(1);
    const [history] = await rows<{ rounds: number; payload: { rounds: unknown[] } }>(
      'SELECT rounds, payload FROM bidrix.game_history WHERE game_id = $1',
      [s.id],
    );
    expect(history?.rounds).toBe(1);
    expect(history?.payload.rounds).toHaveLength(1);
  });

  test('ending from round_resolution after the proof counts the scored round in the history', async () => {
    const tb = await table(w, { rounds: 3 });
    await toProving(w, tb, 2);
    await expectOk(tb.host({ type: 'proof.end', result: 'success' }));
    expect(await tb.host({ type: 'game.end' })).toMatchObject({ ok: true });
    const s = await tb.state();
    expect(s.roundsPlayed).toBe(1);
    const [history] = await rows<{
      rounds: number;
      payload: {
        sides: { name: string; score: number }[];
        rounds: { result: string | null; bid: number | null; awards: { name: string; points: number }[] }[];
      };
    }>('SELECT rounds, payload FROM bidrix.game_history WHERE game_id = $1', [s.id]);
    expect(history?.rounds).toBe(1);
    expect(history?.payload.rounds).toHaveLength(1);
    expect(history?.payload.rounds[0]).toMatchObject({ result: 'success', bid: 2 });
    // Die Punkte der Runden in der Historie ergeben den Endstand.
    const total = new Map<string, number>();
    for (const r of history?.payload.rounds ?? [])
      for (const a of r.awards) total.set(a.name, (total.get(a.name) ?? 0) + a.points);
    for (const x of history?.payload.sides ?? []) expect(total.get(x.name) ?? 0, x.name).toBe(x.score);
    expect(history?.payload.sides.some((x) => x.score > 0)).toBe(true);
  });

  test('the game keeps its snapshot when the set is edited later', async () => {
    const tb = await table(w);
    await w.games.startGame(tb.roomId);
    const before = (await tb.state()).questions;
    const host = { id: w.hostId, role: 'moderator' as const };
    await replaceQuestions(t.db.db, host, w.setId, sampleFile().questions.slice(0, 1));
    await publishSet(t.db.db, null, w.setId);
    expect((await tb.state()).questions).toEqual(before);
    await replaceQuestions(t.db.db, host, w.setId, sampleFile().questions);
    await publishSet(t.db.db, null, w.setId);
  });

  test('starting picks up a newer published version while still in the lobby; teams stay', async () => {
    const tb = await table(w);
    const fresh = sampleFile().questions.map((q, i) => (i === 0 ? { ...q, prompt: 'Neue Frage' } : q));
    await replaceQuestions(t.db.db, { id: w.hostId, role: 'moderator' }, w.setId, fresh);
    await publishSet(t.db.db, null, w.setId);
    await w.games.startGame(tb.roomId);
    const s = await tb.state();
    expect(s.questions[0]?.prompt).toBe('Neue Frage');
    expect(s.players).toHaveLength(2);
    expect(s.sides.map((x) => x.id)).toEqual(tb.teams);
    expect(s.players.map((p) => p.sideId)).toEqual(tb.teams);
    await replaceQuestions(t.db.db, { id: w.hostId, role: 'moderator' }, w.setId, sampleFile().questions);
    await publishSet(t.db.db, null, w.setId);
  });
});

describe('timers', () => {
  function scheduler() {
    const pending: { ms: number; fn: () => void }[] = [];
    const timers = new TimerScheduler({
      games: w.games,
      now: clock.fn,
      setTimer: (fn, ms) => {
        const h = { ms, fn };
        pending.push(h);
        return h;
      },
      clearTimer: (h) => {
        const i = pending.indexOf(h as { ms: number; fn: () => void });
        if (i >= 0) pending.splice(i, 1);
      },
      log: silentLog,
    });
    return { timers, pending };
  }

  test('an expired bid timer is executed by the scheduler and passes for the side', async () => {
    const { timers, pending } = scheduler();
    const tb = await table(w, { bidSeconds: 30 });
    await toBidding(w, tb);
    let s = await tb.state();
    await expectOk(tb.host({ type: 'bid.place', amount: 1, sideId: s.round?.bidding?.turnSideId ?? '' }));
    s = await tb.state();
    const passing = s.round?.bidding?.turnSideId;
    timers.apply(tb.roomId, { kind: 'set', deadlineAt: s.timer?.deadlineAt ?? 0, version: s.version });
    expect(pending).toHaveLength(1);
    expect(pending[0]?.ms).toBe(30_000);
    clock.advance(30_000);
    pending[0]?.fn();
    await timers.idle();
    const after = await tb.state();
    expect(after.phase).toBe('proving');
    expect(
      await rows('SELECT side_id, amount, source FROM bidrix.bids WHERE game_id = $1 ORDER BY id', [
        after.id,
      ]),
    ).toEqual([
      { side_id: s.round?.bidding?.highSideId, amount: 1, source: 'host' },
      { side_id: passing, amount: null, source: 'host' },
    ]);
    timers.clearAll();
  });

  test('a stale timer is dropped silently', async () => {
    const fired: unknown[] = [];
    const timers = new TimerScheduler({
      games: w.games,
      now: clock.fn,
      setTimer: (fn) => {
        fired.push(fn);
        return fn;
      },
      clearTimer: () => undefined,
      log: { error: (o: unknown) => fired.push(o) },
    });
    const tb = await table(w, { thinkingSeconds: 60 });
    await toBidding(w, tb);
    timers.apply(tb.roomId, { kind: 'set', deadlineAt: clock.now, version: 1 });
    (fired[0] as () => void)();
    await timers.idle();
    expect(fired).toHaveLength(1);
  });
});

describe('private notes', () => {
  const item = (text: string, used = false) => ({ id: randomUUID(), text, used });
  const notesService = () => new NotesService({ db: t.db.db, games: w.games });

  async function toThinking(tb: Table): Promise<void> {
    await w.games.startGame(tb.roomId);
    await expectOk(tb.host({ type: 'round.intro' }));
    await expectOk(tb.host({ type: 'thinking.start' }));
  }

  test('editable while thinking, only used-toggle while locked, auto-marked on a correct proof', async () => {
    const notes = notesService();
    const tb = await table(w, { lockNotesAfterThinking: true });
    await toThinking(tb);
    const a = item('Rot');
    const b = item('Lila');
    const me = tb.players[0] ?? '';
    expect(await notes.update(tb.roomId, me, [a, b])).toMatchObject({ ok: true });
    expect(await notes.get(tb.roomId, me)).toEqual([a, b]);
    await expectOk(tb.host({ type: 'thinking.end' }));
    expect(await notes.update(tb.roomId, me, [a, { ...b, text: 'Grün' }])).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });
    expect(await notes.update(tb.roomId, me, [a, item('neu')])).toEqual({ ok: false, error: 'NOTES_LOCKED' });
    expect(await notes.update(tb.roomId, me, [a, { ...b, used: true }])).toMatchObject({ ok: true });
    // Die Seite von `me` bietet und beweist.
    let s = await tb.state();
    const mine = s.players.find((p) => p.id === me)?.sideId ?? '';
    if (s.round?.bidding?.turnSideId !== mine) {
      await expectOk(tb.host({ type: 'bid.place', amount: 1, sideId: s.round?.bidding?.turnSideId ?? '' }));
    }
    await expectOk(tb.host({ type: 'bid.award', sideId: mine, amount: 2 }));
    await expectOk(tb.player(me, { type: 'proof.submit', text: 'Rot', noteItemId: a.id }));
    s = await tb.state();
    await expectOk(
      tb.host({
        type: 'proof.judge',
        attemptId: s.round?.proving?.attempts[0]?.id ?? '',
        verdict: 'correct',
        answerId: answerId(s, 'Rot'),
      }),
    );
    expect(await notes.get(tb.roomId, me)).toEqual([
      { ...a, used: true },
      { ...b, used: true },
    ]);
  });

  test('rejects invalid items and more than 200 entries', async () => {
    const notes = notesService();
    const tb = await table(w);
    const me = tb.players[0] ?? '';
    await w.games.startGame(tb.roomId);
    await expectOk(tb.host({ type: 'round.intro' }));
    expect(
      await notes.update(
        tb.roomId,
        me,
        Array.from({ length: 201 }, () => item('x')),
      ),
    ).toMatchObject({ ok: false, error: 'INVALID_PAYLOAD' });
    expect(await notes.update(tb.roomId, me, [{ id: 'nope', text: '', used: false }])).toMatchObject({
      ok: false,
      error: 'INVALID_PAYLOAD',
    });
  });

  test('a new round starts with an empty list', async () => {
    const notes = notesService();
    const tb = await table(w, { rounds: 2 });
    const me = tb.players[0] ?? '';
    await w.games.startGame(tb.roomId);
    await expectOk(tb.host({ type: 'round.intro' }));
    await notes.update(tb.roomId, me, [item('Runde 1')]);
    await expectOk(tb.host({ type: 'round.skip' }));
    expect((await tb.state()).phase).toBe('round_prep');
    expect(await notes.get(tb.roomId, me)).toHaveLength(1);
    await expectOk(tb.host({ type: 'round.intro' }));
    expect(await notes.get(tb.roomId, me)).toEqual([]);
  });

  test('notes are not editable in the lobby or with team-only lists, and are per player', async () => {
    const notes = notesService();
    const tb = await table(w);
    expect(await notes.update(tb.roomId, tb.players[0] ?? '', [item('x')])).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });
    await w.games.startGame(tb.roomId);
    await expectOk(tb.host({ type: 'round.intro' }));
    await notes.update(tb.roomId, tb.players[0] ?? '', [item('geheim')]);
    expect(await notes.get(tb.roomId, tb.players[1] ?? '')).toEqual([]);

    const teamOnly = await table(w, { listMode: 'team_only' });
    await toThinking(teamOnly);
    expect(await notes.update(teamOnly.roomId, teamOnly.players[0] ?? '', [item('x')])).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });
  });

  /** Zählt Ausleihen aus dem Pool während `fn`. */
  async function checkouts<T>(fn: () => Promise<T>): Promise<{ result: T; n: number }> {
    const pool = t.db.pool;
    const orig = pool.connect.bind(pool);
    let n = 0;
    pool.connect = ((...args: unknown[]) => {
      n++;
      return (orig as (...a: unknown[]) => unknown)(...args);
    }) as typeof pool.connect;
    try {
      return { result: await fn(), n };
    } finally {
      pool.connect = orig;
    }
  }

  test('saving and reading notes borrow one pool connection each', async () => {
    const notes = notesService();
    const tb = await table(w, { lockNotesAfterThinking: true });
    const me = tb.players[0] ?? '';
    await toThinking(tb);
    const a = item('Rot');
    const saved = await checkouts(() => notes.update(tb.roomId, me, [a]));
    expect(saved.result).toMatchObject({ ok: true });
    expect(saved.n).toBe(1);
    const read = await checkouts(() => notes.get(tb.roomId, me));
    expect(read.result).toEqual([a]);
    expect(read.n).toBe(1);
    await expectOk(tb.host({ type: 'thinking.end' }));
    // Gesperrt: Umschalten von `used` geht weiterhin mit einer Ausleihe, Textänderungen nicht.
    const toggled = await checkouts(() => notes.update(tb.roomId, me, [{ ...a, used: true }]));
    expect(toggled.result).toMatchObject({ ok: true });
    expect(toggled.n).toBe(1);
    expect(await notes.update(tb.roomId, me, [{ ...a, text: 'Blau' }])).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });
    expect(await notes.get(tb.roomId, me)).toEqual([{ ...a, used: true }]);
  });

  test('a save never trusts a stale in-memory state: a concurrent lock wins', async () => {
    const notes = notesService();
    const tb = await table(w, { lockNotesAfterThinking: true });
    const me = tb.players[0] ?? '';
    await toThinking(tb);
    const a = item('Rot');
    expect(await notes.update(tb.roomId, me, [a])).toMatchObject({ ok: true });
    // Eine andere Transaktion sperrt die Spielzeile und schließt die Bedenkzeit an diesem Prozess vorbei.
    const owner = new pg.Client({ connectionString: t.ownerUrl });
    await owner.connect();
    await owner.query('BEGIN');
    await owner.query(
      "SELECT 1 FROM bidrix.game_sessions WHERE room_id = $1 AND status = 'active' FOR UPDATE",
      [tb.roomId],
    );
    const pending = notes.update(tb.roomId, me, [a, item('Lila')]);
    await new Promise((r) => setTimeout(r, 150));
    await owner.query(
      `UPDATE bidrix.game_sessions SET state = jsonb_set(jsonb_set(state, '{phase}', '"bidding"'),
         '{version}', to_jsonb(version + 1)), version = version + 1
       WHERE room_id = $1 AND status = 'active'`,
      [tb.roomId],
    );
    await owner.query('COMMIT');
    await owner.end();
    expect(await pending).toEqual({ ok: false, error: 'NOTES_LOCKED' });
    expect(await notes.get(tb.roomId, me)).toEqual([a]);
  });

  test('saves of one player keep their order', async () => {
    const notes = notesService();
    const tb = await table(w);
    const me = tb.players[0] ?? '';
    await w.games.startGame(tb.roomId);
    await expectOk(tb.host({ type: 'round.intro' }));
    const lists = Array.from({ length: 8 }, (_, i) => [item(`Stand ${String(i)}`)]);
    const results = await Promise.all(lists.map((l) => notes.update(tb.roomId, me, l)));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await notes.get(tb.roomId, me)).toEqual(lists.at(-1));
  });

  test('simultaneous saves of several players share one statement and stay private', async () => {
    const notes = notesService();
    const tb = await table(w, {}, ['Anna', 'Ben', 'Cem', 'Dora', 'Emil', 'Fay']);
    await w.games.startGame(tb.roomId);
    await expectOk(tb.host({ type: 'round.intro' }));
    const lists = tb.players.map((_, i) => [item(`Liste ${String(i)}`)]);
    const saved = await checkouts(() =>
      Promise.all(tb.players.map((p, i) => notes.update(tb.roomId, p, lists[i]))),
    );
    expect(saved.result.every((r) => r.ok)).toBe(true);
    expect(saved.n).toBeLessThanOrEqual(2);
    for (const [i, p] of tb.players.entries()) expect(await notes.get(tb.roomId, p)).toEqual(lists[i]);
  });
});

describe('leaving a room', () => {
  async function participantRow(id: string) {
    const [p] = await t.db.db.select().from(roomParticipants).where(eq(roomParticipants.id, id));
    if (!p) throw new Error('participant missing');
    return p;
  }

  test('a participant whose removal from the game fails is not marked as gone', async () => {
    const tb = await table(w);
    const id = tb.players[0] ?? '';
    const failing = {
      execute: () => Promise.resolve({ ok: false, error: 'UNAVAILABLE' }),
      onCommit: () => undefined,
    } as unknown as GameService;
    const flaky = new RoomService({
      db: t.db.db,
      config: testConfig(),
      games: failing,
      now: clock.fn,
      random: Math.random,
    });
    await expect(flaky.leave(await participantRow(id))).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect((await participantRow(id)).kickedAt).toBeNull();
    expect((await tb.state()).players.map((p) => p.id)).toContain(id);

    await w.rooms.leave(await participantRow(id));
    expect((await participantRow(id)).kickedAt).not.toBeNull();
    expect((await tb.state()).players.map((p) => p.id)).not.toContain(id);
  });

  test('without an active game leaving still ends the participation', async () => {
    const tb = await table(w);
    const id = tb.players[1] ?? '';
    await t.db.pool.query("UPDATE bidrix.game_sessions SET status = 'aborted' WHERE room_id = $1", [
      tb.roomId,
    ]);
    await w.rooms.leave(await participantRow(id));
    expect((await participantRow(id)).kickedAt).not.toBeNull();
  });
});
