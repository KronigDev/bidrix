import { activeSides } from './sides.ts';
import type { GameState, RoundState } from './types.ts';

/** Frischer Rundenzustand; Bieten und Beweisen beginnen erst in ihren Phasen. */
export function newRound(
  index: number,
  questionIndex: number,
  tiebreak: boolean,
  sideIds: string[],
): RoundState {
  return {
    index,
    questionIndex,
    tiebreak,
    sideIds,
    openerSideId: null,
    bidding: null,
    proving: null,
    outcome: null,
    reveals: [],
    repeats: 0,
  };
}

/** Erste noch nicht verbrauchte Frage oder `null`. */
export function nextQuestionIndex(s: GameState): number | null {
  for (let i = 0; i < s.questions.length; i++) if (!s.usedQuestions.includes(i)) return i;
  return null;
}

/**
 * Die eine Stelle, die eine Runde vorbereitet: Rundenindex = gespielte Runden, nächste unverbrauchte Frage, alle
 * aktiven Seiten in Positionsreihenfolge (während einer Stechrunde nur deren Seiten). `null`, wenn keine Frage übrig ist.
 */
export function prepareRound(s: GameState, tiebreak = s.tiebreakSideIds !== null): RoundState | null {
  const q = nextQuestionIndex(s);
  if (q === null) return null;
  s.round = newRound(
    s.roundsPlayed,
    q,
    tiebreak,
    activeSides(s).map((x) => x.id),
  );
  return s.round;
}
