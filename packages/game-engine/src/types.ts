import type { ErrorCode, GameConfig, MatchResult, Phase, Question } from '@bidrix/shared';
import type { z } from 'zod';
import type { CommandSchema } from './command-schema.ts';

export { PHASES, type Phase } from '@bidrix/shared';

export type Actor = { role: 'host' } | { role: 'player'; playerId: string } | { role: 'system' };
export type Role = Actor['role'];

export interface PlayerStats {
  correct: number;
  wrong: number;
  duplicates: number;
  passes: number;
  timeouts: number;
}

export interface PlayerState {
  id: string;
  name: string;
  avatarSeed: string;
  joinOrder: number;
  ready: boolean;
  thinkingDone: boolean;
  sittingOut: boolean;
  removed: boolean;
  score: number;
  stats: PlayerStats;
}

export interface TimerState {
  kind: 'thinking' | 'answer';
  /** null = unbegrenzt */
  durationMs: number | null;
  /** Absolute Serverzeit, solange der Timer läuft. */
  deadlineAt: number | null;
  /** Restzeit, solange der Timer angehalten ist. */
  remainingMs: number | null;
  running: boolean;
  expired: boolean;
}

export type Verdict = 'pending' | 'correct' | 'wrong' | 'duplicate' | 'pass' | 'timeout';

export interface Attempt {
  id: string;
  playerId: string;
  text: string;
  source: 'player' | 'host';
  noteItemId: string | null;
  verdict: Verdict;
  answerId: string | null;
  points: number;
  at: number;
  /**
   * Antwortabgleich (nur Regie), einmal beim Erfassen des offenen Versuchs berechnet und bis zum
   * Urteil zwischengespeichert, damit nicht jede Host-Projektion neu rechnet.
   */
  match?: MatchResult;
}

export interface Reveal {
  answerId: string;
  byPlayerId: string | null;
  points: number;
  at: number;
}

export type RoundEndReason = 'all_found' | 'all_failed' | 'attempt_limit' | 'host';

export interface RoundState {
  index: number;
  questionIndex: number;
  tiebreak: boolean;
  order: string[];
  activePlayerId: string | null;
  failedSinceCorrect: string[];
  wrongThisTurn: number;
  attempts: Attempt[];
  reveals: Reveal[];
  assignedAnswerId: string | null;
  endReason: RoundEndReason | null;
  /** Wie oft diese Runde per `round.repeat` neu begonnen wurde; fehlt bei älteren Spielständen (= 0). */
  repeats?: number;
}

export interface RoundScore {
  roundIndex: number;
  questionIndex: number;
  scores: Record<string, number>;
}

export interface GameState {
  id: string;
  version: number;
  config: GameConfig;
  questions: Question[];
  players: PlayerState[];
  phase: Phase;
  round: RoundState | null;
  /** Indizes bereits gespielter oder übersprungener Fragen. */
  usedQuestions: number[];
  roundsPlayed: number;
  timer: TimerState | null;
  paused: { resumePhase: Phase; timerWasRunning: boolean } | null;
  roundScores: RoundScore[];
  undoStack: UndoEntry[];
  tiebreakPlayerIds: string[] | null;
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

export type ScoreReason = 'correct' | 'penalty' | 'adjust' | 'undo' | 'round_repeat';

export interface ScoreDelta {
  playerId: string;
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
