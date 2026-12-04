import { describe, expect, test } from 'vitest';
import type { Question } from '@bidrix/shared';
import { apply, createGame, shuffleWithSeed } from '../src/index.ts';
import { BUNDESLAENDER, config, ctx, FARBEN, lobby, ok, seeded, step, T0, TOP5_LAENDER } from './helpers.ts';

const many: Question[] = Array.from({ length: 8 }, (_, i) => ({ ...FARBEN, id: `q${String(i)}` }));
const ids = (qs: readonly Question[]) => qs.map((q) => q.id);

describe('question selection', () => {
  test('without a selection the game uses every question in set order', () => {
    const s = createGame({
      id: 'g',
      config: config(),
      questions: [BUNDESLAENDER, FARBEN, TOP5_LAENDER],
      now: T0,
    });
    expect(ids(s.questions)).toEqual(['q-bl', 'q-rgb', 'q-top5']);
    expect(s.questionSeed).toBeNull();
  });

  test('the game plays exactly the selected questions in the selected order', () => {
    const s = createGame({
      id: 'g',
      config: config({ rounds: 2, questionIds: ['q-top5', 'q-bl'] }),
      questions: [BUNDESLAENDER, FARBEN, TOP5_LAENDER],
      now: T0,
    });
    expect(ids(s.questions)).toEqual(['q-top5', 'q-bl']);
    const started = step(lobby(['A', 'B'], { rounds: 2, questionIds: ['q-top5', 'q-bl'] }), {
      type: 'game.start',
    });
    expect(started.questions[started.round?.questionIndex ?? -1]?.id).toBe('q-top5');
  });

  test('selected ids missing from a newer set version are skipped', () => {
    const s = createGame({
      id: 'g',
      config: config({ rounds: 1, questionIds: ['gone', 'q-rgb'] }),
      questions: [BUNDESLAENDER, FARBEN],
      now: T0,
    });
    expect(ids(s.questions)).toEqual(['q-rgb']);
  });
});

describe('shuffling questions', () => {
  const start = (random: () => number, over = {}) =>
    apply(
      lobby(['A', 'B'], { shuffleQuestions: true, ...over }, many),
      { type: 'game.start' },
      ctx({ role: 'host' }, T0, random),
    );

  test('game.start shuffles with a seed drawn from ctx.random and stores the seed', () => {
    const s = ok(start(seeded(7)));
    expect(s.questionSeed).toEqual(expect.any(Number));
    expect(ids(s.questions)).not.toEqual(ids(many));
    expect([...ids(s.questions)].sort()).toEqual([...ids(many)].sort());
    // Der gespeicherte Seed reproduziert die Reihenfolge – Wiederherstellung braucht keinen Zufall.
    expect(ids(shuffleWithSeed(many, s.questionSeed ?? -1))).toEqual(ids(s.questions));
    expect(s.round?.questionIndex).toBe(0);
  });

  test('the same random source gives the same order; another one a different order', () => {
    expect(ids(ok(start(seeded(7))).questions)).toEqual(ids(ok(start(seeded(7))).questions));
    expect(ids(ok(start(seeded(7))).questions)).not.toEqual(ids(ok(start(seeded(8))).questions));
  });

  test('shuffling applies to the selection only', () => {
    const s = ok(start(seeded(3), { rounds: 3, questionIds: ['q5', 'q1', 'q3'] }));
    expect([...ids(s.questions)].sort()).toEqual(['q1', 'q3', 'q5']);
  });

  test('without shuffling the order stays and no seed is drawn', () => {
    let calls = 0;
    const s = ok(
      apply(
        lobby(['A', 'B'], {}, many),
        { type: 'game.start' },
        ctx({ role: 'host' }, T0, () => {
          calls++;
          return 0.5;
        }),
      ),
    );
    expect(ids(s.questions)).toEqual(ids(many));
    expect(s.questionSeed).toBeNull();
    expect(calls).toBe(0);
  });

  test('shuffleWithSeed is a pure permutation', () => {
    const input = [...many];
    const out = shuffleWithSeed(input, 12345);
    expect(ids(input)).toEqual(ids(many));
    expect(out).toHaveLength(many.length);
    expect(ids(shuffleWithSeed(input, 12345))).toEqual(ids(out));
  });
});
