import { selectQuestions, type GameConfig, type Question } from '@bidrix/shared';
import type { GameState } from './types.ts';

export function createGame(input: {
  id: string;
  config: GameConfig;
  questions: Question[];
  now: number;
}): GameState {
  return {
    id: input.id,
    version: 0,
    config: structuredClone(input.config),
    // Genau die gewählten Fragen in Auswahlreihenfolge; gemischt wird erst beim Spielstart.
    questions: structuredClone(selectQuestions(input.questions, input.config.questionIds ?? null)),
    players: [],
    sides: [],
    sidesFrozen: false,
    phase: 'lobby',
    round: null,
    usedQuestions: [],
    roundsPlayed: 0,
    timer: null,
    paused: null,
    roundScores: [],
    undoStack: [],
    tiebreakSideIds: null,
    questionSeed: null,
    createdAt: input.now,
  };
}
