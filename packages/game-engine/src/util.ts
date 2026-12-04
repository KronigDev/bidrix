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
  type SideState,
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

export function side(s: GameState, id: string): SideState {
  const x = s.sides.find((t) => t.id === id);
  if (!x) fail('NOT_FOUND', `Seite ${id} nicht gefunden`);
  return x;
}

export function round(s: GameState): RoundState {
  if (!s.round) fail('INVALID_TRANSITION', 'Keine aktive Runde');
  return s.round;
}

export function actorPlayerId(ctx: Ctx): string {
  if (ctx.actor.role !== 'player') fail('FORBIDDEN');
  return ctx.actor.playerId;
}

/** Bucht Punkte auf eine Seite und protokolliert die Buchung. */
export function addScore(
  s: GameState,
  out: Out,
  sideId: string,
  delta: number,
  reason: ScoreReason,
  attemptId: string | null = null,
): void {
  if (delta === 0) return;
  const x = s.sides.find((t) => t.id === sideId);
  if (!x) return;
  x.score += delta;
  out.scoreDeltas.push({ sideId, delta, reason, roundIndex: s.round?.index ?? null, attemptId });
}

export const NAME_MAX = 32;

function normalizeName(name: string, max: number): string {
  const n = name.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  if (n.length < 1 || n.length > max) fail('INVALID_PAYLOAD', `Name muss 1–${String(max)} Zeichen lang sein`);
  return n;
}

export function cleanName(name: string): string {
  return normalizeName(name, NAME_MAX);
}

export const TEAM_NAME_MAX = 40;

export function cleanTeamName(name: string): string {
  return normalizeName(name, TEAM_NAME_MAX);
}
