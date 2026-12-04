import type { ErrorCode, GameConfig, MatchResult, Phase, Question, TeamColor } from '@bidrix/shared';
import type { z } from 'zod';
import type { CommandSchema } from './command-schema.ts';

export { PHASES, type Phase } from '@bidrix/shared';

export type Actor = { role: 'host' } | { role: 'player'; playerId: string } | { role: 'system' };
export type Role = Actor['role'];

export interface PlayerState {
  id: string;
  name: string;
  avatarSeed: string;
  joinOrder: number;
  /** Seite des Spielers: Team-ID (Teammodus) bzw. eigene ID ab Spielstart (Einzelmodus); `null` = keine Seite. */
  sideId: string | null;
  ready: boolean;
  thinkingDone: boolean;
  removed: boolean;
  /** Gastspieler ohne Gerät, handelt nur über die Regie. */
  hostManaged: boolean;
}

/** Eine Partei: im Teammodus ein Team, im Einzelmodus ein Spieler (id = playerId, name = Spielername). */
export interface SideState {
  id: string;
  name: string;
  color: TeamColor;
  /** Reihenfolge der Seiten (0-basiert, lückenlos). */
  position: number;
  score: number;
  thinkingDone: boolean;
}

export interface TimerState {
  kind: 'thinking' | 'bid' | 'proof';
  /** null = unbegrenzt */
  durationMs: number | null;
  /** Absolute Serverzeit, solange der Timer läuft. */
  deadlineAt: number | null;
  /** Restzeit, solange der Timer angehalten ist. */
  remainingMs: number | null;
  running: boolean;
  expired: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// Rundenzustand. Form nach Plan (Task 4–6); Bieten, Beweisen und Ergebnis werden dort ausgefüllt.
// ---------------------------------------------------------------------------------------------------------------

export interface Bid {
  sideId: string;
  /** `null` = Pass */
  amount: number | null;
  source: 'player' | 'host';
  playerId: string | null;
  at: number;
  /** Pass durch Ablauf der Bietzeit (sonst fehlt das Feld). */
  timeout?: true;
  /** Zuschlag durch die Regie (`bid.award`, sonst fehlt das Feld). */
  award?: true;
}

export interface BiddingState {
  turnSideId: string | null;
  highBid: number | null;
  highSideId: string | null;
  passed: string[];
  history: Bid[];
}

export type ProofVerdict = 'pending' | 'correct' | 'wrong' | 'duplicate';

export interface ProofAttempt {
  id: string;
  sideId: string;
  playerId: string | null;
  text: string;
  source: 'player' | 'host';
  noteItemId: string | null;
  verdict: ProofVerdict;
  answerId: string | null;
  at: number;
  match?: MatchResult;
}

export interface ProvingState {
  sideId: string;
  target: number;
  correct: number;
  strikes: number;
  attempts: ProofAttempt[];
  /** Zuletzt gewerteter Versuch (Reihenfolge der Wertung, nicht der Einreichung). */
  lastJudgedAttemptId: string | null;
}

export interface Outcome {
  result: 'success' | 'failure';
  sideId: string;
  bid: number;
  correct: number;
  strikes: number;
  reason: 'target' | 'strikes' | 'timeout' | 'host';
  awards: Record<string, number>;
}

export interface Reveal {
  answerId: string;
  /** Seite, die die Lösung im Beweis genannt hat; `null` = von der Regie aufgedeckt. */
  bySideId: string | null;
  at: number;
}

export interface RoundState {
  index: number;
  questionIndex: number;
  tiebreak: boolean;
  /** Seiten, die an dieser Runde teilnehmen (Positionsreihenfolge). */
  sideIds: string[];
  openerSideId: string | null;
  bidding: BiddingState | null;
  proving: ProvingState | null;
  outcome: Outcome | null;
  reveals: Reveal[];
  /** Wie oft diese Runde per `round.repeat` neu begonnen wurde. */
  repeats: number;
}

export interface RoundScore {
  roundIndex: number;
  questionIndex: number;
  /** Punktestand je Seite nach der Runde. */
  scores: Record<string, number>;
}

export interface GameState {
  id: string;
  version: number;
  config: GameConfig;
  questions: Question[];
  players: PlayerState[];
  sides: SideState[];
  /** Ab `game.start`: keine Seiten mehr hinzufügen/entfernen. */
  sidesFrozen: boolean;
  phase: Phase;
  round: RoundState | null;
  /** Indizes bereits gespielter oder übersprungener Fragen. */
  usedQuestions: number[];
  roundsPlayed: number;
  timer: TimerState | null;
  paused: { resumePhase: Phase; timerWasRunning: boolean } | null;
  roundScores: RoundScore[];
  undoStack: UndoEntry[];
  /** Seiten der Stechrunde (`null` = keine Stechrunde). */
  tiebreakSideIds: string[] | null;
  /** Seed, mit dem `game.start` die Fragen gemischt hat (`null` = nicht gemischt). */
  questionSeed: number | null;
  createdAt: number;
}

export type UndoSnapshot = Omit<GameState, 'undoStack' | 'questions' | 'config'>;

export interface UndoEntry {
  command: Command['type'];
  /** Serverzeit, zu der der Snapshot entstand. */
  at: number;
  /** Ohne unveränderliche Felder (`questions`, `config`), damit Snapshots klein bleiben. */
  state: UndoSnapshot;
}

export type Command = z.infer<typeof CommandSchema>;

export type CommandType = Command['type'];
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>;

export type ScoreReason = 'bid_success' | 'bid_failure' | 'adjust' | 'undo' | 'round_repeat';

export interface ScoreDelta {
  sideId: string;
  delta: number;
  reason: ScoreReason;
  roundIndex: number | null;
  attemptId: string | null;
}

export type TimerIntent =
  { kind: 'none' } | { kind: 'clear' } | { kind: 'set'; deadlineAt: number; version: number };

export interface DomainEvent {
  type: string;
  /** `host`: nur für die Regie (kann Hinweise auf verdeckte Lösungen enthalten). */
  audience: 'host' | 'public';
  at: number;
  data: Record<string, unknown>;
}

export type ApplyResult =
  | { ok: true; state: GameState; events: DomainEvent[]; scoreDeltas: ScoreDelta[]; timer: TimerIntent }
  | { ok: false; error: ErrorCode; message?: string };

export interface Ctx {
  now: number;
  actor: Actor;
  random: () => number;
  newId: () => string;
}

export class EngineError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}
