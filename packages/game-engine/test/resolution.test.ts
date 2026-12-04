import { describe, expect, test } from 'vitest';
import { apply, computeResults, projectPlayer, projectPublic, type GameState } from '../src/index.ts';
import {
  answering,
  BUNDESLAENDER,
  expectError,
  FARBEN,
  host,
  judge,
  ok,
  step,
  submit,
  TOP5_LAENDER,
} from './helpers.ts';
import type { Question } from '@bidrix/shared';

const scoreOf = (s: GameState, id: string) => s.players.find((p) => p.id === id)?.score;

/** Runde 1: A=1, B=1, C=0, danach Runde beendet (alle gescheitert). */
function tiedRound(over = {}, questions: Question[] = [BUNDESLAENDER, FARBEN]): GameState {
  let s = answering({ rounds: 1, ...over }, questions);
  s = ok(judge(submit(s, 'A', 'Bayern'), 'correct', 'by'));
  s = ok(judge(submit(s, 'A', 'x'), 'wrong'));
  s = ok(judge(submit(s, 'B', 'Berlin'), 'correct', 'be'));
  s = ok(judge(submit(s, 'B', 'x'), 'wrong'));
  s = ok(judge(submit(s, 'C', 'x'), 'wrong'));
  s = ok(judge(submit(s, 'A', 'x'), 'wrong'));
  expect(s.phase).toBe('round_resolution');
  return s;
}

function playToStandings(s: GameState): GameState {
  let t = s;
  if (t.phase !== 'round_resolution') t = step(t, { type: 'round.end' });
  return step(t, { type: 'standings.show' });
}

describe('resolution', () => {
  test('reveal.one reveals without a finder and without points', () => {
    const s0 = step(answering(), { type: 'round.end' });
    expect(s0.round?.endReason).toBe('host');
    const s = step(s0, { type: 'reveal.one', answerId: 'hb' });
    expect(s.round?.reveals).toEqual([
      { answerId: 'hb', byPlayerId: null, points: 0, at: expect.any(Number) as number },
    ]);
    expect(s.players.every((p) => p.score === 0)).toBe(true);
    expectError(apply(s, { type: 'reveal.one', answerId: 'hb' }, host()), 'ALREADY_REVEALED');
    expectError(apply(s, { type: 'reveal.one', answerId: 'zz' }, host()), 'NOT_FOUND');
  });

  test('reveal.all reveals every remaining answer', () => {
    let s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    s = step(step(s, { type: 'round.end' }), { type: 'reveal.all' });
    expect(s.round?.reveals).toHaveLength(16);
    expect(s.round?.reveals.filter((r) => r.byPlayerId === 'A')).toHaveLength(1);
  });

  test('standings.show records the round scores', () => {
    const s = playToStandings(tiedRound());
    expect(s.phase).toBe('standings');
    expect(s.roundScores).toEqual([{ roundIndex: 0, questionIndex: 0, scores: { A: 1, B: 1, C: 0 } }]);
  });

  test('round.next starts the next question until the configured rounds are played', () => {
    let s = playToStandings(answering({ rounds: 2 }));
    s = step(s, { type: 'round.next' });
    expect(s.phase).toBe('round_prep');
    expect(s.round).toMatchObject({ index: 1, questionIndex: 1 });
    expect(s.roundsPlayed).toBe(1);
    for (const c of ['round.intro', 'thinking.start', 'thinking.end', 'turns.open'] as const)
      s = step(s, { type: c });
    s = step(playToStandings(step(s, { type: 'turn.start', playerId: 'B' })), { type: 'round.next' });
    expect(s.phase).toBe('finished');
    expect(s.roundsPlayed).toBe(2);
  });

  test('skipped questions do not count as played rounds', () => {
    let s = answering({ rounds: 2 }, [BUNDESLAENDER, FARBEN, TOP5_LAENDER]);
    s = step(playToStandings(s), { type: 'round.next' });
    s = step(s, { type: 'round.skip' });
    expect(s.round?.questionIndex).toBe(2);
    expect(s.phase).toBe('round_prep');
  });

  test('round.repeat removes the round points and restarts the same question', () => {
    let s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'Berlin'), 'correct', 'be'));
    s = step(s, { type: 'round.end' });
    const r = apply(s, { type: 'round.repeat' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.scoreDeltas).toEqual([
      { playerId: 'A', delta: -2, reason: 'round_repeat', roundIndex: 0, attemptId: null },
    ]);
    expect(scoreOf(r.state, 'A')).toBe(0);
    expect(r.state.players[0]?.stats.correct).toBe(0);
    expect(r.state.phase).toBe('round_prep');
    expect(r.state.round).toMatchObject({ index: 0, questionIndex: 0, reveals: [], attempts: [] });
  });

  test('round.repeat counts the repetition in the views so clients can start a fresh list', () => {
    let s = step(ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by')), { type: 'round.end' });
    expect(projectPlayer(s, 'A').roundRepeat).toBe(0);
    s = step(s, { type: 'round.repeat' });
    expect(projectPlayer(s, 'A')).toMatchObject({ roundNumber: 1, roundRepeat: 1 });
    expect(projectPublic(s).roundRepeat).toBe(1);
    s = step(step(s, { type: 'round.intro' }), { type: 'round.end' });
    s = step(s, { type: 'round.repeat' });
    expect(projectPublic(s).roundRepeat).toBe(2);
  });

  test('round.repeat after standings also drops the recorded round score', () => {
    const s = step(playToStandings(tiedRound()), { type: 'round.repeat' });
    expect(s.roundScores).toEqual([]);
    expect(s.players.map((p) => p.score)).toEqual([0, 0, 0]);
  });

  test('tiebreak_round adds a sudden-death round for the tied leaders', () => {
    const s = step(playToStandings(tiedRound({ tieBreak: 'tiebreak_round' })), { type: 'round.next' });
    expect(s.phase).toBe('round_prep');
    expect(s.round).toMatchObject({ tiebreak: true, questionIndex: 1 });
    expect(s.tiebreakPlayerIds).toEqual(['A', 'B']);
  });

  test('without a reserve question the tie is shared', () => {
    const s = step(playToStandings(tiedRound({ tieBreak: 'tiebreak_round' }, [BUNDESLAENDER])), {
      type: 'round.next',
    });
    expect(s.phase).toBe('finished');
    expect(computeResults(s).winners).toEqual(['A', 'B']);
  });

  test('game.end finishes immediately and keeps the points', () => {
    const s = step(ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by')), { type: 'game.end' });
    expect(s.phase).toBe('finished');
    expect(scoreOf(s, 'A')).toBe(1);
    expect(s.undoStack).toEqual([]);
    expect(computeResults(s).ranking[0]?.perRound).toEqual([1]);
  });

  test('game.abort marks the game as aborted', () => {
    const s = step(answering(), { type: 'game.abort' });
    expect(s.phase).toBe('aborted');
    expect(s.timer).toBeNull();
    expectError(apply(s, { type: 'game.start' }, host()), 'INVALID_TRANSITION');
  });
});
