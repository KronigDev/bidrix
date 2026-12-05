import { describe, expect, test } from 'vitest';
import { apply, TRANSITIONS, type Command, type GameState } from '../src/index.ts';
import { expectError, host, lobby, run, step, teamsProving, toBidding } from './helpers.ts';

const score = (s: GameState, id: string) => s.sides.find((x) => x.id === id)?.score;
const resolved = () => step(teamsProving(4), { type: 'proof.end', result: 'success' });

describe('undo boundaries', () => {
  const BARRIERS = [
    'game.start',
    'round.intro',
    'round.skip',
    'thinking.start',
    'round.next',
    'round.repeat',
    'game.end',
    'game.abort',
  ];

  test('barrier commands are not reversible themselves', () => {
    for (const t of BARRIERS) expect(TRANSITIONS[t as Command['type']].reversible, t).toBe(false);
  });

  test('each barrier empties the undo stack', () => {
    const withStack = (s: GameState) =>
      step(s, { type: 'score.adjust', sideId: 'T1', delta: 1, reason: 'Test' });
    const prep = step(lobby(), { type: 'game.start' });
    const intro = step(prep, { type: 'round.intro' });
    const standings = step(resolved(), { type: 'standings.show' });
    const cases: [GameState, Command][] = [
      [withStack(prep), { type: 'round.intro' }],
      [withStack(prep), { type: 'round.skip' }],
      [withStack(intro), { type: 'thinking.start' }],
      [withStack(standings), { type: 'round.next' }],
      [withStack(standings), { type: 'round.repeat' }],
      [withStack(resolved()), { type: 'round.repeat' }],
      [withStack(resolved()), { type: 'game.end' }],
      [withStack(resolved()), { type: 'game.abort' }],
    ];
    for (const [s, cmd] of cases) {
      expect(s.undoStack.length, cmd.type).toBeGreaterThan(0);
      const t = step(s, cmd);
      expect(t.undoStack, cmd.type).toEqual([]);
      if (t.phase !== 'aborted' && t.phase !== 'finished')
        expectError(apply(t, { type: 'undo' }, host()), 'NOTHING_TO_UNDO');
    }
  });
});

describe('undo of resolution commands', () => {
  test('standings.show → back to round_resolution, the round score is dropped', () => {
    const s = step(step(resolved(), { type: 'standings.show' }), { type: 'undo' });
    expect(s.phase).toBe('round_resolution');
    expect(s.roundScores).toEqual([]);
  });

  test('reveal.one and reveal.all are undone one by one', () => {
    const s = run(resolved(), { type: 'reveal.one', answerId: 'by' }, { type: 'reveal.all' });
    const one = step(s, { type: 'undo' });
    expect(one.round?.reveals.map((r) => r.answerId)).toEqual(['by']);
    const none = step(one, { type: 'undo' });
    expect(none.round?.reveals).toEqual([]);
  });

  test('round.end → back to bidding', () => {
    const b = toBidding(['A', 'B', 'C'], {});
    const s = step(step(b, { type: 'round.end' }), { type: 'undo' });
    expect(s.phase).toBe('bidding');
    expect(s.round?.bidding).toEqual(b.round?.bidding);
  });

  test('score.adjust is undone with a compensating undo delta', () => {
    const adj = step(resolved(), { type: 'score.adjust', sideId: 'T2', delta: 7, reason: 'Korrektur' });
    const r = apply(adj, { type: 'undo' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('round_resolution');
    expect(score(r.state, 'T2')).toBe(0);
    expect(r.scoreDeltas).toEqual([
      { sideId: 'T2', delta: -7, reason: 'undo', roundIndex: 0, attemptId: null },
    ]);
  });

  test('after the game is finished neither score.adjust nor undo is allowed', () => {
    const fin = step(resolved(), { type: 'game.end' });
    expectError(
      apply(fin, { type: 'score.adjust', sideId: 'T2', delta: 7, reason: 'Korrektur' }, host()),
      'INVALID_TRANSITION',
    );
    expectError(apply(fin, { type: 'undo' }, host()), 'INVALID_TRANSITION');
  });

  test('proof.end can be undone from round_resolution (scores reverted)', () => {
    const r = apply(resolved(), { type: 'undo' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('proving');
    expect(score(r.state, 'T1')).toBe(0);
    expect(r.scoreDeltas.map((d) => [d.sideId, d.delta, d.reason])).toEqual([['T1', -4, 'undo']]);
  });
});
