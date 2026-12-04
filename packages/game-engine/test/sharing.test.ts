import { describe, expect, test } from 'vitest';
import { apply, type Command, type GameState } from '../src/index.ts';
import { answering, as, host, judge, lobby, ok, submit } from './helpers.ts';

/** apply ist rein: der Eingangszustand bleibt unverändert, unveränderliche Teile werden geteilt statt kopiert. */
describe('apply shares immutable parts and never mutates its input', () => {
  const cases: [string, () => GameState, Command, ReturnType<typeof host>][] = [
    ['player.ready', () => lobby(['A', 'B']), { type: 'player.ready', ready: true }, as('A')],
    ['game.start', () => lobby(['A', 'B']), { type: 'game.start' }, host()],
    [
      'answer.submit',
      () => answering(),
      { type: 'answer.submit', text: 'Bayern', noteItemId: null },
      as('A'),
    ],
    [
      'answer.judge',
      () => submit(answering(), 'A', 'Bayern'),
      { type: 'answer.judge', verdict: 'correct', answerId: 'by' },
      host(),
    ],
    ['undo', () => ok(judge(submit(answering(), 'A', 'x'), 'wrong')), { type: 'undo' }, host()],
  ];
  for (const [name, make, cmd, c] of cases) {
    test(name, () => {
      const before = make();
      const copy = structuredClone(before);
      const next = ok(apply(before, cmd, c));
      expect(before).toEqual(copy);
      expect(next.questions).toBe(before.questions);
      expect(next.config).toBe(before.config);
      expect(next.players).not.toBe(before.players);
      // Undo-Einträge sind unveränderlich: übernommene Einträge werden geteilt, nicht kopiert.
      const kept = next.undoStack.filter((e) => before.undoStack.includes(e));
      expect(kept.length).toBe(Math.min(next.undoStack.length, before.undoStack.length));
      if (next.undoStack.length > 0 && before.undoStack.length > 0)
        expect(next.undoStack[0]).toBe(before.undoStack[0]);
    });
  }
});
