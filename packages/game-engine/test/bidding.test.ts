import { describe, expect, test } from 'vitest';
import type { GameConfig, Question } from '@bidrix/shared';
import {
  apply,
  projectHost,
  projectPublic,
  type Command,
  type GameState,
  type RoundState,
} from '../src/index.ts';
import { chooseOpener, maxBidFor, nextBidder } from '../src/bidding.ts';
import {
  addPlayer,
  as,
  BUNDESLAENDER,
  createTeam,
  expectError,
  FARBEN,
  host,
  lobby,
  newGame,
  run,
  seeded,
  step,
  sys,
  T0,
  withPlayers,
  type Step,
} from './helpers.ts';

const QS: Question[] = [BUNDESLAENDER, FARBEN];

/** Vom gestarteten Spiel bis in die Bietphase. */
function toBidding(started: GameState, now = T0): GameState {
  const s = run(started, { type: 'round.intro' }, { type: 'thinking.start' });
  return step(s, { type: 'thinking.end' }, host(now));
}

/** Teams T1 (A, C) und T2 (B); Bietphase der ersten Runde. */
function teams(over: Partial<GameConfig> = {}, questions: Question[] = QS, now = T0): GameState {
  return toBidding(step(lobby(['A', 'B', 'C'], over, questions), { type: 'game.start' }), now);
}

/** Einzelmodus mit drei Seiten A, B, C (Position 0, 1, 2); Bietphase der ersten Runde. */
function solo(over: Partial<GameConfig> = {}, questions: Question[] = QS, now = T0): GameState {
  return toBidding(
    step(lobby(['A', 'B', 'C'], { teamMode: 'solo', ...over }, questions), { type: 'game.start' }),
    now,
  );
}

const place = (amount: number, sideId?: string): Command =>
  sideId === undefined ? { type: 'bid.place', amount } : { type: 'bid.place', amount, sideId };
const pass = (sideId?: string): Command =>
  sideId === undefined ? { type: 'bid.pass' } : { type: 'bid.pass', sideId };
const by = (playerId: string, c: Command, now = T0): Step => [c, as(playerId, now)];

function roundOf(s: GameState): RoundState {
  if (!s.round) throw new Error('round expected');
  return s.round;
}

