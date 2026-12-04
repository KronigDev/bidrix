import { describe, expect, test } from 'vitest';
import { apply, type GameState } from '../src/index.ts';
import { answering, BUNDESLAENDER, expectError, host, judge, ok, submit, T0 } from './helpers.ts';

const scoreOf = (s: GameState, id: string) => s.players.find((p) => p.id === id)?.score;

describe('judging in classic mode', () => {
  test('a correct answer reveals it, scores and keeps the player active with a fresh timer', () => {
    const r = judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by', T0 + 5000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = r.state;
    expect(scoreOf(s, 'A')).toBe(1);
    expect(s.round?.reveals).toEqual([{ answerId: 'by', byPlayerId: 'A', points: 1, at: T0 + 5000 }]);
    expect(s.round?.activePlayerId).toBe('A');
    expect(s.phase).toBe('answering');
    expect(s.timer?.deadlineAt).toBe(T0 + 35_000);
    expect(r.scoreDeltas).toEqual([
      { playerId: 'A', delta: 1, reason: 'correct', roundIndex: 0, attemptId: s.round?.attempts[0]?.id },
    ]);
  });

  test('a wrong answer passes the turn and is remembered as a failure', () => {
    let s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'Mallorca'), 'wrong'));
    expect(s.round?.activePlayerId).toBe('B');
    expect(s.round?.failedSinceCorrect).toEqual(['A']);
    expect(s.players[0]?.stats).toMatchObject({ correct: 1, wrong: 1 });
  });

  test('wrongPenalty books negative points', () => {
    const r = judge(submit(answering({ wrongPenalty: 2 }), 'A', 'Mallorca'), 'wrong');
    expect(r.ok && scoreOf(r.state, 'A')).toBe(-2);
    expect(r.ok && r.scoreDeltas[0]).toMatchObject({ delta: -2, reason: 'penalty' });
  });

  test('maxWrongPerTurn allows extra attempts', () => {
    const s = ok(judge(submit(answering({ maxWrongPerTurn: 2 }), 'A', 'Mallorca'), 'wrong'));
    expect(s.round?.activePlayerId).toBe('A');
    const t = ok(judge(submit(s, 'A', 'Elsass'), 'wrong'));
    expect(t.round?.activePlayerId).toBe('B');
  });

  test('duplicates score nothing and pass the turn by default', () => {
    let s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'Bayern'), 'duplicate', 'by'));
    expect(scoreOf(s, 'A')).toBe(1);
    expect(s.round?.activePlayerId).toBe('B');
    expect(s.round?.attempts.at(-1)?.verdict).toBe('duplicate');
  });

  test('duplicateBehavior retry keeps the player', () => {
    let s = ok(judge(submit(answering({ duplicateBehavior: 'retry' }), 'A', 'Bayern'), 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'Bayern'), 'duplicate', 'by'));
    expect(s.round?.activePlayerId).toBe('A');
  });

  test('a duplicate needs an answer that is already revealed', () => {
    const s = submit(answering(), 'A', 'Bayern');
    const r = judge(s, 'duplicate', 'by');
    expectError(r, 'NOT_REVEALED');
    expect(s.round?.attempts.at(-1)?.verdict).toBe('pending');
    expect(s.players[0]?.stats.duplicates).toBe(0);
  });

  test('a duplicate without any answer is refused', () => {
    const s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    expectError(judge(submit(s, 'A', 'Bayern'), 'duplicate', null), 'INVALID_PAYLOAD');
  });

  test('a duplicate may use the assigned answer when it is revealed', () => {
    let s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    s = submit(s, 'A', 'Freistaat');
    s = ok(apply(s, { type: 'answer.assign', answerId: 'by' }, host()));
    s = ok(judge(s, 'duplicate', null));
    expect(s.round?.attempts.at(-1)).toMatchObject({ verdict: 'duplicate', answerId: 'by', points: 0 });
  });

  test('a correct verdict on a revealed answer is refused', () => {
    const s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    expectError(judge(submit(s, 'A', 'Bayern'), 'correct', 'by'), 'ALREADY_REVEALED');
  });

  test('a correct verdict needs an answer', () => {
    expectError(judge(submit(answering(), 'A', 'Bayern'), 'correct', null), 'INVALID_PAYLOAD');
  });

  test('rejects stale judge', () => {
    const s = submit(answering(), 'A', 'Bayern');
    const first = apply(
      s,
      { type: 'answer.judge', verdict: 'correct', answerId: 'by', expectedVersion: s.version },
      host(),
    );
    const s2 = ok(first);
    expect(s2.version).toBe(s.version + 1);
    const second = apply(
      s2,
      { type: 'answer.judge', verdict: 'correct', answerId: 'by', expectedVersion: s.version },
      host(),
    );
    expectError(second, 'STALE_VERSION');
    expect(scoreOf(s2, 'A')).toBe(1);
    expect(first.ok && first.scoreDeltas).toHaveLength(1);
    expect(s2.round?.reveals.map((r) => r.answerId)).toEqual(['by']);
  });

  test('a stale judge never lands on the next attempt', () => {
    const s = submit(answering(), 'A', 'Bayern');
    const stale = s.version;
    // Erstes Urteil kommt durch, danach reicht A sofort die nächste Antwort ein.
    let s2 = ok(judge(s, 'correct', 'by'));
    s2 = submit(s2, 'A', 'Berlin');
    const pending = s2.round?.attempts.at(-1);
    expect(pending).toMatchObject({ verdict: 'pending', text: 'Berlin' });
    // Ein zweiter Klick aus dem alten Stand („falsch“) darf den neuen Versuch nicht treffen.
    const r = apply(
      s2,
      { type: 'answer.judge', verdict: 'wrong', answerId: null, expectedVersion: stale },
      host(),
    );
    expectError(r, 'STALE_VERSION');
    expect(s2.round?.attempts.at(-1)).toEqual(pending);
    expect(s2.phase).toBe('answer_submitted');
    expect(s2.players.find((p) => p.id === 'A')?.stats).toMatchObject({ correct: 1, wrong: 0 });
  });

  test('judge without a pending attempt is refused', () => {
    expectError(
      apply(answering(), { type: 'answer.judge', verdict: 'wrong', answerId: null }, host()),
      'INVALID_TRANSITION',
    );
  });
});

