import { expect } from 'vitest';
import { GameConfigSchema, type GameConfig, type Question } from '@bidrix/shared';
import { apply, createGame } from '../src/index.ts';
import type { Actor, ApplyResult, Command, Ctx, GameState } from '../src/index.ts';

export const T0 = 1_000_000;

const plain = (id: string, text: string, aliases: string[] = []) => ({
  id,
  text,
  aliases,
  points: null,
  rank: null,
});

export const BUNDESLAENDER: Question = {
  id: 'q-bl',
  prompt: 'Nenne alle 16 deutschen Bundesländer.',
  category: 'Deutschland',
  description: null,
  hints: ['Drei davon sind Stadtstaaten.'],
  source: null,
  asOf: null,
  ordered: false,
  mediaRef: null,
  answers: [
    plain('bw', 'Baden-Württemberg'),
    plain('by', 'Bayern', ['Freistaat Bayern']),
    plain('be', 'Berlin'),
    plain('bb', 'Brandenburg'),
    plain('hb', 'Bremen'),
    plain('hh', 'Hamburg'),
    plain('he', 'Hessen'),
    plain('mv', 'Mecklenburg-Vorpommern'),
    plain('ni', 'Niedersachsen'),
    plain('nw', 'Nordrhein-Westfalen', ['NRW']),
    plain('rp', 'Rheinland-Pfalz'),
    plain('sl', 'Saarland'),
    plain('sn', 'Sachsen'),
    plain('st', 'Sachsen-Anhalt'),
    plain('sh', 'Schleswig-Holstein'),
    plain('th', 'Thüringen'),
  ],
};

export const TOP5_LAENDER: Question = {
  id: 'q-top5',
  prompt: 'Nenne die fünf flächengrößten Staaten.',
  category: 'Geografie',
  description: null,
  hints: [],
  source: null,
  asOf: null,
  ordered: true,
  mediaRef: null,
  answers: ['Russland', 'Kanada', 'USA', 'China', 'Brasilien'].map((t, i) => ({
    id: `r${i + 1}`,
    text: t,
    aliases: [],
    points: null,
    rank: i + 1,
  })),
};

export const FARBEN: Question = {
  id: 'q-rgb',
  prompt: 'Nenne die drei additiven Grundfarben.',
  category: 'Wissenschaft',
  description: null,
  hints: [],
  source: null,
  asOf: null,
  ordered: false,
  mediaRef: null,
  answers: [plain('r', 'Rot'), plain('g', 'Grün'), plain('b', 'Blau')],
};

/** Deterministischer Zufall (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let ids = 0;
export function ctx(actor: Actor, now = T0, random = seeded(42)): Ctx {
  return { now, actor, random, newId: () => `id-${++ids}` };
}
export const host = (now = T0): Ctx => ctx({ role: 'host' }, now);
export const sys = (now = T0): Ctx => ctx({ role: 'system' }, now);
export const as = (playerId: string, now = T0): Ctx => ctx({ role: 'player', playerId }, now);

export function config(over: Partial<GameConfig> = {}): GameConfig {
  return GameConfigSchema.parse({ turnOrder: 'join', ...over });
}

export function ok(r: ApplyResult): GameState {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.state;
}

export function step(state: GameState, cmd: Command, c: Ctx = host()): GameState {
  return ok(apply(state, cmd, c));
}

export function expectError(r: ApplyResult, code: string): void {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toBe(code);
}

export function lobby(
  names: string[] = ['A', 'B', 'C'],
  over: Partial<GameConfig> = {},
  questions: Question[] = [BUNDESLAENDER, FARBEN, TOP5_LAENDER],
): GameState {
  let s = createGame({ id: 'g1', config: config(over), questions, now: T0 });
  for (const n of names)
    s = step(s, { type: 'player.add', playerId: n, name: `Spieler ${n}`, avatarSeed: n }, sys());
  return s;
}

/** Spiel bis zur Antwortphase von Runde 1 mit A als aktivem Spieler. */
export function answering(over: Partial<GameConfig> = {}, questions?: Question[]): GameState {
  let s = lobby(['A', 'B', 'C'], over, questions);
  for (const c of [
    { type: 'game.start' },
    { type: 'round.intro' },
    { type: 'thinking.start' },
    { type: 'thinking.end' },
    { type: 'turns.open' },
  ] as Command[]) {
    s = step(s, c);
  }
  return step(s, { type: 'turn.start', playerId: 'A' });
}

export function submit(s: GameState, playerId: string, text: string, now = T0): GameState {
  return step(s, { type: 'answer.submit', text, noteItemId: null }, as(playerId, now));
}

export function judge(
  s: GameState,
  verdict: 'correct' | 'wrong' | 'duplicate',
  answerId: string | null = null,
  now = T0,
): ApplyResult {
  return apply(s, { type: 'answer.judge', verdict, answerId }, host(now));
}
