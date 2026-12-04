import type { GameState } from './types.ts';

export interface ResultRow {
  playerId: string;
  name: string;
  avatarSeed: string;
  score: number;
  place: number;
  correct: number;
  wrong: number;
  successRate: number;
  perRound: number[];
  /** Manuelle Korrekturen außerhalb der Rundenwertung: score = Σ perRound + adjustments. */
  adjustments: number;
}

export interface Results {
  ranking: ResultRow[];
  winners: string[];
}

export function computeResults(s: GameState): Results {
  const rows = s.players
    .filter((p) => !p.removed)
    .map((p, i) => {
      const judged = p.stats.correct + p.stats.wrong + p.stats.duplicates;
      return {
        i,
        row: {
          playerId: p.id,
          name: p.name,
          avatarSeed: p.avatarSeed,
          score: p.score,
          place: 0,
          correct: p.stats.correct,
          wrong: p.stats.wrong,
          successRate: judged === 0 ? 0 : p.stats.correct / judged,
          perRound: s.roundScores.map((r) => r.scores[p.id] ?? 0),
          adjustments: 0,
        },
      };
    })
    .sort((a, b) => b.row.score - a.row.score || a.i - b.i)
    .map(({ row }) => row);

  for (const row of rows) row.adjustments = row.score - row.perRound.reduce((a, b) => a + b, 0);
  rows.forEach((row, idx) => {
    const prev = rows[idx - 1];
    row.place = prev && prev.score === row.score ? prev.place : idx + 1;
  });
  const top = rows[0]?.score;
  return {
    ranking: rows,
    winners: rows.filter((r) => r.place === 1 && r.score === top).map((r) => r.playerId),
  };
}
