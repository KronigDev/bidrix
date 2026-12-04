import type { GameConfig, GameMode, Question } from '@bidrix/shared';

export interface ModeStrategy {
  pointsFor(q: Question, answerId: string, cfg: GameConfig): number;
  /** Bleibt der Spieler nach einer richtigen Antwort am Zug? */
  staysActiveAfterCorrect: boolean;
}

const basePoints = (q: Question, answerId: string, cfg: GameConfig): number =>
  q.answers.find((a) => a.id === answerId)?.points ?? cfg.pointsPerAnswer;

const MODES: Record<GameMode, ModeStrategy> = {
  classic: { pointsFor: basePoints, staysActiveAfterCorrect: true },
  round_robin: { pointsFor: basePoints, staysActiveAfterCorrect: false },
  ranking: {
    staysActiveAfterCorrect: false,
    pointsFor(q, answerId, cfg) {
      const rank = q.answers.find((a) => a.id === answerId)?.rank ?? null;
      if (!q.ordered || rank === null || cfg.rankScoring === 'flat') return basePoints(q, answerId, cfg);
      if (cfg.rankScoring === 'ascending') return rank;
      const maxRank = Math.max(...q.answers.map((a) => a.rank ?? 0));
      return Math.max(1, maxRank - rank + 1);
    },
  },
};

export function getMode(mode: GameMode): ModeStrategy {
  return MODES[mode];
}
