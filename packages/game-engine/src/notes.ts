import type { GameState, Phase } from './types.ts';

export type NotesKind = 'private' | 'team';

const THINKING: readonly Phase[] = ['round_intro', 'thinking'];
const LATER: readonly Phase[] = ['bidding', 'proving', 'round_resolution', 'standings'];

/**
 * Dürfen Spieler ihre private Liste bzw. die Teamliste gerade bearbeiten? Der Server erzwingt das.
 * Offen in `round_intro`/`thinking`, danach nur ohne `lockNotesAfterThinking`; nie in Lobby, Vorbereitung oder Endzuständen.
 * Während einer Pause zählt die Phase, in die fortgesetzt wird. Teamlisten gibt es im Einzelmodus nicht.
 */
export function notesEditable(s: GameState, kind: NotesKind): boolean {
  if (kind === 'private' && s.config.listMode === 'team_only') return false;
  if (kind === 'team' && (s.config.listMode === 'private_only' || s.config.teamMode === 'solo')) return false;
  const phase = s.phase === 'paused' ? s.paused?.resumePhase : s.phase;
  if (phase === undefined) return false;
  if (THINKING.includes(phase)) return true;
  return !s.config.lockNotesAfterThinking && LATER.includes(phase);
}
