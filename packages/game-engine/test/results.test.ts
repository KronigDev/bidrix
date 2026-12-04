import { describe, expect, test } from 'vitest';
import { computeResults } from '../src/index.ts';
import { answering, judge, ok, step, submit } from './helpers.ts';

describe('computeResults', () => {
  const finished = () => {
    let s = answering();
    s = ok(judge(submit(s, 'A', 'Bayern'), 'correct', 'by'));
    s = ok(judge(submit(s, 'A', 'x'), 'wrong'));
    s = ok(judge(submit(s, 'B', 'Berlin'), 'correct', 'be'));
    s = ok(judge(submit(s, 'B', 'Bayern'), 'duplicate', 'by'));
    s = step(step(step(s, { type: 'round.end' }), { type: 'standings.show' }), { type: 'game.end' });
    return s;
  };

  test('ranks by score using competition ranking', () => {
    const r = computeResults(finished());
    expect(r.ranking.map((x) => [x.playerId, x.place, x.score])).toEqual([
      ['A', 1, 1],
      ['B', 1, 1],
      ['C', 3, 0],
    ]);
    expect(r.winners).toEqual(['A', 'B']);
  });

  test('reports counts, success rate and points per round', () => {
    const r = computeResults(finished());
    const a = r.ranking.find((x) => x.playerId === 'A');
    const b = r.ranking.find((x) => x.playerId === 'B');
    expect(a).toMatchObject({ correct: 1, wrong: 1, successRate: 0.5, perRound: [1] });
    expect(b?.successRate).toBe(0.5);
    expect(r.ranking.find((x) => x.playerId === 'C')?.successRate).toBe(0);
  });

  test('excludes removed players', () => {
    const s = step(answering(), { type: 'player.remove', playerId: 'C' });
    expect(computeResults(s).ranking.map((x) => x.playerId)).toEqual(['A', 'B']);
  });
});
