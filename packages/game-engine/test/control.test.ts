import { describe, expect, test } from 'vitest';
import { apply, type ApplyResult, type GameState } from '../src/index.ts';
import {
  answering,
  as,
  BUNDESLAENDER,
  expectError,
  host,
  judge,
  lobby,
  ok,
  step,
  submit,
  sys,
  T0,
} from './helpers.ts';

const scoreOf = (s: GameState, id: string) => s.players.find((p) => p.id === id)?.score;
const thinking = () =>
  step(
    step(step(lobby(), { type: 'game.start' }), { type: 'round.intro' }),
    { type: 'thinking.start' },
    host(T0),
  );

describe('pause and resume', () => {
  test('pause keeps the phase and remaining time, resume continues from there', () => {
    const p = step(thinking(), { type: 'game.pause' }, host(T0 + 40_000));
    expect(p.phase).toBe('paused');
    expect(p.paused?.resumePhase).toBe('thinking');
    expect(p.timer).toMatchObject({ remainingMs: 20_000, running: false });
    const r = apply(p, { type: 'game.resume' }, host(T0 + 100_000));
    expect(r.ok && r.state.phase).toBe('thinking');
    expect(r.ok && r.state.timer?.deadlineAt).toBe(T0 + 120_000);
    expect(r.ok && r.timer).toMatchObject({ kind: 'set', deadlineAt: T0 + 120_000 });
  });

  test('a timer paused before the game pause stays paused after resume', () => {
    let s = step(thinking(), { type: 'timer.pause' }, host(T0 + 10_000));
    s = step(step(s, { type: 'game.pause' }), { type: 'game.resume' }, host(T0 + 90_000));
    expect(s.timer).toMatchObject({ running: false, remainingMs: 50_000 });
  });

  test('no game actions while paused', () => {
    const s = step(answering(), { type: 'game.pause' });
    expectError(
      apply(s, { type: 'answer.submit', text: 'Bayern', noteItemId: null }, as('A')),
      'INVALID_TRANSITION',
    );
    expectError(
      apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 60_000)),
      'INVALID_TRANSITION',
    );
  });

  test('the timer can be adjusted while paused', () => {
    let s = step(thinking(), { type: 'game.pause' }, host(T0 + 40_000));
    s = step(s, { type: 'timer.adjust', deltaMs: 15_000 });
    expect(s.timer?.remainingMs).toBe(35_000);
    expect(s.phase).toBe('paused');
  });

  test('removing the active player while paused stays paused', () => {
    let s = step(answering(), { type: 'game.pause' });
    s = step(s, { type: 'player.remove', playerId: 'A' });
    expect(s.phase).toBe('paused');
    expect(s.round?.activePlayerId).toBe('B');
    expect(s.timer?.running).toBe(false);
  });
});

describe('score.adjust', () => {
  test('books an adjustment delta', () => {
    const r = apply(answering(), { type: 'score.adjust', playerId: 'B', delta: 3, reason: 'Bonus' }, host());
    expect(r.ok && scoreOf(r.state, 'B')).toBe(3);
    expect(r.ok && r.scoreDeltas).toEqual([
      { playerId: 'B', delta: 3, reason: 'adjust', roundIndex: 0, attemptId: null },
    ]);
  });
  test('validates the delta', () => {
    expectError(
      apply(answering(), { type: 'score.adjust', playerId: 'B', delta: 0, reason: '' }, host()),
      'INVALID_PAYLOAD',
    );
    expectError(
      apply(answering(), { type: 'score.adjust', playerId: 'B', delta: 1.5, reason: '' }, host()),
      'INVALID_PAYLOAD',
    );
    expectError(
      apply(answering(), { type: 'score.adjust', playerId: 'B', delta: 1001, reason: '' }, host()),
      'INVALID_PAYLOAD',
    );
    expectError(
      apply(answering(), { type: 'score.adjust', playerId: 'X', delta: 1, reason: '' }, host()),
      'NOT_FOUND',
    );
  });
  test('players cannot adjust scores', () => {
    expectError(
      apply(answering(), { type: 'score.adjust', playerId: 'A', delta: 5, reason: '' }, as('A')),
      'FORBIDDEN',
    );
  });
});

