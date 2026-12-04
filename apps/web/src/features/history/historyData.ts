import { TEAM_COLORS, type TeamColor } from '@bidrix/shared';

/**
 * Form der Spielhistorie aus `game_history` (Server: `historyPayload`, `computeResults`). Beide Spalten sind JSONB;
 * ältere oder unvollständige Einträge werden toleriert statt zu zerbrechen – fehlende Felder bleiben `null`/leer.
 */
export interface HistoryItem {
  id: string;
  roomName: string;
  questionSetTitle: string;
  playedAt: string;
  mode: string;
  rounds: number;
  results: unknown;
  payload?: unknown;
  host: string | null;
}

export interface Standing {
  key: string;
  name: string;
  color: TeamColor | null;
  score: number;
  rank: number;
  members: string[];
  winner: boolean;
}

export interface HistoryBid {
  name: string;
  /** `null` = Pass */
  amount: number | null;
  timeout: boolean;
  award: boolean;
}

export interface HistoryRound {
  prompt: string;
  bid: number | null;
  bidderName: string | null;
  result: 'success' | 'failure' | null;
  tiebreak: boolean;
  correct: number | null;
  strikes: number | null;
  reason: 'target' | 'strikes' | 'timeout' | 'host' | null;
  bids: HistoryBid[];
  awards: { name: string; points: number }[];
}

export interface GameDetails {
  standings: Standing[];
  rounds: HistoryRound[];
  maxStrikes: number | null;
  tie: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const color = (v: unknown): TeamColor | null =>
  typeof v === 'string' && (TEAM_COLORS as readonly string[]).includes(v) ? (v as TeamColor) : null;
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | null =>
  typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : null;

/** Endstand mit geteilten Rängen (gleiche Punkte = gleicher Rang, wie `computeResults`). */
export function standingsOf(results: unknown): { standings: Standing[]; tie: boolean } {
  const r = isObj(results) ? results : {};
  const winners = new Set(list(r.winners).filter((w): w is string => typeof w === 'string'));
  const standings = list(r.rows).flatMap((row, i): Standing[] => {
    if (!isObj(row)) return [];
    const name = str(row.name);
    const score = num(row.score);
    if (name === null || score === null) return [];
    const key = str(row.sideId) ?? String(i);
    return [
      {
        key,
        name,
        color: color(row.color),
        score,
        rank: num(row.rank) ?? i + 1,
        members: list(row.memberNames).filter((m): m is string => typeof m === 'string'),
        winner: winners.has(key),
      },
    ];
  });
  return { standings, tie: r.tie === true };
}

function roundOf(raw: unknown): HistoryRound | null {
  if (!isObj(raw)) return null;
  return {
    prompt: str(raw.prompt) ?? '',
    bid: num(raw.bid),
    bidderName: str(raw.bidderName),
    result: oneOf(raw.result, ['success', 'failure'] as const),
    tiebreak: raw.tiebreak === true,
    correct: num(raw.correct),
    strikes: num(raw.strikes),
    reason: oneOf(raw.reason, ['target', 'strikes', 'timeout', 'host'] as const),
    bids: list(raw.bids).flatMap((b): HistoryBid[] =>
      isObj(b) && typeof b.name === 'string'
        ? [{ name: b.name, amount: num(b.amount), timeout: b.timeout === true, award: b.award === true }]
        : [],
    ),
    awards: list(raw.awards).flatMap((a) =>
      isObj(a) && typeof a.name === 'string' && num(a.points) !== null
        ? [{ name: a.name, points: num(a.points) ?? 0 }]
        : [],
    ),
  };
}

export function detailsOf(item: Pick<HistoryItem, 'results' | 'payload'>): GameDetails {
  const { standings, tie } = standingsOf(item.results);
  const p = isObj(item.payload) ? item.payload : {};
  return {
    standings,
    tie,
    maxStrikes: num(p.maxStrikes),
    rounds: list(p.rounds).flatMap((r) => {
      const round = roundOf(r);
      return round ? [round] : [];
    }),
  };
}

/** Farbe einer Seite über ihren Namen (Namen sind je Spiel eindeutig). */
export function colorByName(standings: Standing[]): (name: string | null) => TeamColor | null {
  const map = new Map(standings.map((s) => [s.name, s.color]));
  return (name) => (name === null ? null : (map.get(name) ?? null));
}
