import { matchAnswer, type GameConfig, type MatchResult, type Question } from '@bidrix/shared';
import { notesEditable } from './notes.ts';
import { computeResults, type Results } from './results.ts';
import type { GameState, Phase, RoundEndReason, TimerState, Verdict } from './types.ts';

/**
 * Rollenprojektionen. Nur `projectHost` enthält Lösungen und Aliasse.
 * Öffentliche Projektionen werden aus erlaubten Feldern neu aufgebaut, nie durch Weglassen.
 */

export interface RevealedAnswer {
  answerId: string;
  text: string;
  byPlayerId: string | null;
  points: number;
}

export interface Slot {
  index: number;
  rank: number | null;
  revealed: RevealedAnswer | null;
}

export interface PublicQuestion {
  prompt: string;
  category: string;
  description: string | null;
  hints: string[];
  source: string | null;
  asOf: string | null;
  ordered: boolean;
  answerCount: number | null;
  mediaRef: string | null;
}

export interface PublicPlayer {
  id: string;
  name: string;
  avatarSeed: string;
  score: number;
  ready: boolean;
  thinkingDone: boolean;
  sittingOut: boolean;
  isActive: boolean;
}

export interface PublicAttempt {
  playerId: string;
  verdict: Verdict;
  text: string | null;
  answerText: string | null;
}

export interface PublicView {
  gameId: string;
  version: number;
  phase: Phase;
  pausedFrom: Phase | null;
  config: Pick<GameConfig, 'mode' | 'rounds' | 'showAnswerCount' | 'answerSeconds' | 'thinkingSeconds'>;
  roundNumber: number | null;
  /** Wiederholungen der laufenden Runde (`round.repeat`): gleiche Rundennummer, aber neu begonnen. */
  roundRepeat: number;
  totalRounds: number;
  tiebreak: boolean;
  question: PublicQuestion | null;
  slots: Slot[] | null;
  revealed: RevealedAnswer[];
  players: PublicPlayer[];
  activePlayerId: string | null;
  timer: TimerState | null;
  lastAttempt: PublicAttempt | null;
  roundEndReason: RoundEndReason | null;
  results: Results | null;
}

export interface PlayerView extends PublicView {
  me: { playerId: string; canAnswer: boolean; notesEditable: boolean };
}

export type HostView = Omit<GameState, 'undoStack'> & {
  undoAvailable: number;
  lastUndoable: string | null;
  pendingMatch: MatchResult | null;
  results: Results;
};

const QUESTION_HIDDEN: Phase[] = ['lobby', 'round_prep'];

function effectivePhase(s: GameState): Phase {
  return s.phase === 'paused' ? (s.paused?.resumePhase ?? s.phase) : s.phase;
}

function currentQuestion(s: GameState): Question | null {
  return s.round ? (s.questions[s.round.questionIndex] ?? null) : null;
}

function revealedAnswers(s: GameState, q: Question): RevealedAnswer[] {
  return (s.round?.reveals ?? []).flatMap((r) => {
    const a = q.answers.find((x) => x.id === r.answerId);
    return a ? [{ answerId: a.id, text: a.text, byPlayerId: r.byPlayerId, points: r.points }] : [];
  });
}

function slotsFor(q: Question, revealed: RevealedAnswer[]): Slot[] {
  if (q.ordered) {
    return [...q.answers]
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
      .map((a, index) => ({
        index,
        rank: a.rank,
        revealed: revealed.find((r) => r.answerId === a.id) ?? null,
      }));
  }
  return q.answers.map((_, index) => ({ index, rank: null, revealed: revealed[index] ?? null }));
}

function lastAttempt(s: GameState, q: Question | null): PublicAttempt | null {
  const a = s.round?.attempts.at(-1);
  if (!a) return null;
  const showText =
    a.verdict === 'correct' ||
    ((a.verdict === 'wrong' || a.verdict === 'duplicate') && s.config.showWrongAnswersPublicly);
  const answerText =
    a.verdict === 'correct' || a.verdict === 'duplicate'
      ? (q?.answers.find((x) => x.id === a.answerId && s.round?.reveals.some((r) => r.answerId === x.id))
          ?.text ?? null)
      : null;
  return {
    playerId: a.playerId,
    verdict: a.verdict,
    text: showText && a.text !== '' ? a.text : null,
    answerText,
  };
}

