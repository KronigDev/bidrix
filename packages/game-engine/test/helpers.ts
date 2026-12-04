import { expect } from 'vitest';
import { GameConfigSchema, type GameConfig, type Question, type TeamColor } from '@bidrix/shared';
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
    id: `r${String(i + 1)}`,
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

export const QUESTIONS: Question[] = [BUNDESLAENDER, FARBEN, TOP5_LAENDER];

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
  return { now, actor, random, newId: () => `id-${String(++ids)}` };
}
/** Kontext für einen Akteur (`'host'`, `'system'` oder eine Spieler-ID). */
export function ctxFor(actor: Actor | string, now = T0): Ctx {
  if (typeof actor !== 'string') return ctx(actor, now);
  if (actor === 'host') return ctx({ role: 'host' }, now);
  if (actor === 'system') return ctx({ role: 'system' }, now);
  return ctx({ role: 'player', playerId: actor }, now);
}
export const host = (now = T0): Ctx => ctx({ role: 'host' }, now);
export const sys = (now = T0): Ctx => ctx({ role: 'system' }, now);
export const as = (playerId: string, now = T0): Ctx => ctx({ role: 'player', playerId }, now);

export function config(over: Partial<GameConfig> = {}): GameConfig {
  return GameConfigSchema.parse(over);
}

export function ok(r: ApplyResult): GameState {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}${r.message ? `: ${r.message}` : ''}`);
  return r.state;
}

export function step(state: GameState, cmd: Command, c: Ctx = host()): GameState {
  return ok(apply(state, cmd, c));
}

export function expectError(r: ApplyResult, code: string): void {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toBe(code);
}

/** Ein Schritt für `run`: Kommando der Regie oder `[Kommando, Kontext]`. */
export type Step = Command | [Command, Ctx];

/** Wendet Kommandos nacheinander an; wirft beim ersten Fehler. */
export function run(state: GameState, ...steps: Step[]): GameState {
  let s = state;
  for (const st of steps) s = Array.isArray(st) ? step(s, st[0], st[1]) : step(s, st);
  return s;
}

/** Leeres Spiel in der Lobby (ohne Spieler und Teams). */
export function newGame(over: Partial<GameConfig> = {}, questions: Question[] = QUESTIONS): GameState {
  return createGame({ id: 'g1', config: config(over), questions, now: T0 });
}

export const addPlayer = (id: string, hostManaged = false): Command => ({
  type: 'player.add',
  player: { id, name: `Spieler ${id}`, avatarSeed: id, hostManaged },
});

export const createTeam = (id: string, name: string, color: TeamColor): Command => ({
  type: 'team.create',
  team: { id, name, color },
});

/** Spieler per System (eigenes Gerät) hinzufügen. */
export function withPlayers(s: GameState, names: string[]): GameState {
  return run(s, ...names.map((n): Step => [addPlayer(n), sys()]));
}

/**
 * Lobby mit Spielern. Im Teammodus (Standard) zusätzlich zwei Teams `T1` (Rot/coral) und `T2` (Blau/azure); die
 * Spieler werden abwechselnd zugeordnet. Im Einzelmodus nur die Spieler.
 */
export function lobby(
  names: string[] = ['A', 'B', 'C'],
  over: Partial<GameConfig> = {},
  questions: Question[] = QUESTIONS,
): GameState {
  let s = withPlayers(newGame(over, questions), names);
  if (s.config.teamMode === 'teams') {
    s = run(s, createTeam('T1', 'Team Rot', 'coral'), createTeam('T2', 'Team Blau', 'azure'));
    s = run(
      s,
      ...names.map((n, i): Command => ({
        type: 'team.assign',
        playerId: n,
        teamId: i % 2 === 0 ? 'T1' : 'T2',
      })),
    );
  }
  return s;
}

/** Spiel gestartet, Bietphase der ersten Runde (Bundesländer). */
export function toBidding(
  names: string[],
  over: Partial<GameConfig>,
  questions: Question[] = [BUNDESLAENDER, FARBEN],
): GameState {
  return run(
    lobby(names, over, questions),
    { type: 'game.start' },
    { type: 'round.intro' },
    { type: 'thinking.start' },
    { type: 'thinking.end' },
  );
}

/** Teams T1 (A, C) und T2 (B); T1 bietet `bid`, T2 passt → Beweisphase für T1. */
export function teamsProving(
  bid = 4,
  over: Partial<GameConfig> = {},
  questions: Question[] = [BUNDESLAENDER, FARBEN],
): GameState {
  return run(
    toBidding(['A', 'B', 'C'], over, questions),
    [{ type: 'bid.place', amount: bid }, as('A')],
    [{ type: 'bid.pass' }, as('B')],
  );
}

/** Einzelmodus A, B, C; A bietet `bid`, B und C passen → Beweisphase für A. */
export function soloProving(bid = 5, over: Partial<GameConfig> = {}): GameState {
  return run(
    toBidding(['A', 'B', 'C'], { teamMode: 'solo', ...over }),
    [{ type: 'bid.place', amount: bid }, as('A')],
    [{ type: 'bid.pass' }, as('B')],
    [{ type: 'bid.pass' }, as('C')],
  );
}
