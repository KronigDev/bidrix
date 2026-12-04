import { describe, expect, test } from 'vitest';
import type { GameConfig } from '@bidrix/shared';
import {
  apply,
  PHASES,
  TRANSITIONS,
  type Actor,
  type Command,
  type GameState,
  type Phase,
} from '../src/index.ts';
import { BUNDESLAENDER, ctx, FARBEN, lobby, seeded, T0, TOP5_LAENDER } from './helpers.ts';

const TYPES = Object.keys(TRANSITIONS) as Command['type'][];
const TERMINAL_CMDS: Command['type'][] = ['game.end', 'game.abort'];
/** Kommandos, die die Partie voranbringen; werden bevorzugt, damit alle Phasen oft erreicht werden. */
const PROGRESS: Command['type'][] = [
  'game.start',
  'round.intro',
  'thinking.start',
  'thinking.end',
  'bid.place',
  'bid.pass',
  'bid.award',
  'proof.record',
  'proof.judge',
  'proof.submit',
  'proof.end',
  'standings.show',
  'round.next',
  'round.repeat',
  'game.resume',
];
const ANSWER_IDS = [...BUNDESLAENDER.answers, ...FARBEN.answers, ...TOP5_LAENDER.answers]
  .map((a) => a.id)
  .concat(['nope']);

function randomCommand(s: GameState, rnd: () => number): { cmd: Command; actor: Actor } {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const maybe = (p: number) => rnd() < p;
  const playerIds = [...s.players.map((p) => p.id), 'X', 'Y'];
  const sideIds = [...s.sides.map((x) => x.id), 'T3', 'nope'];
  const attemptIds = [...(s.round?.proving?.attempts.map((a) => a.id) ?? []), 'nope'];

  // Meist ein in dieser Phase erlaubtes Kommando; Spielende/Abbruch nur selten, damit Partien weit laufen.
  const allowed = TYPES.filter(
    (t) => TRANSITIONS[t].phases.includes(s.phase) && (!TERMINAL_CMDS.includes(t) || maybe(0.01)),
  );
  const progress = allowed.filter((t) => PROGRESS.includes(t));
  const type =
    maybe(0.5) && progress.length > 0
      ? pick(progress)
      : maybe(0.7) && allowed.length > 0
        ? pick(allowed.filter((t) => t !== 'game.pause' || maybe(0.3)))
        : pick(TYPES);
  const rule = TRANSITIONS[type];
  const role = maybe(0.9) ? pick(rule.roles) : pick(['host', 'player', 'system'] as const);
  const actor: Actor = role === 'player' ? { role, playerId: pick(playerIds) } : { role };
  const hostSide = role === 'host' ? { sideId: pick(sideIds) } : {};

  const amount = pick([1, 2, 3, 4, 5, 8, 16, 0, 1001]);
  const payloads: Partial<Record<Command['type'], Record<string, unknown>>> = {
    'player.add': {
      player: {
        id: pick(['D', 'E', 'A']),
        name: pick(['Neu', '', 'Zoë']),
        avatarSeed: 'x',
        hostManaged: maybe(0.3),
      },
    },
    'player.remove': { playerId: pick(playerIds) },
    'player.rename': { playerId: pick(playerIds), name: pick(['Neu', '', 'x'.repeat(40)]) },
    'player.ready': { ready: maybe(0.5) },
    'player.chooseTeam': { teamId: pick(sideIds) },
    'team.create': { team: { id: pick(['T3', 'T1']), name: pick(['Grün', 'Team Rot']), color: 'lime' } },
    'team.update': { teamId: pick(sideIds), name: pick(['Neu', '']) },
    'team.remove': { teamId: pick(sideIds) },
    'team.assign': { playerId: pick(playerIds), teamId: maybe(0.2) ? null : pick(sideIds) },
    'thinking.done': { done: maybe(0.8) },
    'timer.adjust': { deltaMs: pick([-120_000, -5000, 0, 5000, 30_000]) },
    'bidding.setOpener': { sideId: pick(sideIds) },
    'bid.place': { amount, ...hostSide },
    'bid.pass': { ...hostSide },
    'bid.award': { sideId: pick(sideIds), amount },
    'proof.submit': { text: pick(['Bayern', 'Rot', 'Mallorca', '', 'x'.repeat(250)]) },
    'proof.record': maybe(0.5) ? { text: 'Berlin' } : { text: 'Grün', answerId: pick(ANSWER_IDS) },
    'proof.judge': {
      attemptId: pick(attemptIds),
      verdict: pick(['correct', 'wrong', 'duplicate'] as const),
      ...(maybe(0.8) ? { answerId: pick(ANSWER_IDS) } : {}),
    },
    'proof.strike': { delta: pick([1, 1, -1]) },
    'proof.end': { result: pick(['success', 'failure'] as const) },
    'reveal.one': { answerId: pick(ANSWER_IDS) },
    'score.adjust': { sideId: pick(sideIds), delta: pick([1, -3, 10, 0, 1001]), reason: pick(['Fuzz', '']) },
  };
  const fields: Record<string, unknown> = { type, ...(payloads[type] ?? {}) };
  if (maybe(0.1)) fields.expectedVersion = s.version - (maybe(0.5) ? 1 : 0);
  // Gelegentlich kaputte Payloads.
  if (maybe(0.04)) fields[pick(Object.keys(fields))] = pick([123, null, {}, [], '', true]);
  return { cmd: fields as unknown as Command, actor };
}

