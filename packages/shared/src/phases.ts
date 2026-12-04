/** Spielphasen – geteilt zwischen Engine, Server und Web (reine Konstanten, keine Logik). */
export const PHASES = [
  'lobby',
  'round_prep',
  'round_intro',
  'thinking',
  'thinking_done',
  'player_select',
  'answering',
  'answer_submitted',
  'answer_review',
  'round_resolution',
  'standings',
  'finished',
  'paused',
  'aborted',
] as const;

export type Phase = (typeof PHASES)[number];

/** Auslöser eines Kommandos. */
export type ActorRole = 'host' | 'player' | 'system';
