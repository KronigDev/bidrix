import { describe, expect, test } from 'vitest';
import { computeResults, type GameState } from '../src/index.ts';
import { lobby, step } from './helpers.ts';

function withScores(s: GameState, scores: Record<string, number>): GameState {
  const t = structuredClone(s);
  for (const x of t.sides) x.score = scores[x.id] ?? 0;
  return t;
}

describe('computeResults', () => {
  test('teams: rows sorted by score, member names from non-removed players', () => {
    let s = step(lobby(['A', 'B', 'C']), { type: 'game.start' });
    s = step(s, { type: 'player.remove', playerId: 'C' });
    const res = computeResults(withScores(s, { T1: 2, T2: 5 }));
    expect(res.rows).toEqual([
      { sideId: 'T2', name: 'Team Blau', color: 'azure', score: 5, rank: 1, memberNames: ['Spieler B'] },
      { sideId: 'T1', name: 'Team Rot', color: 'coral', score: 2, rank: 2, memberNames: ['Spieler A'] },
    ]);
    expect(res.winners).toEqual(['T2']);
    expect(res.tie).toBe(false);
  });

  test('solo: dense competition ranking 1,1,3; equal scores keep the side order', () => {
    const s = step(lobby(['A', 'B', 'C', 'D'], { teamMode: 'solo' }), { type: 'game.start' });
    const res = computeResults(withScores(s, { A: 1, B: 7, C: 7, D: 3 }));
    expect(res.rows.map((r) => [r.sideId, r.rank])).toEqual([
      ['B', 1],
      ['C', 1],
      ['D', 3],
      ['A', 4],
    ]);
    expect(res.rows[0]?.memberNames).toEqual(['Spieler B']);
    expect(res.winners).toEqual(['B', 'C']);
    expect(res.tie).toBe(true);
  });

  test('negative scores rank below zero; all equal → everyone wins', () => {
    const s = step(lobby(['A', 'B', 'C'], { teamMode: 'solo' }), { type: 'game.start' });
    expect(computeResults(withScores(s, { A: -2 })).rows.map((r) => r.sideId)).toEqual(['B', 'C', 'A']);
    expect(computeResults(s)).toMatchObject({ winners: ['A', 'B', 'C'], tie: true });
  });
});
