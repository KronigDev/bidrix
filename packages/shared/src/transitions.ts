import type { ActorRole, Phase } from './phases.ts';

export interface TransitionRule {
  phases: readonly Phase[];
  roles: readonly ActorRole[];
  /** Reversible Kommandos legen einen Undo-Snapshot an. */
  reversible: boolean;
}

const ROUND_LIVE: Phase[] = [
  'round_intro',
  'thinking',
  'thinking_done',
  'player_select',
  'answering',
  'answer_submitted',
  'answer_review',
];
const TURN: Phase[] = ['answering', 'answer_submitted', 'answer_review'];
const TIMED: Phase[] = ['thinking', 'answering'];
const RUNNING: Phase[] = ['round_prep', ...ROUND_LIVE, 'round_resolution', 'standings'];
const NOT_TERMINAL: Phase[] = ['lobby', ...RUNNING, 'paused'];

const rule = (phases: Phase[], roles: ActorRole[], reversible = false): TransitionRule => ({
  phases,
  roles,
  reversible,
});
const HOST: ActorRole[] = ['host'];

/**
 * Übergangstabelle: welches Kommando in welcher Phase von welcher Rolle ausgelöst werden darf.
 * Liegt in `shared` (reine Daten), damit das Web erlaubte Regie-Aktionen ableiten kann, ohne Engine-Laufzeitcode zu
 * bündeln. Die Engine prüft die Schlüssel typseitig gegen ihre Kommandotypen.
 */
export const TRANSITIONS = {
  'player.add': rule(NOT_TERMINAL, ['system']),
  'player.remove': rule(NOT_TERMINAL, [...HOST, 'system']),
  'player.rename': rule(NOT_TERMINAL, HOST),
  'player.reorder': rule(NOT_TERMINAL, HOST),
  'player.sitOut': rule(NOT_TERMINAL, HOST, true),
  'player.ready': rule(['lobby'], ['player']),
  'game.start': rule(['lobby'], HOST),
  'round.intro': rule(['round_prep'], HOST),
  'round.skip': rule(['round_prep', 'round_intro'], HOST),
  'thinking.start': rule(['round_intro'], HOST),
  'thinking.done': rule(['thinking'], ['player']),
  'thinking.end': rule(['thinking'], HOST, true),
  'timer.pause': rule(TIMED, HOST),
  'timer.resume': rule(TIMED, HOST),
  'timer.adjust': rule([...TIMED, 'paused'], HOST),
  'timer.reset': rule(TIMED, HOST),
  'timer.expire': rule(TIMED, ['system']),
  'turns.open': rule(['thinking_done'], HOST, true),
  'turn.start': rule(['player_select'], HOST, true),
  'turn.switch': rule(TURN, HOST, true),
  'turn.skip': rule(TURN, [...HOST, 'system'], true),
  'answer.submit': rule(['answering'], ['player']),
  'answer.record': rule(['answering'], HOST, true),
  'answer.assign': rule(['answer_submitted', 'answer_review'], HOST, true),
  'answer.judge': rule(['answer_submitted', 'answer_review'], HOST, true),
  'answer.pass': rule(['answering'], ['player', 'host'], true),
  'round.end': rule(ROUND_LIVE, HOST, true),
  'reveal.one': rule(['round_resolution'], HOST, true),
  'reveal.all': rule(['round_resolution'], HOST, true),
  'standings.show': rule(['round_resolution'], HOST, true),
  'round.next': rule(['standings'], HOST),
  'round.repeat': rule(['round_resolution', 'standings'], HOST),
  'score.adjust': rule([...RUNNING, 'paused', 'finished'], HOST, true),
  'game.pause': rule(RUNNING, [...HOST, 'system']),
  'game.resume': rule(['paused'], HOST),
  'game.end': rule([...RUNNING, 'paused'], HOST),
  'game.abort': rule(NOT_TERMINAL, HOST),
  undo: rule([...RUNNING, 'finished'], HOST),
} satisfies Record<string, TransitionRule>;

export type TransitionCommandType = keyof typeof TRANSITIONS;

/** Darf `role` das Kommando `type` in `phase` auslösen? Unbekannte Kommandos: nein. */
export function isAllowed(type: string, phase: Phase, role: ActorRole): boolean {
  const r = (TRANSITIONS as Record<string, TransitionRule | undefined>)[type];
  return r !== undefined && r.phases.includes(phase) && r.roles.includes(role);
}
