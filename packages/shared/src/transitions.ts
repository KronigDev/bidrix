import type { ErrorCode } from './errors.ts';
import type { ActorRole, Phase } from './phases.ts';

export interface TransitionRule {
  phases: readonly Phase[];
  roles: readonly ActorRole[];
  /** Reversible Kommandos legen einen Undo-Snapshot an. */
  reversible: boolean;
  /**
   * Fehler, wenn das Kommando in einer nicht-terminalen Phase außerhalb von `phases` kommt (Standard:
   * `INVALID_TRANSITION`). Terminale Phasen liefern immer `INVALID_TRANSITION`.
   */
  outsidePhaseError?: ErrorCode;
}

const ROUND_LIVE: Phase[] = ['round_intro', 'thinking', 'bidding', 'proving'];
const TIMED: Phase[] = ['thinking', 'bidding', 'proving'];
const RUNNING: Phase[] = ['round_prep', ...ROUND_LIVE, 'round_resolution', 'standings'];
const NOT_TERMINAL: Phase[] = ['lobby', ...RUNNING, 'paused'];

const rule = (phases: Phase[], roles: ActorRole[], reversible = false): TransitionRule => ({
  phases,
  roles,
  reversible,
});
const HOST: ActorRole[] = ['host'];
/** Ändert die Menge der Seiten – nur in der Lobby; danach sind die Seiten eingefroren. */
const sideSet = (): TransitionRule => ({ ...rule(['lobby'], HOST), outsidePhaseError: 'SIDES_FROZEN' });

/**
 * Übergangstabelle: welches Kommando in welcher Phase von welcher Rolle ausgelöst werden darf.
 * Liegt in `shared` (reine Daten), damit das Web erlaubte Regie-Aktionen ableiten kann, ohne Engine-Laufzeitcode zu
 * bündeln. Die Engine prüft die Schlüssel typseitig gegen ihre Kommandotypen.
 */
export const TRANSITIONS = {
  'player.add': rule(NOT_TERMINAL, ['system', ...HOST]),
  'player.remove': rule(NOT_TERMINAL, [...HOST, 'system']),
  'player.rename': rule(NOT_TERMINAL, HOST),
  'player.ready': rule(['lobby'], ['player']),
  // Nach Spielstart nur für Spieler ohne Team (Spätbeitritt); die Engine prüft das.
  'player.chooseTeam': rule(NOT_TERMINAL, ['player']),
  'team.create': sideSet(),
  'team.update': rule(NOT_TERMINAL, HOST),
  'team.remove': sideSet(),
  'team.assign': rule(NOT_TERMINAL, HOST),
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
  'bidding.setOpener': rule(['bidding'], HOST, true),
  'bid.place': rule(['bidding'], ['player', ...HOST], true),
  'bid.pass': rule(['bidding'], ['player', ...HOST], true),
  'bid.award': rule(['bidding'], HOST, true),
  'bidding.close': rule(['bidding'], HOST, true),
  'proof.submit': rule(['proving'], ['player']),
  'proof.record': rule(['proving'], HOST, true),
  'proof.judge': rule(['proving'], HOST, true),
  'proof.strike': rule(['proving'], HOST, true),
  'proof.end': rule(['proving'], HOST, true),
  'round.end': rule(['round_intro', 'thinking', 'bidding'], HOST, true),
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
