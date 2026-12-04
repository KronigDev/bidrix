import type { GameConfig, MatchResult, Question, TeamColor } from '@bidrix/shared';
import { effectiveMaxBid } from './bidding.ts';
import { notesEditable } from './notes.ts';
import { matchFor } from './proving.ts';
import { computeResults, type Results } from './results.ts';
import { membersOf } from './sides.ts';
import type {
  Bid,
  DomainEvent,
  GameState,
  Outcome,
  Phase,
  ProofVerdict,
  ProvingState,
  TimerState,
} from './types.ts';

/**
 * Rollenprojektionen. Nur `projectHost` enthält Lösungen, Aliasse und Abgleichshinweise (`match`).
 * Öffentliche Projektionen werden aus erlaubten Feldern neu aufgebaut, nie durch Weglassen.
 */

export interface RevealedAnswer {
  answerId: string;
  text: string;
  /** Seite, die die Lösung im Beweis genannt hat; `null` = von der Regie aufgedeckt. */
  bySideId: string | null;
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
  /** Länge der Lösungsliste; gesetzt genau dann, wenn `showAnswerCount`. */
  answerCount: number | null;
  mediaRef: string | null;
}

export interface PublicSide {
  id: string;
  name: string;
  color: TeamColor;
  score: number;
  /** Nicht entfernte Mitglieder (Einzelmodus: der Spieler selbst). */
  memberIds: string[];
  /** „Fertig“ der Seite in der Überlegungszeit (Seitenflag). */
  thinkingDone: boolean;
  /** Hat in der laufenden Bietphase gepasst. */
  passed: boolean;
  /** Ist in der Bietphase am Zug. */
  isTurn: boolean;
  /** Hält das Höchstgebot (nach dem Bieten: die beweisende Seite). */
  isBidder: boolean;
}

export interface PublicPlayer {
  id: string;
  name: string;
  avatarSeed: string;
  sideId: string | null;
  ready: boolean;
  hostManaged: boolean;
}

export interface PublicBidding {
  turnSideId: string | null;
  highBid: number | null;
  highSideId: string | null;
  /**
   * Höchstes mögliches Gebot (Länge der Lösungsliste bzw. die Schema-Grenze `MAX_BID` bei `unlimited`; Oberflächen
   * zeigen `MAX_BID` nicht als Obergrenze an). `null`, wenn die Obergrenze die Länge der Lösungsliste ist und diese
   * verdeckt bleibt (`showAnswerCount: false`).
   */
  maxBid: number | null;
  /** Nächstes gültiges Gebot: Eröffnung `minBid`, danach Höchstgebot + `bidIncrement`. */
  minNextBid: number;
  /**
   * Öffentliche Gebotshistorie. Ein Pass durch Bietzeit-Ablauf hat `source: 'host'`, `playerId: null` und
   * `timeout: true` (wie das Ereignis `bid.passed`). Ein Zuschlag der Regie (`bid.award`) hat `source: 'host'`,
   * `playerId: null` und `award: true` (wie das Ereignis `bid.awarded`).
   */
  history: Bid[];
}

export interface PublicVerdict {
  verdict: Exclude<ProofVerdict, 'pending'>;
  /** Eingereichter Text: nur bei falsch/doppelt und `showWrongAnswersPublicly`. */
  text: string | null;
  /** Aufgedeckte Lösung bei richtig/doppelt. */
  answerText: string | null;
}

export interface PublicProving {
  sideId: string;
  target: number;
  correct: number;
  strikes: number;
  maxStrikes: number;
  /** Noch fehlende richtige Begriffe bis zum Gebot. */
  remaining: number;
  lastVerdict: PublicVerdict | null;
}

export type PublicConfig = Pick<
  GameConfig,
  | 'teamMode'
  | 'rounds'
  | 'thinkingSeconds'
  | 'bidSeconds'
  | 'proofSeconds'
  | 'maxStrikes'
  | 'minBid'
  | 'bidIncrement'
  | 'showAnswerCount'
  | 'listMode'
  | 'teamSelection'
>;

