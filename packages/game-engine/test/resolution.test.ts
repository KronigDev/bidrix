import { describe, expect, test } from 'vitest';
import type { GameConfig, Question } from '@bidrix/shared';
import { apply, computeResults, type Command, type GameState } from '../src/index.ts';
import {
  as,
  BUNDESLAENDER,
  expectError,
  FARBEN,
  host,
  lobby,
  QUESTIONS,
  run,
  step,
  teamsProving,
  toBidding,
  TOP5_LAENDER,
} from './helpers.ts';

const FARBEN2: Question = { ...FARBEN, id: 'q-rgb2' };

const score = (s: GameState, id: string) => s.sides.find((x) => x.id === id)?.score;

/** Spielt eine Runde ab `round_prep` per Zuschlag bis in den Stand (`standings`). */
function playRound(s: GameState, sideId: string, amount: number, result: 'success' | 'failure'): GameState {
  return run(
    s,
    { type: 'round.intro' },
    { type: 'thinking.start' },
    { type: 'thinking.end' },
    { type: 'bid.award', sideId, amount },
    { type: 'proof.end', result },
    { type: 'standings.show' },
  );
}

/** Einzelmodus A, B, C; gestartet in `round_prep`. */
function soloStarted(over: Partial<GameConfig> = {}, questions: Question[] = QUESTIONS): GameState {
  return step(lobby(['A', 'B', 'C'], { teamMode: 'solo', ...over }, questions), { type: 'game.start' });
}

/** Teams: T1 beweist 4 erfolgreich → `round_resolution`. */
const resolved = (over: Partial<GameConfig> = {}) =>
  step(teamsProving(4, over), { type: 'proof.end', result: 'success' });

describe('round.end', () => {
  test.each(['round_intro', 'thinking', 'bidding'] as const)(
    'from %s → round_resolution without scoring',
    (phase) => {
      const bidding = toBidding(['A', 'B', 'C'], {});
      const intro = run(lobby(), { type: 'game.start' }, { type: 'round.intro' });
      const s =
        phase === 'round_intro'
          ? intro
          : phase === 'thinking'
            ? step(intro, { type: 'thinking.start' })
            : bidding;
      const r = apply(s, { type: 'round.end' }, host());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.state.phase).toBe('round_resolution');
      expect(r.state.round?.outcome).toBeNull();
      expect(r.state.timer).toBeNull();
      expect(r.scoreDeltas).toEqual([]);
    },
  );

  test('not allowed in proving or for players', () => {
    expectError(apply(teamsProving(), { type: 'round.end' }, host()), 'INVALID_TRANSITION');
    expectError(apply(toBidding(['A', 'B', 'C'], {}), { type: 'round.end' }, as('A')), 'FORBIDDEN');
  });
});

