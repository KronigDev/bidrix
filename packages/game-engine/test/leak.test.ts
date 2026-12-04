import { describe, expect, test } from 'vitest';
import {
  apply,
  projectPlayer,
  projectPlayerFrom,
  projectPublic,
  type Command,
  type Ctx,
  type GameState,
} from '../src/index.ts';
import { as, BUNDESLAENDER, FARBEN, host, lobby, ok, step, sys, T0 } from './helpers.ts';

function secretForms(s: GameState): string[] {
  const q = s.round ? s.questions[s.round.questionIndex] : undefined;
  const revealed = new Set(s.round?.reveals.map((r) => r.answerId) ?? []);
  const all = s.questions.flatMap((qq) => qq.answers.map((a) => ({ a, current: qq === q })));
  return all
    .filter(({ a, current }) => !current || !revealed.has(a.id))
    .flatMap(({ a }) => [a.text, ...a.aliases]);
}

function assertNoLeak(s: GameState, label: string): void {
  const pub = projectPublic(s);
  // Der Server berechnet die öffentliche Projektion einmal pro Broadcast und ergänzt nur `me`.
  const shared = s.players.map((p) => projectPlayerFrom(pub, s, p.id));
  for (const [i, p] of s.players.entries()) {
    expect(shared[i], `${label}: shared view of ${p.id}`).toEqual(projectPlayer(s, p.id));
    expect(shared[i]?.me.playerId).toBe(p.id);
  }
  const views = [pub, ...s.players.map((p) => projectPlayer(s, p.id)), ...shared];
  for (const v of views) {
    const json = JSON.stringify(v).toLowerCase();
    for (const form of secretForms(s)) {
      const re = new RegExp(
        `(^|[^\\p{L}])${form.toLowerCase().replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}($|[^\\p{L}])`,
        'u',
      );
      expect(re.test(json), `${label}: "${form}" leaked`).toBe(false);
    }
  }
}

describe('secret answers never reach players or the public', () => {
  test('through every phase of a game', () => {
    let s = lobby(['A', 'B', 'C'], { rounds: 2 }, [BUNDESLAENDER, FARBEN]);
    const run = (cmd: Command, c: Ctx = host()) => {
      s = ok(apply(s, cmd, c));
      assertNoLeak(s, `${cmd.type} → ${s.phase}`);
    };
    assertNoLeak(s, 'lobby');
    run({ type: 'player.ready', ready: true }, as('A'));
    run({ type: 'game.start' });
    run({ type: 'round.intro' });
    run({ type: 'thinking.start' });
    run({ type: 'thinking.done', done: true }, as('B'));
    run({ type: 'game.pause' });
    run({ type: 'game.resume' });
    run({ type: 'thinking.end' });
    run({ type: 'turns.open' });
    run({ type: 'turn.start', playerId: 'A' });
    run({ type: 'answer.submit', text: 'Freistaat Bayern', noteItemId: null }, as('A'));
    run({ type: 'answer.assign', answerId: 'by' });
    run({ type: 'answer.judge', verdict: 'correct', answerId: 'by' });
    run({ type: 'answer.submit', text: 'Mallorca', noteItemId: null }, as('A'));
    run({ type: 'answer.judge', verdict: 'wrong', answerId: null });
    run({ type: 'answer.record', text: 'Hamburg' });
    run({ type: 'answer.judge', verdict: 'correct', answerId: 'hh' });
    run({ type: 'undo' });
    run({ type: 'turn.skip' });
    s = ok(apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 10 * 60_000)));
    assertNoLeak(s, 'timeout');
    run({ type: 'round.end' });
    run({ type: 'reveal.one', answerId: 'sl' });
    run({ type: 'standings.show' });
    run({ type: 'round.next' });
    run({ type: 'round.intro' });
    run({ type: 'game.end' });
    expect(s.phase).toBe('finished');
  });

  test('after reveal.all the answers may be shown', () => {
    let s = step(lobby(), { type: 'game.start' });
    for (const t of ['round.intro', 'thinking.start', 'thinking.end', 'turns.open'] as const)
      s = step(s, { type: t });
    s = step(step(s, { type: 'round.end' }), { type: 'reveal.all' });
    expect(JSON.stringify(projectPublic(s))).toContain('Thüringen');
  });
});
