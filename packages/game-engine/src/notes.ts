import type { GameState, Phase } from './types.ts';

const THINKING: Phase[] = ['round_intro', 'thinking'];
const LATER: Phase[] = [
  'thinking_done',
  'player_select',
  'answering',
  'answer_submitted',
  'answer_review',
  'round_resolution',
];

/** Dürfen Spieler ihre private Liste gerade bearbeiten? Der Server erzwingt das. */
export function notesEditable(s: GameState): boolean {
  const phase = s.phase === 'paused' ? s.paused?.resumePhase : s.phase;
  if (phase === undefined) return false;
  if (THINKING.includes(phase)) return true;
  return !s.config.lockNotesAfterThinking && LATER.includes(phase);
}