describe('opener', () => {
  test('rotate: round 1 opens with position 0, round 2 with position 1', () => {
    const s1 = teams();
    expect(s1.round?.openerSideId).toBe('T1');
    expect(s1.round?.bidding?.turnSideId).toBe('T1');

    const started = step(lobby(['A', 'B', 'C'], {}, QS), { type: 'game.start' });
    const s2 = toBidding({ ...started, round: null, roundsPlayed: 1 });
    expect(s2.round?.index).toBe(1);
    expect(s2.round?.openerSideId).toBe('T2');
    expect(s2.round?.bidding?.turnSideId).toBe('T2');
  });

  test('rotate wraps around with three sides', () => {
    const s = solo();
    expect(chooseOpener({ ...s, round: { ...roundOf(s), index: 3 } }, sys())).toBe('A');
    expect(chooseOpener({ ...s, round: { ...roundOf(s), index: 5 } }, sys())).toBe('C');
  });

  test('lowest_score: lowest score opens, ties go to the lower position', () => {
    const s = solo({ openerRule: 'lowest_score' });
    expect(s.round?.openerSideId).toBe('A');
    const scored = (scores: Record<string, number>): GameState => ({
      ...s,
      sides: s.sides.map((x) => ({ ...x, score: scores[x.id] ?? 0 })),
    });
    expect(chooseOpener(scored({ A: 5, B: 2, C: 2 }), sys())).toBe('B');
    expect(chooseOpener(scored({ A: 5, B: 4, C: 1 }), sys())).toBe('C');
  });

  test('random: uses ctx.random', () => {
    const s = solo({ openerRule: 'random' });
    const ctxWith = (v: number) => ({ ...sys(), random: () => v });
    expect(chooseOpener(s, ctxWith(0))).toBe('A');
    expect(chooseOpener(s, ctxWith(0.5))).toBe('B');
    expect(chooseOpener(s, ctxWith(0.99))).toBe('C');
    expect(['A', 'B', 'C']).toContain(chooseOpener(s, { ...sys(), random: seeded(7) }));
  });

  test('host: no opener and no bid timer until bidding.setOpener', () => {
    const s = teams({ openerRule: 'host', bidSeconds: 20 });
    expect(chooseOpener(s, sys())).toBeNull();
    expect(s.round?.openerSideId).toBeNull();
    expect(s.round?.bidding?.turnSideId).toBeNull();
    expect(s.timer).toBeNull();
    expectError(apply(s, place(3), as('A')), 'NOT_YOUR_TURN');

    const r = apply(s, { type: 'bidding.setOpener', sideId: 'T2' }, host(T0 + 1000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.round?.openerSideId).toBe('T2');
    expect(r.state.round?.bidding?.turnSideId).toBe('T2');
    expect(r.state.timer).toMatchObject({ kind: 'bid', deadlineAt: T0 + 21_000, running: true });
    expect(r.timer).toEqual({ kind: 'set', deadlineAt: T0 + 21_000, version: r.state.version });
    expect(r.state.undoStack.at(-1)?.command).toBe('bidding.setOpener');
  });

  test('bidding.setOpener: only host, side of the round, only before the opening bid', () => {
    const s = teams({ openerRule: 'host' });
    expectError(apply(s, { type: 'bidding.setOpener', sideId: 'T1' }, as('A')), 'FORBIDDEN');
    expectError(apply(s, { type: 'bidding.setOpener', sideId: 'XX' }, host()), 'NOT_ON_SIDE');
    const opened = run(s, { type: 'bidding.setOpener', sideId: 'T1' }, by('A', place(3)));
    expectError(apply(opened, { type: 'bidding.setOpener', sideId: 'T2' }, host()), 'INVALID_TRANSITION');
  });
});

describe('bid validation', () => {
  test('the opener must bid: bid.pass without a high bid → MUST_OPEN', () => {
    const s = teams();
    expectError(apply(s, pass(), as('A')), 'MUST_OPEN');
    expectError(apply(s, pass('T1'), host()), 'MUST_OPEN');
  });

  test('amount < minBid → BID_TOO_LOW', () => {
    expectError(apply(teams({ minBid: 3 }), place(2), as('A')), 'BID_TOO_LOW');
  });

  test('amount ≤ highBid → BID_TOO_LOW', () => {
    const s = run(teams(), by('A', place(5)));
    expectError(apply(s, place(5), as('B')), 'BID_TOO_LOW');
    expectError(apply(s, place(4), as('B')), 'BID_TOO_LOW');
  });

  test('(amount − highBid) < bidIncrement → BID_STEP', () => {
    const s = run(teams({ bidIncrement: 3 }), by('A', place(5)));
    expectError(apply(s, place(7), as('B')), 'BID_STEP');
    expect(step(s, place(8), as('B')).round?.bidding?.highBid).toBe(8);
  });

  test('amount > answers.length with maxBid answer_count → BID_TOO_HIGH', () => {
    expectError(apply(teams(), place(17), as('A')), 'BID_TOO_HIGH');
    expect(maxBidFor(teams())).toBe(16);
  });

  test('maxBid unlimited: no upper bound except the schema cap of 1000', () => {
    const s = teams({ maxBid: 'unlimited' });
    expect(maxBidFor(s)).toBeNull();
    expect(step(s, place(1000), as('A')).round?.bidding?.highBid).toBe(1000);
    expectError(apply(s, place(1001), as('A')), 'INVALID_PAYLOAD');
  });

  test('a player of another side → NOT_YOUR_TURN; a player without a side → NOT_ON_SIDE', () => {
    const s = teams();
    expectError(apply(s, place(3), as('B')), 'NOT_YOUR_TURN');
    expectError(apply(s, pass(), as('B')), 'NOT_YOUR_TURN');
    const late = step(s, addPlayer('Z'), sys());
    expectError(apply(late, place(3), as('Z')), 'NOT_ON_SIDE');
    expectError(apply(late, pass(), as('Z')), 'NOT_ON_SIDE');
  });

  test('host must name the side whose turn it is; players must not name a side', () => {
    const s = teams();
    expectError(apply(s, place(3), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, place(3, 'T2'), host()), 'NOT_YOUR_TURN');
    expectError(apply(s, place(3, 'T1'), as('A')), 'INVALID_PAYLOAD');
    const after = run(s, by('A', place(3)));
    expectError(apply(after, pass(), host()), 'INVALID_PAYLOAD');
    expectError(apply(after, pass('T2'), as('B')), 'INVALID_PAYLOAD');
  });

  test('a teammate of the side whose turn it is may bid', () => {
    const s = step(teams(), place(4), as('C'));
    expect(s.round?.bidding?.history).toEqual([
      { sideId: 'T1', amount: 4, source: 'player', playerId: 'C', at: T0 },
    ]);
  });
});

describe('bidding flow', () => {
  test('2 sides: A 10, B passes → proving for A with target 10', () => {
    const r = apply(run(teams(), by('A', place(10))), pass(), as('B', T0 + 500));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = r.state;
    expect(s.phase).toBe('proving');
    expect(s.round?.proving).toEqual({
      sideId: 'T1',
      target: 10,
      correct: 0,
      strikes: 0,
      attempts: [],
      lastJudgedAttemptId: null,
    });
    expect(s.round?.bidding).toMatchObject({
      highBid: 10,
      highSideId: 'T1',
      passed: ['T2'],
      turnSideId: null,
    });
    expect(s.timer).toBeNull();
    expect(r.events.filter((e) => e.audience === 'public').map((e) => e.type)).toContain('bid.passed');
    expect(r.events.find((e) => e.type === 'bid.passed')?.data).toMatchObject({ sideId: 'T2', amount: null });
  });

  test('3 sides: A 5, B 6, C passes, A 8, B passes → proving A/8 (C stays out)', () => {
    let s = solo();
    s = step(s, place(5), as('A'));
    expect(s.round?.bidding?.turnSideId).toBe('B');
    s = step(s, place(6), as('B'));
    expect(s.round?.bidding?.turnSideId).toBe('C');
    s = step(s, pass(), as('C'));
    expect(s.round?.bidding?.turnSideId).toBe('A');
    s = step(s, place(8), as('A'));
    expect(s.round?.bidding?.turnSideId).toBe('B');
    expectError(apply(s, place(9), as('C')), 'NOT_YOUR_TURN');
    s = step(s, pass(), as('B'));
    expect(s.phase).toBe('proving');
    expect(s.round?.proving).toMatchObject({ sideId: 'A', target: 8 });
    expect(s.round?.bidding?.passed).toEqual(['C', 'B']);
    expect(s.round?.bidding?.history.map((b) => [b.sideId, b.amount])).toEqual([
      ['A', 5],
      ['B', 6],
      ['C', null],
      ['A', 8],
      ['B', null],
    ]);
  });

  test('nextBidder: next non-passed side in position order, cyclic, never the high bidder', () => {
    const s = step(solo(), place(5), as('A'));
    expect(nextBidder(s)).toBe('C');
    const b = roundOf(s).bidding;
    if (!b) throw new Error('bidding expected');
    const at = (turnSideId: string, passed: string[], highSideId: string) => ({
      ...s,
      round: { ...roundOf(s), bidding: { ...b, turnSideId, passed, highSideId } },
    });
    expect(nextBidder(at('C', [], 'B'))).toBe('A');
    expect(nextBidder(at('A', ['B'], 'A'))).toBe('C');
    expect(nextBidder(at('B', ['C', 'B'], 'A'))).toBeNull();
  });

  test('a bid at the maximum goes straight to proving', () => {
    const s = step(teams({}, [FARBEN, BUNDESLAENDER]), place(3), as('A'));
    expect(s.phase).toBe('proving');
    expect(s.round?.proving).toMatchObject({ sideId: 'T1', target: 3 });
  });

  test('entering proving starts the proof timer when proofSeconds is set', () => {
    const s = step(teams({ proofSeconds: 60 }, [FARBEN, BUNDESLAENDER]), place(3), as('A', T0 + 100));
    expect(s.timer).toMatchObject({ kind: 'proof', durationMs: 60_000, deadlineAt: T0 + 60_100 });
  });

  test('bid.award sets side and amount directly; history records source host and award flag', () => {
    const s = run(teams(), by('A', place(4)));
    const r = apply(s, { type: 'bid.award', sideId: 'T2', amount: 7 }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('proving');
    expect(r.state.round?.proving).toMatchObject({ sideId: 'T2', target: 7 });
    expect(r.state.round?.bidding?.history.at(-1)).toEqual({
      sideId: 'T2',
      amount: 7,
      source: 'host',
      playerId: null,
      at: T0,
      award: true,
    });
    expect(projectPublic(r.state).bidding?.history.at(-1)).toMatchObject({ award: true, amount: 7 });
    expect(r.events.find((e) => e.type === 'bid.awarded')).toMatchObject({
      audience: 'public',
      data: { sideId: 'T2', amount: 7 },
    });
  });

  test('bid.award validates amount and side; minBid does not apply (host override)', () => {
    const s = teams({ minBid: 2 });
    expect(step(s, { type: 'bid.award', sideId: 'T1', amount: 1 }).round?.proving).toMatchObject({
      target: 1,
    });
    expectError(apply(s, { type: 'bid.award', sideId: 'T1', amount: 17 }, host()), 'BID_TOO_HIGH');
    expectError(apply(s, { type: 'bid.award', sideId: 'XX', amount: 5 }, host()), 'NOT_ON_SIDE');
    expectError(apply(s, { type: 'bid.award', sideId: 'T1', amount: 5 }, as('A')), 'FORBIDDEN');
  });

  test('bidding.close awards the current high bid; not possible without one', () => {
    let s = solo();
    expectError(apply(s, { type: 'bidding.close' }, host()), 'INVALID_TRANSITION');
    s = run(s, by('A', place(5)), by('B', place(6)));
    const r = apply(s, { type: 'bidding.close' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('proving');
    expect(r.state.round?.proving).toMatchObject({ sideId: 'B', target: 6 });
    expect(r.events.find((e) => e.type === 'bidding.closed')?.data).toEqual({ sideId: 'B', amount: 6 });
  });

  test('bid.place emits a public bid.placed event', () => {
    const r = apply(teams(), place(4), as('A'));
    expect(r.ok && r.events.find((e) => e.type === 'bid.placed')).toMatchObject({
      audience: 'public',
      data: { sideId: 'T1', amount: 4 },
    });
  });

  test('undo snapshot after a bid restores the previous high bid and turn', () => {
    const before = run(teams(), by('A', place(4)));
    const after = step(before, place(6), as('B'));
    const entry = after.undoStack.at(-1);
    expect(entry?.command).toBe('bid.place');
    expect(entry?.state.round?.bidding).toEqual(before.round?.bidding);
    expect(entry?.state.round?.bidding).toMatchObject({ highBid: 4, highSideId: 'T1', turnSideId: 'T2' });
    expect(after.round?.bidding).toMatchObject({ highBid: 6, highSideId: 'T2', turnSideId: 'T1' });
  });
});

describe('bid timer', () => {
  const expire = (s: GameState, now: number) =>
    apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(now));

  test('each new turn restarts the bid timer for the next bidder', () => {
    let s = teams({ bidSeconds: 20 });
    expect(s.timer).toMatchObject({ kind: 'bid', deadlineAt: T0 + 20_000 });
    s = step(s, place(3), as('A', T0 + 5000));
    expect(s.timer).toMatchObject({ kind: 'bid', deadlineAt: T0 + 25_000, running: true, expired: false });
  });

  test('timeout with bidTimeoutBehavior pass → the side on turn passes', () => {
    let s = solo({ bidSeconds: 10 });
    s = step(s, place(3), as('A', T0 + 1000));
    const r = expire(s, T0 + 11_000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.round?.bidding).toMatchObject({ passed: ['B'], turnSideId: 'C' });
    expect(r.state.round?.bidding?.history.at(-1)).toMatchObject({
      sideId: 'B',
      amount: null,
      playerId: null,
      timeout: true,
    });
    expect(r.state.timer).toMatchObject({ kind: 'bid', deadlineAt: T0 + 21_000, running: true });
    expect(r.events.find((e) => e.type === 'bid.passed')?.data).toMatchObject({ sideId: 'B', amount: null });
  });

  test('a host pass carries no timeout flag; the flag reaches the public projection', () => {
    let s = solo({ bidSeconds: 10 });
    s = step(s, place(3), as('A', T0 + 1000));
    const hostPass = step(s, { type: 'bid.pass', sideId: 'B' }, host());
    expect(hostPass.round?.bidding?.history.at(-1)).not.toHaveProperty('timeout');
    const r = expire(s, T0 + 11_000);
    if (!r.ok) throw new Error('expire');
    expect(projectPublic(r.state).bidding?.history.at(-1)).toMatchObject({ amount: null, timeout: true });
    expect(projectHost(r.state).round?.bidding?.history.at(-1)).toMatchObject({ timeout: true });
  });

  test('timeout on the opening bid only marks the timer expired; the host decides', () => {
    const s = teams({ bidSeconds: 10 });
    const r = expire(s, T0 + 10_000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('bidding');
    expect(r.state.timer).toMatchObject({ kind: 'bid', expired: true, running: false });
    expect(r.state.round?.bidding).toMatchObject({ turnSideId: 'T1', passed: [], history: [] });
    expect(step(r.state, place(2, 'T1'), host()).round?.bidding?.highBid).toBe(2);
  });

  test('timeout with bidTimeoutBehavior manual → no automatic pass', () => {
    const s = step(teams({ bidSeconds: 10, bidTimeoutBehavior: 'manual' }), place(3), as('A'));
    const r = expire(s, T0 + 10_000);
    expect(r.ok && r.state.round?.bidding).toMatchObject({ passed: [], turnSideId: 'T2' });
    expect(r.ok && r.state.timer).toMatchObject({ expired: true });
  });
});

describe('sides without members or devices', () => {
  /** Teams T1 (A), T2 (B) und das leere Team T3; Bietphase der ersten Runde. */
  function withEmptyTeam(over: Partial<GameConfig> = {}): GameState {
    let s = withPlayers(newGame(over, QS), ['A', 'B']);
    s = run(
      s,
      createTeam('T1', 'Rot', 'coral'),
      createTeam('T2', 'Blau', 'azure'),
      createTeam('T3', 'Leer', 'lime'),
      { type: 'team.assign', playerId: 'A', teamId: 'T1' },
      { type: 'team.assign', playerId: 'B', teamId: 'T2' },
      { type: 'game.start' },
    );
    return toBidding(s);
  }

  test('an empty side still gets its turn; the host bids for it, the bid timer passes for it', () => {
    let s = withEmptyTeam({ bidSeconds: 10 });
    expect(s.round?.sideIds).toEqual(['T1', 'T2', 'T3']);
    s = run(s, by('A', place(2)), by('B', place(3)));
    expect(s.round?.bidding?.turnSideId).toBe('T3');
    const r = apply(s, place(4, 'T3'), host(T0 + 100));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.round?.bidding?.history.at(-1)).toEqual({
      sideId: 'T3',
      amount: 4,
      source: 'host',
      playerId: null,
      at: T0 + 100,
    });
    s = run(r.state, by('A', place(5)), by('B', pass()));
    expect(s.round?.bidding?.turnSideId).toBe('T3');
    const t = apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 10_000));
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    expect(t.state.phase).toBe('proving');
    expect(t.state.round?.proving).toMatchObject({ sideId: 'T1', target: 5 });
    expect(t.state.round?.bidding?.passed).toEqual(['T2', 'T3']);
  });

  test('host-managed guest players bid via the host in solo mode', () => {
    let s = withPlayers(newGame({ teamMode: 'solo' }, QS), ['A']);
    s = run(s, addPlayer('G', true), { type: 'game.start' });
    s = toBidding(s);
    s = step(s, place(2), as('A'));
    s = step(s, pass('G'), host());
    expect(s.phase).toBe('proving');
    expect(s.round?.proving).toMatchObject({ sideId: 'A', target: 2 });
  });
});