describe('reveal', () => {
  test('reveal.one reveals without a side and without points', () => {
    const r = apply(resolved(), { type: 'reveal.one', answerId: 'by' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.round?.reveals).toContainEqual(
      expect.objectContaining({ answerId: 'by', bySideId: null }),
    );
    expect(r.scoreDeltas).toEqual([]);
    expect(r.events.map((e) => e.type)).toContain('answer.revealed');
  });

  test('unknown answer → NOT_FOUND, revealed answer → ALREADY_REVEALED', () => {
    const s = step(resolved(), { type: 'reveal.one', answerId: 'by' });
    expectError(apply(s, { type: 'reveal.one', answerId: 'nope' }, host()), 'NOT_FOUND');
    expectError(apply(s, { type: 'reveal.one', answerId: 'by' }, host()), 'ALREADY_REVEALED');
  });

  test('reveal.all reveals every remaining answer once', () => {
    const s = run(resolved(), { type: 'reveal.one', answerId: 'by' }, { type: 'reveal.all' });
    const ids = s.round?.reveals.map((x) => x.answerId) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(BUNDESLAENDER.answers.map((a) => a.id).sort());
  });

  test('only in round_resolution', () => {
    expectError(apply(teamsProving(), { type: 'reveal.all' }, host()), 'INVALID_TRANSITION');
  });
});

describe('standings and round.next', () => {
  test('standings.show records the scores of all sides after the round', () => {
    const s = step(resolved(), { type: 'standings.show' });
    expect(s.phase).toBe('standings');
    expect(s.roundScores).toEqual([{ roundIndex: 0, questionIndex: 0, scores: { T1: 4, T2: 0 } }]);
  });

  test('round.next marks the question as used and prepares the next round', () => {
    const s = step(step(resolved(), { type: 'standings.show' }), { type: 'round.next' });
    expect(s.phase).toBe('round_prep');
    expect(s.usedQuestions).toEqual([0]);
    expect(s.roundsPlayed).toBe(1);
    expect(s.round).toMatchObject({ index: 1, questionIndex: 1, tiebreak: false, sideIds: ['T1', 'T2'] });
    expect(s.undoStack).toEqual([]);
  });

  test('a round ended by round.end counts as played', () => {
    const s = run(
      toBidding(['A', 'B', 'C'], {}),
      { type: 'round.end' },
      { type: 'standings.show' },
      {
        type: 'round.next',
      },
    );
    expect(s.roundsPlayed).toBe(1);
    expect(s.round?.questionIndex).toBe(1);
  });

  test('3 rounds played → finished; ties share the rank', () => {
    let s = soloStarted();
    s = step(playRound(s, 'A', 3, 'success'), { type: 'round.next' });
    s = step(playRound(s, 'B', 3, 'success'), { type: 'round.next' });
    s = playRound(s, 'C', 2, 'failure');
    expect([score(s, 'A'), score(s, 'B'), score(s, 'C')]).toEqual([4, 4, 0]);
    const r = apply(s, { type: 'round.next' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('finished');
    expect(r.state.timer).toBeNull();
    expect(r.events.map((e) => e.type)).toContain('game.finished');
    const res = computeResults(r.state);
    expect(res.rows.map((x) => [x.sideId, x.rank])).toEqual([
      ['A', 1],
      ['B', 1],
      ['C', 3],
    ]);
    expect(res.winners).toEqual(['A', 'B']);
    expect(res.tie).toBe(true);
    expect(r.state.roundScores.map((x) => x.roundIndex)).toEqual([0, 1, 2]);
  });

  test('the number of rounds is capped by the questions in the set', () => {
    let s = soloStarted({ rounds: 5 }, [BUNDESLAENDER, FARBEN]);
    s = step(playRound(s, 'A', 3, 'success'), { type: 'round.next' });
    s = step(playRound(s, 'B', 2, 'success'), { type: 'round.next' });
    expect(s.phase).toBe('finished');
  });

  test('skipped questions do not count as played rounds', () => {
    let s = soloStarted({ rounds: 2 });
    s = step(s, { type: 'round.skip' });
    expect(s.round?.questionIndex).toBe(1);
    s = step(playRound(s, 'A', 3, 'success'), { type: 'round.next' });
    expect(s.phase).toBe('round_prep');
    expect(s.round?.questionIndex).toBe(2);
    s = step(playRound(s, 'B', 1, 'success'), { type: 'round.next' });
    expect(s.phase).toBe('finished');
  });
});

describe('tiebreak', () => {
  test('tiebreak_round with a reserve question → extra round only for the leading sides', () => {
    let s = soloStarted({ rounds: 2, tieBreak: 'tiebreak_round' });
    s = step(playRound(s, 'A', 3, 'success'), { type: 'round.next' });
    s = playRound(s, 'B', 3, 'success');
    const r = apply(s, { type: 'round.next' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.state;
    expect(s.phase).toBe('round_prep');
    expect(s.tiebreakSideIds).toEqual(['A', 'B']);
    expect(s.round).toMatchObject({ index: 2, questionIndex: 2, tiebreak: true, sideIds: ['A', 'B'] });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'tiebreak.started' }));

    // Nur die führenden Seiten bieten; C ist nicht Teil der Runde.
    const bidding = run(s, { type: 'round.intro' }, { type: 'thinking.start' }, { type: 'thinking.end' });
    expectError(apply(bidding, { type: 'bid.award', sideId: 'C', amount: 1 }, host()), 'NOT_ON_SIDE');

    s = step(playRound(s, 'A', 2, 'success'), { type: 'round.next' });
    expect(s.phase).toBe('finished');
    expect(computeResults(s)).toMatchObject({ winners: ['A'], tie: false });
  });

  test('the tiebreak repeats while the tie persists and questions remain', () => {
    let s = soloStarted({ rounds: 1, tieBreak: 'tiebreak_round' }, [BUNDESLAENDER, FARBEN, FARBEN2]);
    // Runde 1: niemand punktet (round.end) → alle drei gleichauf.
    s = run(
      s,
      { type: 'round.intro' },
      { type: 'round.end' },
      { type: 'standings.show' },
      { type: 'round.next' },
    );
    expect(s.tiebreakSideIds).toEqual(['A', 'B', 'C']);
    // Stechrunde 1: A scheitert mit 1 → Gegner je ⌊1/2⌋ = 0 → weiterhin Gleichstand.
    s = step(playRound(s, 'A', 1, 'failure'), { type: 'round.next' });
    expect(s.phase).toBe('round_prep');
    expect(s.round).toMatchObject({ index: 2, questionIndex: 2, tiebreak: true });
    // Keine Frage mehr übrig → geteilter Sieg.
    s = step(playRound(s, 'B', 1, 'failure'), { type: 'round.next' });
    expect(s.phase).toBe('finished');
    expect(computeResults(s)).toMatchObject({ winners: ['A', 'B', 'C'], tie: true });
  });

  test('without a reserve question the win is shared', () => {
    let s = soloStarted({ rounds: 3, tieBreak: 'tiebreak_round' });
    s = step(playRound(s, 'A', 3, 'success'), { type: 'round.next' });
    s = step(playRound(s, 'B', 3, 'success'), { type: 'round.next' });
    s = step(playRound(s, 'C', 1, 'success'), { type: 'round.next' });
    expect(s.phase).toBe('finished');
    expect(computeResults(s)).toMatchObject({ winners: ['A', 'B'], tie: true });
  });

  test('tieBreak shared never adds a round', () => {
    let s = soloStarted({ rounds: 1 });
    s = run(
      s,
      { type: 'round.intro' },
      { type: 'round.end' },
      { type: 'standings.show' },
      { type: 'round.next' },
    );
    expect(s.phase).toBe('finished');
    expect(s.tiebreakSideIds).toBeNull();
  });
});

describe('round.repeat', () => {
  test('reverses the awards with round_repeat deltas and replays the same question', () => {
    const before = resolved();
    expect(score(before, 'T1')).toBe(4);
    const r = apply(before, { type: 'round.repeat' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.scoreDeltas).toEqual([
      { sideId: 'T1', delta: -4, reason: 'round_repeat', roundIndex: 0, attemptId: null },
    ]);
    const s = r.state;
    expect(score(s, 'T1')).toBe(0);
    expect(s.phase).toBe('round_prep');
    expect(s.usedQuestions).toEqual([]);
    expect(s.round).toMatchObject({ index: 0, questionIndex: 0, repeats: 1, outcome: null, reveals: [] });
    expect(s.undoStack).toEqual([]);
    const again = step(s, { type: 'round.intro' });
    expect(again.round).toMatchObject({ questionIndex: 0, repeats: 1 });
  });

  test('after standings it also drops the recorded round score; failure awards are reversed too', () => {
    const s = run(teamsProving(3), { type: 'proof.end', result: 'failure' }, { type: 'standings.show' });
    expect(score(s, 'T2')).toBe(3);
    const t = step(step(s, { type: 'round.repeat' }), { type: 'round.intro' });
    expect(score(t, 'T2')).toBe(0);
    expect(t.roundScores).toEqual([]);
    const u = step(run(t, { type: 'thinking.start' }, { type: 'thinking.end' }), { type: 'round.end' });
    expect(step(u, { type: 'round.repeat' }).round?.repeats).toBe(2);
  });
});

describe('game.end / game.abort', () => {
  test('game.end during proving finishes without scoring the open round', () => {
    const r = apply(teamsProving(), { type: 'game.end' }, host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('finished');
    expect(r.state.timer).toBeNull();
    expect(r.scoreDeltas).toEqual([]);
    expect(computeResults(r.state).tie).toBe(true);
  });

  test('game.end from standings counts the recorded round and consumes its question', () => {
    const st = step(resolved(), { type: 'standings.show' });
    const qi = st.round?.questionIndex as number;
    expect(st.roundsPlayed).toBe(0);
    const fin = step(st, { type: 'game.end' });
    expect(fin.phase).toBe('finished');
    expect(fin.roundsPlayed).toBe(1);
    expect(fin.usedQuestions).toEqual([qi]);
    expect(fin.roundScores).toHaveLength(1);
    expect(fin.roundScores.length).toBe(fin.roundsPlayed);
    expect(fin.undoStack).toEqual([]);
  });

  test('game.end while paused on standings counts the recorded round once', () => {
    const paused = step(step(resolved(), { type: 'standings.show' }), { type: 'game.pause' });
    const fin = step(paused, { type: 'game.end' });
    expect(fin.roundsPlayed).toBe(1);
    expect(fin.usedQuestions).toHaveLength(1);
  });

  test('game.end from round_resolution after the proof counts the scored round', () => {
    const res = resolved();
    const qi = res.round?.questionIndex as number;
    expect(score(res, 'T1')).toBeGreaterThan(0);
    const fin = step(res, { type: 'game.end' });
    expect(fin.phase).toBe('finished');
    expect(fin.roundsPlayed).toBe(1);
    expect(fin.usedQuestions).toEqual([qi]);
    expect(fin.roundScores).toEqual([
      { roundIndex: 0, questionIndex: qi, scores: Object.fromEntries(fin.sides.map((x) => [x.id, x.score])) },
    ]);
    // Die Rundenstände der Historie ergeben den Endstand.
    const last = fin.roundScores.at(-1);
    for (const x of fin.sides) expect(last?.scores[x.id]).toBe(x.score);
  });

  test('game.end while paused on round_resolution after the proof counts the round once', () => {
    const fin = step(step(resolved(), { type: 'game.pause' }), { type: 'game.end' });
    expect(fin.roundsPlayed).toBe(1);
    expect(fin.usedQuestions).toHaveLength(1);
    expect(fin.roundScores).toHaveLength(1);
  });

  test('game.end without a scored round does not count it', () => {
    expect(step(teamsProving(), { type: 'game.end' }).roundsPlayed).toBe(0);
    const ended = step(toBidding(['A', 'B', 'C'], {}), { type: 'round.end' });
    expect(ended.phase).toBe('round_resolution');
    expect(ended.round?.outcome).toBeNull();
    const fin = step(ended, { type: 'game.end' });
    expect(fin.roundsPlayed).toBe(0);
    expect(fin.usedQuestions).toEqual([]);
    expect(fin.roundScores).toEqual([]);
  });

  test('game.end from round_resolution after a counted round adds only the new round', () => {
    const next = step(step(resolved(), { type: 'standings.show' }), { type: 'round.next' });
    const res = run(
      next,
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
      { type: 'bid.award', sideId: 'T2', amount: 1 },
      { type: 'proof.end', result: 'success' },
    );
    expect(res.phase).toBe('round_resolution');
    const fin = step(res, { type: 'game.end' });
    expect(fin.roundsPlayed).toBe(2);
    expect(fin.roundScores.map((x) => x.roundIndex)).toEqual([0, 1]);
    for (const x of fin.sides) expect(fin.roundScores.at(-1)?.scores[x.id]).toBe(x.score);
  });

  test('game.end mid-round after a counted round does not count the new round', () => {
    const next = step(step(resolved(), { type: 'standings.show' }), { type: 'round.next' });
    expect(next.roundsPlayed).toBe(1);
    const fin = step(next, { type: 'game.end' });
    expect(fin.roundsPlayed).toBe(1);
    expect(fin.usedQuestions).toHaveLength(1);
  });

  test('game.end is a barrier: it is not undoable and roundsPlayed stays', () => {
    const st = step(step(resolved(), { type: 'standings.show' }), {
      type: 'score.adjust',
      sideId: 'T1',
      delta: 1,
      reason: 'Test',
    });
    const fin = step(st, { type: 'game.end' });
    expect(fin.roundsPlayed).toBe(1);
    expect(fin.undoStack).toEqual([]);
    expectError(apply(fin, { type: 'undo' }, host()), 'INVALID_TRANSITION');
    expect(st.roundsPlayed).toBe(0);
    const fromResolution = step(step(resolved(), { type: 'reveal.all' }), { type: 'game.end' });
    expect(fromResolution.undoStack).toEqual([]);
    expect(fromResolution.roundsPlayed).toBe(1);
  });

  test('game.abort marks the game as aborted; nothing is allowed afterwards', () => {
    const s = step(resolved(), { type: 'game.abort' });
    expect(s.phase).toBe('aborted');
    expectError(apply(s, { type: 'standings.show' }, host()), 'INVALID_TRANSITION');
  });
});

describe('score.adjust', () => {
  const adjust = (sideId: string, delta: number, reason = 'Nachträglich anerkannt'): Command => ({
    type: 'score.adjust',
    sideId,
    delta,
    reason,
  });

  test('books an adjust delta with a host-only reason and a public event without it', () => {
    const r = apply(resolved(), adjust('T2', 2), host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(score(r.state, 'T2')).toBe(2);
    expect(r.scoreDeltas).toEqual([
      { sideId: 'T2', delta: 2, reason: 'adjust', roundIndex: 0, attemptId: null },
    ]);
    const hostEv = r.events.find((e) => e.type === 'score.adjusted' && e.audience === 'host');
    const pubEv = r.events.find((e) => e.type === 'score.adjusted' && e.audience === 'public');
    expect(hostEv?.data).toMatchObject({ sideId: 'T2', delta: 2, reason: 'Nachträglich anerkannt' });
    expect(pubEv?.data).toMatchObject({ sideId: 'T2', delta: 2 });
    expect(JSON.stringify(pubEv)).not.toContain('Nachträglich');
  });

  test('validates delta and reason; unknown side → NOT_FOUND; players are refused', () => {
    const s = resolved();
    expectError(apply(s, adjust('T2', 0), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T2', 1001), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T2', -1001), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T2', 1.5), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T2', 1, ''), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T2', 1, '   '), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T2', 1, 'x'.repeat(201)), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, adjust('T9', 1), host()), 'NOT_FOUND');
    expectError(apply(s, adjust('T2', 1), as('A')), 'FORBIDDEN');
    expect(score(step(s, adjust('T1', -1000)), 'T1')).toBe(-996);
  });

  test('allowed while paused, not after the game is finished', () => {
    const fin = step(resolved(), { type: 'game.end' });
    expectError(apply(fin, adjust('T2', 5), host()), 'INVALID_TRANSITION');
    const paused = step(resolved(), { type: 'game.pause' });
    expect(score(step(paused, adjust('T2', -3)), 'T2')).toBe(-3);
  });
});

describe('carry-over: questions are consumed in order', () => {
  test('every played question ends up in usedQuestions exactly once', () => {
    let s = soloStarted({ rounds: 3 });
    for (const [sideId, amount] of [
      ['A', 1],
      ['B', 1],
      ['C', 1],
    ] as const) {
      const qi = s.round?.questionIndex;
      s = step(playRound(s, sideId, amount, 'success'), { type: 'round.next' });
      expect(s.usedQuestions).toContain(qi);
    }
    expect(s.usedQuestions).toEqual([0, 1, 2]);
    expect(s.questions[2]?.id).toBe(TOP5_LAENDER.id);
  });
});
