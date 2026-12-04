import { describe, expect, test } from 'vitest';
import { apply, computeTurnOrder, nextEligiblePlayer, type GameState } from '../src/index.ts';
import {
  answering,
  as,
  ctx,
  expectError,
  host,
  judge,
  lobby,
  ok,
  seeded,
  step,
  submit,
  sys,
  T0,
} from './helpers.ts';

const active = (s: GameState) => s.round?.activePlayerId;

describe('turn order', () => {
  const started = (over = {}) => step(lobby(['A', 'B', 'C'], over), { type: 'game.start' });

  test('join order uses joinOrder', () => {
    const s = step(started({ turnOrder: 'join' }), { type: 'player.reorder', order: ['C', 'B', 'A'] });
    expect(computeTurnOrder(s, host())).toEqual(['A', 'B', 'C']);
  });
  test('manual order follows the host arrangement', () => {
    const s = step(started({ turnOrder: 'manual' }), { type: 'player.reorder', order: ['C', 'B', 'A'] });
    expect(computeTurnOrder(s, host())).toEqual(['C', 'B', 'A']);
  });
  test('rotate shifts the start player per round', () => {
    const s = started({ turnOrder: 'rotate' });
    expect(computeTurnOrder(s, host())).toEqual(['A', 'B', 'C']);
    const r1 = { ...s, round: s.round && { ...s.round, index: 1 } };
    expect(computeTurnOrder(r1, host())).toEqual(['B', 'C', 'A']);
  });
  test('score order puts the lowest score first, ties by base order', () => {
    const s = started({ turnOrder: 'score' });
    const scored = {
      ...s,
      players: s.players.map((p) => ({ ...p, score: { A: 3, B: 1, C: 1 }[p.id] ?? 0 })),
    };
    expect(computeTurnOrder(scored, host())).toEqual(['B', 'C', 'A']);
  });
  test('random order is deterministic for a seed', () => {
    const s = started({ turnOrder: 'random' });
    const a = computeTurnOrder(s, ctx({ role: 'host' }, T0, seeded(7)));
    const b = computeTurnOrder(s, ctx({ role: 'host' }, T0, seeded(7)));
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual(['A', 'B', 'C']);
  });
  test('sitting-out players are skipped', () => {
    const s = step(started(), { type: 'player.sitOut', playerId: 'B', sittingOut: true });
    expect(computeTurnOrder(s, host())).toEqual(['A', 'C']);
  });
});

describe('turns', () => {
  test('turns.open proposes the first player and turn.start starts the answer timer', () => {
    const s = answering();
    expect(s.phase).toBe('answering');
    expect(active(s)).toBe('A');
    expect(s.timer).toMatchObject({ kind: 'answer', deadlineAt: T0 + 30_000, running: true });
  });

  test('only the active player may submit', () => {
    expectError(
      apply(answering(), { type: 'answer.submit', text: 'Bayern', noteItemId: null }, as('B')),
      'NOT_YOUR_TURN',
    );
  });

  test('submissions must be 1–200 characters', () => {
    const s = answering();
    expectError(
      apply(s, { type: 'answer.submit', text: '   ', noteItemId: null }, as('A')),
      'INVALID_PAYLOAD',
    );
    expectError(
      apply(s, { type: 'answer.submit', text: 'x'.repeat(201), noteItemId: null }, as('A')),
      'INVALID_PAYLOAD',
    );
  });

  test('submit records a pending attempt and stops the timer', () => {
    const s = submit(answering(), 'A', '  Bayern ');
    expect(s.phase).toBe('answer_submitted');
    expect(s.round?.attempts.at(-1)).toMatchObject({
      playerId: 'A',
      text: 'Bayern',
      verdict: 'pending',
      source: 'player',
    });
    expect(s.timer).toBeNull();
  });

  test('the host can record a spoken answer', () => {
    const s = step(answering(), { type: 'answer.record', text: 'Berlin' });
    expect(s.phase).toBe('answer_review');
    expect(s.round?.attempts.at(-1)).toMatchObject({ playerId: 'A', source: 'host', verdict: 'pending' });
  });

  test('answer.assign preselects a solution for judging', () => {
    let s = submit(answering(), 'A', 'Bayren');
    s = step(s, { type: 'answer.assign', answerId: 'by' });
    expect(s.phase).toBe('answer_review');
    s = ok(judge(s, 'correct'));
    expect(s.round?.reveals.map((r) => r.answerId)).toEqual(['by']);
  });

  test('answer.assign rejects unknown answers', () => {
    expectError(
      apply(submit(answering(), 'A', 'x'), { type: 'answer.assign', answerId: 'nope' }, host()),
      'NOT_FOUND',
    );
  });

  test('passing moves to the next player', () => {
    const s = step(answering(), { type: 'answer.pass' }, as('A'));
    expect(active(s)).toBe('B');
    expect(s.round?.failedSinceCorrect).toEqual(['A']);
    expect(s.players[0]?.stats.passes).toBe(1);
  });

  test('turn.switch hands the turn to a chosen player and drops a pending attempt', () => {
    let s = submit(answering(), 'A', 'Bayern');
    s = step(s, { type: 'turn.switch', playerId: 'C' });
    expect(active(s)).toBe('C');
    expect(s.phase).toBe('answering');
    expect(s.round?.attempts).toEqual([]);
  });

  test('turn.skip advances without counting a failure', () => {
    const s = step(answering(), { type: 'turn.skip' });
    expect(active(s)).toBe('B');
    expect(s.round?.failedSinceCorrect).toEqual([]);
  });

  test('timeout with auto behaviour passes the turn', () => {
    const s0 = answering();
    const s = ok(apply(s0, { type: 'timer.expire', expectedVersion: s0.version }, sys(T0 + 30_000)));
    expect(active(s)).toBe('B');
    expect(s.round?.attempts.at(-1)).toMatchObject({ playerId: 'A', verdict: 'timeout' });
  });

  test('timeout with manual behaviour only flags the timer', () => {
    const s0 = answering({ timeoutBehavior: 'manual' });
    const s = ok(apply(s0, { type: 'timer.expire', expectedVersion: s0.version }, sys(T0 + 30_000)));
    expect(active(s)).toBe('A');
    expect(s.timer).toMatchObject({ expired: true, running: false });
  });

  test('removing active player advances turn', () => {
    const s = step(answering(), { type: 'player.remove', playerId: 'A' });
    expect(active(s)).toBe('B');
    expect(nextEligiblePlayer(s, 'C')).toBe('B');
  });

  test('round ends when no eligible player remains', () => {
    let s = step(answering(), { type: 'player.sitOut', playerId: 'B', sittingOut: true });
    s = step(s, { type: 'player.sitOut', playerId: 'C', sittingOut: true });
    s = ok(judge(submit(s, 'A', 'Mallorca'), 'wrong'));
    expect(s.phase).toBe('round_resolution');
    expect(s.round?.endReason).toBe('all_failed');
  });
});
