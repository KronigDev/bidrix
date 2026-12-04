import { describe, expect, test } from 'vitest';
import type { GameState } from '../src/index.ts';
import { answering, BUNDESLAENDER, judge, ok, submit, TOP5_LAENDER } from './helpers.ts';

const scoreOf = (s: GameState, id: string) => s.players.find((p) => p.id === id)?.score;

describe('modes', () => {
  test('round_robin passes the turn after a correct answer', () => {
    const s = ok(judge(submit(answering({ mode: 'round_robin' }), 'A', 'Bayern'), 'correct', 'by'));
    expect(s.round?.activePlayerId).toBe('B');
    expect(scoreOf(s, 'A')).toBe(1);
  });

  test('classic uses per-answer points when set', () => {
    const q = {
      ...BUNDESLAENDER,
      answers: BUNDESLAENDER.answers.map((a) => (a.id === 'by' ? { ...a, points: 7 } : a)),
    };
    const s = ok(judge(submit(answering({}, [q]), 'A', 'Bayern'), 'correct', 'by'));
    expect(scoreOf(s, 'A')).toBe(7);
  });

  test('ranking descending gives rank 1 the most points', () => {
    const s = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'descending' }, [TOP5_LAENDER]), 'A', 'Russland'),
        'correct',
        'r1',
      ),
    );
    expect(scoreOf(s, 'A')).toBe(5);
    expect(s.round?.activePlayerId).toBe('B');
  });

  test('ranking ascending gives rank 1 one point', () => {
    const s = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'ascending' }, [TOP5_LAENDER]), 'A', 'Russland'),
        'correct',
        'r1',
      ),
    );
    expect(scoreOf(s, 'A')).toBe(1);
  });

  test('ranking flat uses per-answer points, rank scoring ignores them', () => {
    const q = { ...TOP5_LAENDER, answers: TOP5_LAENDER.answers.map((a) => ({ ...a, points: 7 })) };
    const flat = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'flat' }, [q]), 'A', 'Russland'),
        'correct',
        'r1',
      ),
    );
    expect(scoreOf(flat, 'A')).toBe(7);
    const desc = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'descending' }, [q]), 'A', 'Russland'),
        'correct',
        'r1',
      ),
    );
    expect(scoreOf(desc, 'A')).toBe(5);
  });

  test('ranking on an unordered question falls back to pointsPerAnswer', () => {
    const s = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'descending', pointsPerAnswer: 3 }), 'A', 'Bayern'),
        'correct',
        'by',
      ),
    );
    expect(scoreOf(s, 'A')).toBe(3);
  });
});