describe('round end', () => {
  test('everyone failing since the last correct answer ends the round', () => {
    let s = ok(judge(submit(answering(), 'A', 'x'), 'wrong'));
    s = ok(judge(submit(s, 'B', 'y'), 'wrong'));
    expect(s.phase).toBe('answering');
    s = ok(judge(submit(s, 'C', 'z'), 'wrong'));
    expect(s.phase).toBe('round_resolution');
    expect(s.round?.endReason).toBe('all_failed');
    expect(s.timer).toBeNull();
  });

  test('a correct answer resets the failure streak', () => {
    let s = ok(judge(submit(answering(), 'A', 'x'), 'wrong'));
    s = ok(judge(submit(s, 'B', 'Bayern'), 'correct', 'by'));
    expect(s.round?.failedSinceCorrect).toEqual([]);
  });

  test('finding every answer ends the round', () => {
    let s = answering();
    for (const a of BUNDESLAENDER.answers) s = ok(judge(submit(s, 'A', a.text), 'correct', a.id));
    expect(s.phase).toBe('round_resolution');
    expect(s.round?.endReason).toBe('all_found');
    expect(scoreOf(s, 'A')).toBe(16);
  });

  test('maxAttemptsPerRound ends the round', () => {
    let s = ok(judge(submit(answering({ maxAttemptsPerRound: 2 }), 'A', 'Bayern'), 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'Berlin'), 'correct', 'be'));
    expect(s.round?.endReason).toBe('attempt_limit');
  });
});