export interface PublicView {
  gameId: string;
  version: number;
  phase: Phase;
  pausedFrom: Phase | null;
  config: PublicConfig;
  roundNumber: number | null;
  /** Wiederholungen der laufenden Runde (`round.repeat`). */
  roundRepeat: number;
  totalRounds: number;
  tiebreak: boolean;
  question: PublicQuestion | null;
  slots: Slot[] | null;
  revealed: RevealedAnswer[];
  sides: PublicSide[];
  players: PublicPlayer[];
  bidding: PublicBidding | null;
  proving: PublicProving | null;
  outcome: Outcome | null;
  /** `null` = kein Timer (z. B. unbegrenzte Überlegungszeit). */
  timer: TimerState | null;
  results: Results | null;
}

/** Offene, noch ungewertete Einreichung – nur für die eigene Seite (ohne Abgleich). */
export interface PendingProof {
  id: string;
  text: string;
  /** `null` = von der Regie erfasst. */
  playerId: string | null;
}

export interface NotesEditable {
  private: boolean;
  team: boolean;
}

/**
 * Spieleransicht einer Seite: öffentliche Sicht plus die offenen Einreichungen dieser Seite. Der Hub sendet sie je
 * Seite (`projectPlayersFor`); `me` jedes Spielers ergibt sich daraus über `playerViewOf`.
 */
export interface PlayersView extends PublicView {
  pendingProofsBySide: Record<string, PendingProof[]>;
  /** Bearbeitbarkeit der Listen für diesen Zustand (Spieler ohne Seite haben keine Teamliste). */
  notesEditable: NotesEditable;
}

export interface Me {
  playerId: string;
  sideId: string | null;
  canBid: boolean;
  canPass: boolean;
  canSubmitProof: boolean;
  /** Nächstes gültiges Gebot; `null` ohne Bietphase in dieser Runde. */
  minBid: number | null;
  /** Höchstes mögliches Gebot; `null` ohne Bietphase in dieser Runde oder bei verdeckter Lösungsanzahl. */
  maxBid: number | null;
  notesEditable: NotesEditable;
}

export interface PlayerView extends PlayersView {
  me: Me;
}

export type HostView = Omit<GameState, 'undoStack'> & {
  undoAvailable: number;
  lastUndoable: string | null;
  /** Abgleichshinweis je offenem Versuch der Beweisphase (Schlüssel: Versuchs-ID). */
  pendingMatch: Record<string, MatchResult>;
  results: Results;
};

/**
 * Regie-Zustand ohne den statischen Fragenkatalog (der Server sendet ihn getrennt und nur bei Änderung).
 * `catalogKey` sagt, zu welchem Katalog dieser Zustand gehört.
 */
export type HostStateView = Omit<HostView, 'questions'> & { catalogKey: string };

const QUESTION_HIDDEN: readonly Phase[] = ['lobby', 'round_prep'];
const ENDED: readonly Phase[] = ['finished', 'aborted'];

function effectivePhase(s: GameState): Phase {
  return s.phase === 'paused' ? (s.paused?.resumePhase ?? s.phase) : s.phase;
}

function currentQuestion(s: GameState): Question | null {
  return s.round ? (s.questions[s.round.questionIndex] ?? null) : null;
}

