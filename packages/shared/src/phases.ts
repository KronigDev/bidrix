/** Spielphasen – geteilt zwischen Engine, Server und Web (reine Konstanten, keine Logik). */
export const PHASES = [
  'lobby',
  'round_prep',
  'round_intro',
  'thinking',
  'bidding',
  'proving',
  'round_resolution',
  'standings',
  'finished',
  'paused',
  'aborted',
] as const;

export type Phase = (typeof PHASES)[number];

/** Auslöser eines Kommandos. */
export type ActorRole = 'host' | 'player' | 'system';