describe('undo', () => {
  test('undo after a correct answer reverts score, reveal and turn', () => {
    const before = submit(answering(), 'A', 'Bayern');
    const s = ok(judge(before, 'correct', 'by'));
    const r = apply(s, { type: 'undo' }, host(T0 + 1000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(scoreOf(r.state, 'A')).toBe(0);
    expect(r.state.round?.reveals).toEqual([]);
    expect(r.state.phase).toBe('answer_submitted');
    expect(r.state.round?.attempts.at(-1)?.verdict).toBe('pending');
    expect(r.scoreDeltas).toEqual([
      { playerId: 'A', delta: -1, reason: 'undo', roundIndex: 0, attemptId: null },
    ]);
    expect(r.state.version).toBe(s.version + 1);
    expect(r.state.players[0]?.stats.correct).toBe(0);
  });

  test('the public undo event names only the command type, never host-only details', () => {
    const s = step(answering(), { type: 'score.adjust', playerId: 'A', delta: 3, reason: 'Schummeln' });
    const r = apply(s, { type: 'undo' }, host(T0 + 1000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const ev = r.events.find((e) => e.type === 'action.undone');
    expect(ev?.data).toEqual({ command: 'score.adjust' });
    expect(JSON.stringify(r.events.filter((e) => e.audience === 'public'))).not.toContain('Schummeln');
  });

  test('two undos revert two actions', () => {
    const base = submit(answering(), 'A', 'Bayern');
    let s = ok(judge(base, 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'x'), 'wrong'));
    s = step(step(s, { type: 'undo' }), { type: 'undo' });
    expect(s.round?.reveals).toEqual([]);
    expect(s.round?.activePlayerId).toBe('A');
    expect(s.phase).toBe('answer_submitted');
  });

  test('undo reverts auto round end', () => {
    let s = answering({}, [{ ...BUNDESLAENDER, answers: BUNDESLAENDER.answers.slice(0, 2) }]);
    s = ok(judge(submit(s, 'A', 'Baden-Württemberg'), 'correct', 'bw'));
    s = ok(judge(submit(s, 'A', 'Bayern'), 'correct', 'by'));
    expect(s.phase).toBe('round_resolution');
    s = step(s, { type: 'undo' });
    expect(s.phase).toBe('answer_submitted');
    expect(s.round?.reveals.map((r) => r.answerId)).toEqual(['bw']);
  });

  test('undo restores a running timer relative to now', () => {
    const s0 = answering();
    let s = step(s0, { type: 'turn.skip' }, host(T0 + 10_000));
    const r = apply(s, { type: 'undo' }, host(T0 + 50_000));
    s = ok(r);
    expect(s.round?.activePlayerId).toBe('A');
    expect(s.timer?.deadlineAt).toBe(T0 + 50_000 + 20_000);
    expect(r.ok && r.timer).toMatchObject({ kind: 'set', deadlineAt: T0 + 70_000 });
  });

  test('cannot undo across a round boundary', () => {
    let s = ok(judge(submit(answering({ rounds: 3 }), 'A', 'Bayern'), 'correct', 'by'));
    s = step(step(s, { type: 'round.end' }), { type: 'standings.show' });
    expect(s.undoStack.map((e) => e.command)).toContain('standings.show');
    s = step(s, { type: 'round.next' });
    expect(s.undoStack).toEqual([]);
    expect(s.phase).toBe('round_prep');
    expect(s.round?.index).toBe(1);
    const r = apply(s, { type: 'undo' }, host());
    expectError(r, 'NOTHING_TO_UNDO');
    // Punkte und Rundenwertung der beendeten Runde bleiben unangetastet.
    expect(scoreOf(s, 'A')).toBe(1);
    expect(s.roundScores).toEqual([{ roundIndex: 0, questionIndex: 0, scores: { A: 1, B: 0, C: 0 } }]);
  });

  test('undo after a manual round end restores the open turn exactly', () => {
    const live = ok(judge(submit(answering({ rounds: 3 }), 'A', 'Bayern'), 'correct', 'by'));
    const ended = step(live, { type: 'round.end' }, host(T0 + 2000));
    expect(ended.phase).toBe('round_resolution');
    expect(ended.round?.endReason).toBe('host');
    const r = apply(ended, { type: 'undo' }, host(T0 + 5000));
    const s = ok(r);
    expect(s.phase).toBe('answering');
    expect(s.round?.endReason).toBeNull();
    expect(s.round?.activePlayerId).toBe('A');
    expect(s.round?.reveals).toEqual(live.round?.reveals);
    expect(s.round?.attempts).toEqual(live.round?.attempts);
    expect(scoreOf(s, 'A')).toBe(1);
    expect(r.ok && r.scoreDeltas).toEqual([]);
    // Der Antworttimer läuft mit der Restzeit vom Rundenende weiter.
    const left = (live.timer?.deadlineAt ?? 0) - (T0 + 2000);
    expect(s.timer).toMatchObject({ kind: 'answer', running: true, deadlineAt: T0 + 5000 + left });
    expect(s.version).toBe(ended.version + 1);
  });

  test('undo keeps players that joined later', () => {
    let s = step(answering(), { type: 'turn.skip' });
    s = step(s, { type: 'player.add', playerId: 'D', name: 'D', avatarSeed: 'd' }, sys());
    s = step(s, { type: 'undo' });
    expect(s.players.map((p) => p.id)).toEqual(['A', 'B', 'C', 'D']);
  });

  test('empty undo stack and players are refused', () => {
    const s = step(lobby(), { type: 'game.start' });
    expectError(apply(s, { type: 'undo' }, host()), 'NOTHING_TO_UNDO');
    expectError(apply(answering(), { type: 'undo' }, as('A')), 'FORBIDDEN');
  });

  test('score deltas always sum to the scores', () => {
    let s = answering({ wrongPenalty: 1 });
    let total = 0;
    const track = (r: ApplyResult) => {
      const st = ok(r);
      if (r.ok) total += r.scoreDeltas.reduce((a, d) => a + d.delta, 0);
      return st;
    };
    s = track(judge(submit(s, 'A', 'Bayern'), 'correct', 'by'));
    s = track(judge(submit(s, 'A', 'x'), 'wrong'));
    s = track(apply(s, { type: 'score.adjust', playerId: 'C', delta: 4, reason: '' }, host()));
    s = track(apply(s, { type: 'undo' }, host()));
    s = track(apply(s, { type: 'undo' }, host()));
    expect(total).toBe(s.players.reduce((a, p) => a + p.score, 0));
  });
});

describe('server-initiated control', () => {
  test('the system may pause a running game (e.g. after a restart)', () => {
    const s = step(answering(), { type: 'game.pause' }, sys());
    expect(s.phase).toBe('paused');
  });

  test('the system may skip the active player (e.g. after a disconnect)', () => {
    const s = step(answering(), { type: 'turn.skip' }, sys());
    expect(s.round?.activePlayerId).not.toBe('A');
  });
});