function revealedAnswers(s: GameState, q: Question): RevealedAnswer[] {
  return (s.round?.reveals ?? []).flatMap((r) => {
    const a = q.answers.find((x) => x.id === r.answerId);
    return a ? [{ answerId: a.id, text: a.text, bySideId: r.bySideId }] : [];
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

function publicQuestion(s: GameState, q: Question): PublicQuestion {
  return {
    prompt: q.prompt,
    category: q.category,
    description: q.description,
    hints: [...q.hints],
    source: q.source,
    asOf: q.asOf,
    ordered: q.ordered,
    answerCount: s.config.showAnswerCount ? q.answers.length : null,
    mediaRef: q.mediaRef,
  };
}

function publicBidding(s: GameState): PublicBidding | null {
  const b = s.round?.bidding;
  if (!b) return null;
  return {
    turnSideId: b.turnSideId,
    highBid: b.highBid,
    highSideId: b.highSideId,
    maxBid: s.config.maxBid === 'answer_count' && !s.config.showAnswerCount ? null : effectiveMaxBid(s),
    minNextBid: b.highBid === null ? s.config.minBid : b.highBid + s.config.bidIncrement,
    history: b.history.map((h) => ({ ...h })),
  };
}

function lastVerdict(s: GameState, p: ProvingState, revealed: RevealedAnswer[]): PublicVerdict | null {
  const a = p.attempts.find((x) => x.id === p.lastJudgedAttemptId);
  if (!a || a.verdict === 'pending') return null;
  // Richtige Begriffe erscheinen nur als aufgedeckte Lösung; falsche/doppelte Texte nur mit der Einstellung.
  const text = a.verdict !== 'correct' && s.config.showWrongAnswersPublicly ? a.text : null;
  const answerText = revealed.find((r) => r.answerId === a.answerId)?.text ?? null;
  return { verdict: a.verdict, text, answerText };
}

function publicProving(s: GameState, revealed: RevealedAnswer[]): PublicProving | null {
  const p = s.round?.proving;
  if (!p) return null;
  return {
    sideId: p.sideId,
    target: p.target,
    correct: p.correct,
    strikes: p.strikes,
    maxStrikes: s.config.maxStrikes,
    remaining: Math.max(0, p.target - p.correct),
    lastVerdict: lastVerdict(s, p, revealed),
  };
}

export function projectPublic(s: GameState): PublicView {
  const phase = effectivePhase(s);
  const q = currentQuestion(s);
  const ended = ENDED.includes(s.phase);
  const visible = q !== null && !QUESTION_HIDDEN.includes(phase) && !ended;
  const revealed = visible ? revealedAnswers(s, q) : [];
  const b = ended ? null : (s.round?.bidding ?? null);
  const bidding = ended ? null : publicBidding(s);
  return {
    gameId: s.id,
    version: s.version,
    phase: s.phase,
    pausedFrom: s.paused?.resumePhase ?? null,
    config: {
      teamMode: s.config.teamMode,
      rounds: s.config.rounds,
      thinkingSeconds: s.config.thinkingSeconds,
      bidSeconds: s.config.bidSeconds,
      proofSeconds: s.config.proofSeconds,
      maxStrikes: s.config.maxStrikes,
      minBid: s.config.minBid,
      bidIncrement: s.config.bidIncrement,
      showAnswerCount: s.config.showAnswerCount,
      listMode: s.config.listMode,
      teamSelection: s.config.teamSelection,
    },
    roundNumber: s.round ? s.round.index + 1 : null,
    roundRepeat: s.round?.repeats ?? 0,
    totalRounds: Math.min(s.config.rounds, s.questions.length),
    tiebreak: s.round?.tiebreak ?? false,
    question: visible ? publicQuestion(s, q) : null,
    slots: visible && s.config.showAnswerCount ? slotsFor(q, revealed) : null,
    revealed,
    sides: [...s.sides]
      .sort((x, y) => x.position - y.position)
      .map((x) => ({
        id: x.id,
        name: x.name,
        color: x.color,
        score: x.score,
        memberIds: membersOf(s, x.id).map((p) => p.id),
        thinkingDone: x.thinkingDone,
        passed: b?.passed.includes(x.id) ?? false,
        isTurn: b !== null && b.turnSideId === x.id,
        isBidder: b !== null && b.highSideId === x.id,
      })),
    players: s.players
      .filter((p) => !p.removed)
      .map((p) => ({
        id: p.id,
        name: p.name,
        avatarSeed: p.avatarSeed,
        sideId: p.sideId,
        ready: p.ready,
        hostManaged: p.hostManaged,
      })),
    bidding,
    proving: visible ? publicProving(s, revealed) : null,
    outcome: s.round?.outcome ? structuredClone(s.round.outcome) : null,
    timer: s.timer ? { ...s.timer } : null,
    results: s.phase === 'standings' || s.phase === 'finished' ? computeResults(s) : null,
  };
}

/** Offene Einreichungen einer Seite – nur während der (ggf. pausierten) Beweisphase. */
function pendingProofsOf(s: GameState, sideId: string | null): Record<string, PendingProof[]> {
  const p = s.round?.proving;
  if (sideId === null || !p || p.sideId !== sideId || effectivePhase(s) !== 'proving') return {};
  const pending = p.attempts
    .filter((a) => a.verdict === 'pending')
    .map((a) => ({ id: a.id, text: a.text, playerId: a.playerId }));
  return pending.length > 0 ? { [sideId]: pending } : {};
}

/**
 * Spieleransicht für die Mitglieder einer Seite aus einer bereits berechneten öffentlichen Projektion desselben
 * Zustands: `pendingProofsBySide` enthält höchstens die eigene Seite. `sideId: null` (Spieler ohne Seite) → keine.
 */
export function projectPlayersFor(pub: PublicView, s: GameState, sideId: string | null): PlayersView {
  return {
    ...pub,
    pendingProofsBySide: pendingProofsOf(s, sideId),
    notesEditable: { private: notesEditable(s, 'private'), team: notesEditable(s, 'team') },
  };
}

/**
 * Spieleransicht eines Spielers aus der Ansicht seiner Seite – reine Zuordnung ohne Zustand. Zeigt zur Sicherheit
 * nur offene Einreichungen der eigenen Seite, auch wenn die übergebene Ansicht mehr enthielte.
 */
export function playerViewOf(view: PlayersView, playerId: string): PlayerView {
  const sideId = view.players.find((p) => p.id === playerId)?.sideId ?? null;
  const own = sideId === null ? undefined : view.pendingProofsBySide[sideId];
  const b = view.bidding;
  const canBid = view.phase === 'bidding' && sideId !== null && b !== null && b.turnSideId === sideId;
  return {
    ...view,
    pendingProofsBySide: sideId !== null && own ? { [sideId]: own } : {},
    me: {
      playerId,
      sideId,
      canBid,
      canPass: canBid && b.highBid !== null,
      canSubmitProof: view.phase === 'proving' && sideId !== null && view.proving?.sideId === sideId,
      minBid: b?.minNextBid ?? null,
      maxBid: b?.maxBid ?? null,
      notesEditable: {
        private: view.notesEditable.private,
        team: view.notesEditable.team && sideId !== null,
      },
    },
  };
}

/** Spieleransicht direkt aus dem Zustand (REST, Tests). */
export function projectPlayer(s: GameState, playerId: string): PlayerView {
  const sideId = s.players.find((p) => p.id === playerId && !p.removed)?.sideId ?? null;
  return playerViewOf(projectPlayersFor(projectPublic(s), s, sideId), playerId);
}

function pendingMatchFor(s: GameState): Record<string, MatchResult> {
  const p = s.round?.proving;
  if (!p) return {};
  const out: Record<string, MatchResult> = {};
  // Normalfall: der beim Erfassen gespeicherte Abgleich.
  for (const a of p.attempts) if (a.verdict === 'pending') out[a.id] = a.match ?? matchFor(s, a.text);
  return out;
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

export type EventRole = 'host' | 'player' | 'public';

/**
 * Ereignisse eines Kommandos, die eine Rolle erhalten soll. Spieler und Öffentlichkeit bekommen nur
 * `audience: 'public'`. Die Regie bekommt alles; gibt es zu einem Ereignistyp eine Regie-Variante (z. B.
 * `score.adjusted` mit Begründung), entfällt für sie die öffentliche Variante desselben Typs.
 * Erwartet die Ereignisse genau eines Kommandos (`ApplyResult.events`).
 */
export function eventsFor(events: readonly DomainEvent[], role: EventRole): DomainEvent[] {
  if (role !== 'host') return events.filter((e) => e.audience === 'public');
  const hostTypes = new Set(events.filter((e) => e.audience === 'host').map((e) => e.type));
  return events.filter((e) => e.audience === 'host' || !hostTypes.has(e.type));
}
