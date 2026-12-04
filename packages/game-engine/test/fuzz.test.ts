import { describe, expect, test } from 'vitest';
import {
  apply,
  CommandSchema,
  PHASES,
  TRANSITIONS,
  type Actor,
  type Command,
  type GameState,
} from '../src/index.ts';
import { BUNDESLAENDER, ctx, FARBEN, lobby, seeded, T0, TOP5_LAENDER } from './helpers.ts';

const TYPES: Command['type'][] = [
  'player.add',
  'player.remove',
  'player.rename',
  'player.reorder',
  'player.sitOut',
  'player.ready',
  'game.start',
  'round.intro',
  'round.skip',
  'thinking.start',
  'thinking.done',
  'thinking.end',
  'timer.pause',
  'timer.resume',
  'timer.adjust',
  'timer.reset',
  'timer.expire',
  'turns.open',
  'turn.start',
  'turn.switch',
  'turn.skip',
  'answer.submit',
  'answer.record',
  'answer.assign',
  'answer.judge',
  'answer.pass',
  'round.end',
  'reveal.one',
  'reveal.all',
  'standings.show',
  'round.next',
  'round.repeat',
  'score.adjust',
  'game.pause',
  'game.resume',
  'game.end',
  'game.abort',
  'undo',
];

function randomCommand(s: GameState, rnd: () => number): { cmd: Command; actor: Actor } {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const ids = ['A', 'B', 'C', 'D', 'E'];
  const answerIds = [...BUNDESLAENDER.answers, ...FARBEN.answers, ...TOP5_LAENDER.answers]
    .map((a) => a.id)
    .concat(['nope']);
  const terminal = rnd() < 0.95 ? ['game.end', 'game.abort'] : [];
  const allowed = TYPES.filter((t) => TRANSITIONS[t].phases.includes(s.phase) && !terminal.includes(t));
  const type = rnd() < 0.8 && allowed.length > 0 ? pick(allowed) : pick(TYPES);
  const base = rnd() < 0.15 ? { expectedVersion: s.version - (rnd() < 0.5 ? 1 : 0) } : {};
  const full = {
    ...base,
    type,
    playerId: pick(ids),
    name: pick(['Neu', '', 'x'.repeat(40), 'Zoë']),
    avatarSeed: 'seed',
    order: [...ids.slice(0, 3 + Math.floor(rnd() * 3))].sort(() => rnd() - 0.5),
    sittingOut: rnd() < 0.5,
    ready: rnd() < 0.5,
    done: rnd() < 0.8,
    deltaMs: pick([-120_000, -5000, 0, 5000, 30_000]),
    text: pick(['Bayern', 'Mallorca', '', 'Rot', 'Russland', 'x'.repeat(250)]),
    noteItemId: null,
    answerId: rnd() < 0.2 ? null : pick(answerIds),
    verdict: pick(['correct', 'wrong', 'duplicate'] as const),
    delta: pick([1, -2, 0, 5]),
    reason: 'fuzz',
  } as Record<string, unknown>;
  const shape = CommandSchema.options.find((o) => o.shape.type.value === type)?.shape ?? {};
  const fields = Object.fromEntries(
    Object.entries(full).filter(
      ([k]) => k in shape || (k === 'expectedVersion' && 'expectedVersion' in base),
    ),
  );
  if (rnd() < 0.05) fields[pick(Object.keys(fields))] = pick([123, null, {}, [], '', true]);
  const cmd = fields as unknown as Command;
  const role = rnd() < 0.8 ? pick(TRANSITIONS[type].roles) : pick(['host', 'player', 'system'] as const);
  const playerActor: Actor = {
    role: 'player',
    playerId: rnd() < 0.7 ? (s.round?.activePlayerId ?? 'A') : pick(ids),
  };
  const actor: Actor =
    role === 'player'
      ? playerActor
      : role === 'host'
        ? { role: 'host' }
        : rnd() < 0.9
          ? { role: 'system' }
          : pick<Actor>([
              { role: 'host' },
              { role: 'host' },
              { role: 'host' },
              { role: 'system' },
              { role: 'player', playerId: s.round?.activePlayerId ?? 'A' },
              { role: 'player', playerId: pick(ids) },
            ]);
  return { cmd, actor };
}

describe('fuzzing the engine', () => {
  test('300 seeds × 200 random commands keep the invariants', () => {
    let totalApplied = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = seeded(seed);
      let s = lobby(
        ['A', 'B', 'C'],
        {
          rounds: 2,
          wrongPenalty: seed % 3,
          mode: (['classic', 'round_robin', 'ranking'] as const)[seed % 3],
        },
        [BUNDESLAENDER, FARBEN, TOP5_LAENDER],
      );
      let now = T0;
      let deltaSum = 0;
      let applied = 0;
      const perPlayer = new Map<string, number>();
      for (let i = 0; i < 200; i++) {
        now += Math.floor(rnd() * 40_000);
        const { cmd, actor } = randomCommand(s, rnd);
        const before = structuredClone(s);
        const r = apply(s, cmd, ctx(actor, now, rnd));
        if (!r.ok) {
          expect(s).toEqual(before);
          continue;
        }
        applied++;
        expect(r.state.version).toBe(s.version + 1);
        deltaSum += r.scoreDeltas.reduce((a, d) => a + d.delta, 0);
        for (const d of r.scoreDeltas) perPlayer.set(d.playerId, (perPlayer.get(d.playerId) ?? 0) + d.delta);
        s = r.state;
        expect(PHASES).toContain(s.phase);
        expect(deltaSum, `seed ${seed} step ${i} ${cmd.type}`).toBe(
          s.players.reduce((a, p) => a + p.score, 0),
        );
        for (const p of r.state.players)
          expect(perPlayer.get(p.id) ?? 0, `seed ${seed} player ${p.id}`).toBe(p.score);
        const active = s.round?.activePlayerId ?? null;
        if (active !== null) expect(s.players.some((p) => p.id === active && !p.removed)).toBe(true);
        if (s.phase === 'paused') expect(s.paused).not.toBeNull();
      }
      totalApplied += applied;
    }
    // Der Fuzzer muss tatsächlich Zustände verändern, nicht nur Ablehnungen produzieren.
    expect(totalApplied).toBeGreaterThan(8000);
  }, 120_000);
});