export function projectPublic(s: GameState): PublicView {
  const phase = effectivePhase(s);
  const q = currentQuestion(s);
  const visible =
    q !== null && !QUESTION_HIDDEN.includes(phase) && s.phase !== 'finished' && s.phase !== 'aborted';
  const revealed = visible ? revealedAnswers(s, q) : [];
  const active = s.round?.activePlayerId ?? null;
  return {
    gameId: s.id,
    version: s.version,
    phase: s.phase,
    pausedFrom: s.paused?.resumePhase ?? null,
    config: {
      mode: s.config.mode,
      rounds: s.config.rounds,
      showAnswerCount: s.config.showAnswerCount,
      answerSeconds: s.config.answerSeconds,
      thinkingSeconds: s.config.thinkingSeconds,
    },
    roundNumber: s.round ? s.round.index + 1 : null,
    roundRepeat: s.round?.repeats ?? 0,
    totalRounds: Math.min(s.config.rounds, s.questions.length),
    tiebreak: s.round?.tiebreak ?? false,
    question: visible
      ? {
          prompt: q.prompt,
          category: q.category,
          description: q.description,
          hints: [...q.hints],
          source: q.source,
          asOf: q.asOf,
          ordered: q.ordered,
          answerCount: s.config.showAnswerCount ? q.answers.length : null,
          mediaRef: q.mediaRef,
        }
      : null,
    slots: visible && s.config.showAnswerCount ? slotsFor(q, revealed) : null,
    revealed,
    players: s.players
      .filter((p) => !p.removed)
      .map((p) => ({
        id: p.id,
        name: p.name,
        avatarSeed: p.avatarSeed,
        score: p.score,
        ready: p.ready,
        thinkingDone: p.thinkingDone,
        sittingOut: p.sittingOut,
        isActive: p.id === active,
      })),
    activePlayerId: active,
    timer: s.timer ? { ...s.timer } : null,
    lastAttempt: visible ? lastAttempt(s, q) : null,
    roundEndReason: s.round?.endReason ?? null,
    results: s.phase === 'standings' || s.phase === 'finished' ? computeResults(s) : null,
  };
}

export function projectPlayer(s: GameState, playerId: string): PlayerView {
  return projectPlayerFrom(projectPublic(s), s, playerId);
}

/**
 * Spieleransicht aus einer bereits berechneten öffentlichen Projektion desselben Zustands. Erlaubt dem Server,
 * `projectPublic` pro Broadcast nur einmal zu berechnen; spielerspezifisch ist nur `me`.
 */
export function projectPlayerFrom(pub: PublicView, s: GameState, playerId: string): PlayerView {
  return {
    ...pub,
    me: {
      playerId,
      canAnswer: s.phase === 'answering' && s.round?.activePlayerId === playerId,
      notesEditable: notesEditable(s),
    },
  };
}

/**
 * Für alle Spieler eines Raums gleiche Ansicht: die öffentliche Sicht plus die beiden Angaben, aus denen sich `me`
 * jedes Spielers ergibt. Der Server serialisiert sie einmal je Broadcast statt einmal je Spieler.
 */
export interface PlayersView extends PublicView {
  /** Spieler, der gerade antworten darf (`me.canAnswer`), sonst null. */
  answeringPlayerId: string | null;
  notesEditable: boolean;
}

export function projectPlayersFrom(pub: PublicView, s: GameState): PlayersView {
  return {
    ...pub,
    answeringPlayerId: s.phase === 'answering' ? (s.round?.activePlayerId ?? null) : null,
    notesEditable: notesEditable(s),
  };
}

/** Spieleransicht aus der gemeinsamen Ansicht – reine Zuordnung, gleich `projectPlayer` (Test). */
export function playerViewOf(shared: PlayersView, playerId: string): PlayerView {
  const { answeringPlayerId, notesEditable: editable, ...pub } = shared;
  return {
    ...pub,
    me: {
      playerId,
      canAnswer: answeringPlayerId !== null && answeringPlayerId === playerId,
      notesEditable: editable,
    },
  };
}

/**
 * Regie-Zustand ohne den statischen Fragenkatalog. Der Katalog (`state.questions`, mit Lösungen und Aliassen) ändert
 * sich nur beim Anlegen, Mischen oder Austauschen der Fragen; der Server sendet ihn deshalb getrennt und nur bei
 * Änderung. `catalogKey` sagt, zu welchem Katalog dieser Zustand gehört.
 */
export type HostStateView = Omit<HostView, 'questions'> & { catalogKey: string };

function pendingMatchFor(s: GameState): MatchResult | null {
  const q = currentQuestion(s);
  const pending = s.round?.attempts.at(-1);
  if (!q || pending?.verdict !== 'pending') return null;
  // Normalfall: der beim Erfassen gespeicherte Abgleich. Neu gerechnet wird nur für ältere Spielstände.
  return (
    pending.match ??
    matchAnswer(
      pending.text,
      q.answers.map((a) => ({
        answerId: a.id,
        text: a.text,
        aliases: a.aliases,
        revealed: s.round?.reveals.some((r) => r.answerId === a.id) ?? false,
      })),
      { fuzzyThreshold: s.config.fuzzyThreshold },
    )
  );
}

/** Vollständige Regie-Ansicht als unabhängige Kopie (REST, Tests). */
export function projectHost(s: GameState): HostView {
  const { undoStack, ...rest } = structuredClone(s);
  return {
    ...rest,
    undoAvailable: undoStack.length,
    lastUndoable: undoStack.at(-1)?.command ?? null,
    pendingMatch: pendingMatchFor(s),
    results: computeResults(s),
  };
}

/**
 * Regie-Ansicht für Broadcasts: ohne Fragenkatalog und ohne Kopie. Teilt Teilobjekte mit dem unveränderlichen
 * Zustand und ist nur zum sofortigen Serialisieren gedacht; der Aufrufer darf sie nicht verändern.
 */
export function projectHostState(s: GameState, catalogKey: string): HostStateView {
  const { undoStack, questions: _questions, ...rest } = s;
  return {
    ...rest,
    catalogKey,
    undoAvailable: undoStack.length,
    lastUndoable: undoStack.at(-1)?.command ?? null,
    pendingMatch: pendingMatchFor(s),
    results: computeResults(s),
  };
}
