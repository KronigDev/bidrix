import type { ErrorCode } from '@bidrix/shared';
import {
  EngineError,
  type Ctx,
  type DomainEvent,
  type GameState,
  type PlayerState,
  type RoundState,
  type ScoreDelta,
  type ScoreReason,
} from './types.ts';

/** Sammelt Nebenprodukte eines Kommandos. */
export class Out {
  readonly events: DomainEvent[] = [];
  readonly scoreDeltas: ScoreDelta[] = [];
  private readonly now: number;
  constructor(now: number) {
    this.now = now;
  }
  event(type: string, data: Record<string, unknown> = {}, audience: 'host' | 'public' = 'public'): void {
    this.events.push({ type, audience, at: this.now, data });
  }
}

export function fail(code: ErrorCode, message?: string): never {
  throw new EngineError(code, message);
}

export function player(s: GameState, id: string): PlayerState {
  const p = s.players.find((x) => x.id === id && !x.removed);
  if (!p) fail('NOT_FOUND', `Spieler ${id} nicht gefunden`);
  return p;
}

export function activePlayers(s: GameState): PlayerState[] {
  return s.players.filter((p) => !p.removed);
}

/** Spieler, die in der aktuellen Runde antworten dürfen. */
export function eligible(s: GameState): PlayerState[] {
  const tb = s.tiebreakPlayerIds;
  return s.players.filter((p) => !p.removed && !p.sittingOut && (tb === null || tb.includes(p.id)));
}

export function round(s: GameState): RoundState {
  if (!s.round) fail('INVALID_TRANSITION', 'Keine aktive Runde');
  return s.round;
}

export function actorPlayerId(ctx: Ctx): string {
  if (ctx.actor.role !== 'player') fail('FORBIDDEN');
  return ctx.actor.playerId;
}

export function addScore(
  s: GameState,
  out: Out,
  playerId: string,
  delta: number,
  reason: ScoreReason,
  attemptId: string | null = null,
): void {
  if (delta === 0) return;
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return;
  p.score += delta;
  out.scoreDeltas.push({ playerId, delta, reason, roundIndex: s.round?.index ?? null, attemptId });
}

export const NAME_MAX = 32;

export function cleanName(name: string): string {
  const n = name.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  if (n.length < 1 || n.length > NAME_MAX) fail('INVALID_PAYLOAD', 'Name muss 1–32 Zeichen lang sein');
  return n;
}