const CONFIGS: Partial<GameConfig>[] = [
  { rounds: 2 },
  { teamMode: 'solo', rounds: 2, tieBreak: 'tiebreak_round' },
  { teamMode: 'solo', failurePoints: 'bidder_minus', successPoints: 'bid_plus_extra', bidSeconds: 10 },
  { rounds: 1, tieBreak: 'tiebreak_round', proofSeconds: 60, duplicateIsStrike: true, autoEndThinking: true },
  { teamMode: 'solo', endProofAtTarget: false, maxBid: 'unlimited', openerRule: 'lowest_score' },
];

describe('fuzzing the engine', () => {
  test('2 000 seeded random commands keep the invariants', () => {
    const SEEDS = 10;
    const STEPS = 200;
    let applied = 0;
    let games = 0;
    const seen = new Set<Phase>();
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rnd = seeded(seed);
      const over = CONFIGS[seed % CONFIGS.length] ?? {};
      const fresh = () => lobby(['A', 'B', 'C'], over, [BUNDESLAENDER, FARBEN, TOP5_LAENDER]);
      let s = fresh();
      let now = T0;
      let deltaSum = 0;
      for (let i = 0; i < STEPS; i++) {
        // Nach Spielende gelegentlich eine neue Partie, damit alle Phasen oft erreicht werden.
        if ((s.phase === 'finished' || s.phase === 'aborted') && rnd() < 0.2) {
          games++;
          s = fresh();
          deltaSum = 0;
        }
        now += Math.floor(rnd() * 20_000);
        const { cmd, actor } = randomCommand(s, rnd);
        const before = structuredClone(s);
        const label = `seed ${String(seed)} step ${String(i)} ${cmd.type}`;
        let r: ReturnType<typeof apply> | undefined;
        expect(() => (r = apply(s, cmd, ctx(actor, now, rnd))), label).not.toThrow();
        if (!r) throw new Error('unreachable');
        if (!r.ok) {
          expect(s, label).toEqual(before);
          continue;
        }
        applied++;
        expect(r.state.version, label).toBe(s.version + 1);
        deltaSum += r.scoreDeltas.reduce((a, d) => a + d.delta, 0);
        s = r.state;
        seen.add(s.phase);
        expect(PHASES).toContain(s.phase);
        expect(deltaSum, label).toBe(s.sides.reduce((a, x) => a + x.score, 0));
        for (const e of r.events)
          if (e.type === 'score.adjusted' && e.audience === 'public')
            expect(e.data).not.toHaveProperty('reason');
        if (s.phase === 'paused') expect(s.paused, label).not.toBeNull();
        if (s.phase === 'finished' || s.phase === 'aborted') expect(s.timer, label).toBeNull();
      }
    }
    // Der Fuzzer muss tatsächlich Zustände verändern und die Auflösungsphasen erreichen.
    expect(applied).toBeGreaterThan(500);
    expect(games).toBeGreaterThan(0);
    for (const p of ['bidding', 'proving', 'round_resolution', 'standings'] as const)
      expect(seen).toContain(p);
  }, 60_000);
});
