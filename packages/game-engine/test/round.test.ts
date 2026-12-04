import { describe, expect, test } from 'vitest';
import type { GameConfig, Question } from '@bidrix/shared';
import { apply, notesEditable, type GameState } from '../src/index.ts';
import {
  addPlayer,
  as,
  BUNDESLAENDER,
  createTeam,
  expectError,
  FARBEN,
  host,
  lobby,
  run,
  step,
  sys,
  T0,
} from './helpers.ts';

/** Teams T1 (A, C) und T2 (B); Spiel gestartet, Runde in `round_intro`. */
function intro(over: Partial<GameConfig> = {}, questions: Question[] = [BUNDESLAENDER, FARBEN]): GameState {
  return run(lobby(['A', 'B', 'C'], over, questions), { type: 'game.start' }, { type: 'round.intro' });
}

const thinking = (over: Partial<GameConfig> = {}, questions?: Question[]) =>
  step(intro(over, questions), { type: 'thinking.start' }, host(T0));

const side = (s: GameState, id: string) => s.sides.find((x) => x.id === id);

describe('round intro', () => {
  test('round.intro uses the round prepared by game.start', () => {
    const s = intro();
    expect(s.phase).toBe('round_intro');
    expect(s.round).toMatchObject({
      index: 0,
      questionIndex: 0,
      tiebreak: false,
      sideIds: ['T1', 'T2'],
      openerSideId: null,
      bidding: null,
      proving: null,
      outcome: null,
      reveals: [],
      repeats: 0,
    });
  });

  test('round.intro prepares the next unused question if none is prepared', () => {
    const started = step(lobby(['A', 'B']), { type: 'game.start' });
    const s = step({ ...started, round: null, usedQuestions: [0] }, { type: 'round.intro' });
    expect(s.round).toMatchObject({ index: 0, questionIndex: 1, sideIds: ['T1', 'T2'] });
  });

  test('round.intro is only allowed in round_prep and only for the host', () => {
    const started = step(lobby(['A', 'B']), { type: 'game.start' });
    expectError(apply(started, { type: 'round.intro' }, as('A')), 'FORBIDDEN');
    expectError(apply(intro(), { type: 'round.intro' }, host()), 'INVALID_TRANSITION');
  });
});

describe('round.skip', () => {
  test('consumes the question and prepares the next one without counting a round', () => {
    const s = step(intro(), { type: 'round.skip' });
    expect(s.phase).toBe('round_prep');
    expect(s.usedQuestions).toEqual([0]);
    expect(s.round).toMatchObject({ index: 0, questionIndex: 1, sideIds: ['T1', 'T2'] });
    expect(s.roundsPlayed).toBe(0);
  });

  test('also works from round_prep', () => {
    const started = step(lobby(['A', 'B']), { type: 'game.start' });
    const s = step(started, { type: 'round.skip' });
    expect(s.round?.questionIndex).toBe(1);
  });

  test('skipping the last question finishes the game', () => {
    const s = run(intro(), { type: 'round.skip' }, { type: 'round.skip' });
    expect(s.phase).toBe('finished');
    expect(s.usedQuestions).toEqual([0, 1]);
  });
});

describe('thinking phase', () => {
  test('thinking.start sets a 300 000 ms thinking timer by default', () => {
    const r = apply(intro(), { type: 'thinking.start' }, host(T0));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('thinking');
    expect(r.state.timer).toEqual({
      kind: 'thinking',
      durationMs: 300_000,
      deadlineAt: T0 + 300_000,
      remainingMs: null,
      running: true,
      expired: false,
    });
    expect(r.timer).toEqual({ kind: 'set', deadlineAt: T0 + 300_000, version: r.state.version });
  });

  test('a question can override the thinking time', () => {
    const s = thinking({}, [{ ...BUNDESLAENDER, thinkingSeconds: 45 }, FARBEN]);
    expect(s.timer?.durationMs).toBe(45_000);
    expect(s.timer?.deadlineAt).toBe(T0 + 45_000);
  });

  test('a question can make the thinking time unlimited', () => {
    const s = thinking({}, [{ ...BUNDESLAENDER, thinkingSeconds: null }, FARBEN]);
    expect(s.timer).toBeNull();
  });

  test('thinkingSeconds: null starts no timer', () => {
    const r = apply(intro({ thinkingSeconds: null }), { type: 'thinking.start' }, host(T0));
    expect(r.ok && r.state.phase).toBe('thinking');
    expect(r.ok && r.state.timer).toBeNull();
    expect(r.ok && r.timer).toEqual({ kind: 'none' });
  });

  test('thinking.start resets the done flags of sides and players', () => {
    const base = intro();
    const dirty: GameState = {
      ...base,
      sides: base.sides.map((x) => ({ ...x, thinkingDone: true })),
      players: base.players.map((p) => ({ ...p, thinkingDone: true })),
    };
    const s = step(dirty, { type: 'thinking.start' });
    expect(s.sides.every((x) => !x.thinkingDone)).toBe(true);
    expect(s.players.every((p) => !p.thinkingDone)).toBe(true);
  });

  test('thinking.done by one member marks the whole side as done', () => {
    const s = step(thinking(), { type: 'thinking.done', done: true }, as('A'));
    expect(side(s, 'T1')?.thinkingDone).toBe(true);
    expect(side(s, 'T2')?.thinkingDone).toBe(false);
    const back = step(s, { type: 'thinking.done', done: false }, as('C'));
    expect(side(back, 'T1')?.thinkingDone).toBe(false);
  });

  test('a player without a side cannot report done', () => {
    const l = run(lobby(['A', 'B', 'C']), [addPlayer('D'), sys()]);
    const s = run(l, { type: 'game.start' }, { type: 'round.intro' }, { type: 'thinking.start' });
    expectError(apply(s, { type: 'thinking.done', done: true }, as('D')), 'NOT_ON_SIDE');
  });

  test('only players report done', () => {
    expectError(apply(thinking(), { type: 'thinking.done', done: true }, host()), 'FORBIDDEN');
  });

  test('without autoEndThinking the phase stays open when all sides are done', () => {
    const s = run(
      thinking(),
      [{ type: 'thinking.done', done: true }, as('A')],
      [{ type: 'thinking.done', done: true }, as('B')],
    );
    expect(s.phase).toBe('thinking');
    expect(s.sides.every((x) => x.thinkingDone)).toBe(true);
  });

  test('autoEndThinking moves to bidding once every side of the round is done', () => {
    let s = thinking({ autoEndThinking: true });
    s = step(s, { type: 'thinking.done', done: true }, as('A'));
    s = step(s, { type: 'thinking.done', done: true }, as('C'));
    expect(s.phase).toBe('thinking');
    const r = apply(s, { type: 'thinking.done', done: true }, as('B', T0 + 5000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('bidding');
    expect(r.state.timer).toBeNull();
    expect(r.timer).toEqual({ kind: 'clear' });
    expect(r.state.round?.openerSideId).toBe('T1');
    expect(r.state.round?.bidding).toEqual({
      turnSideId: 'T1',
      highBid: null,
      highSideId: null,
      passed: [],
      history: [],
    });
  });

  test('autoEndThinking ignores sides without (non-removed) members', () => {
    let s = run(
      lobby(['A', 'B', 'C'], { autoEndThinking: true }, [BUNDESLAENDER, FARBEN]),
      createTeam('T3', 'Team Leer', 'lime'),
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
    );
    expect(s.round?.sideIds).toEqual(['T1', 'T2', 'T3']);
    s = step(s, { type: 'player.remove', playerId: 'B' });
    s = step(s, { type: 'thinking.done', done: true }, as('A'));
    expect(s.phase).toBe('bidding');
  });

  test('thinking.end moves to bidding and is reversible', () => {
    const s = step(thinking(), { type: 'thinking.end' });
    expect(s.phase).toBe('bidding');
    expect(s.timer).toBeNull();
    expect(s.round?.bidding).not.toBeNull();
    expect(s.undoStack.map((e) => e.command)).toEqual(['thinking.end']);
  });

  test('entering bidding starts the bid timer when bidSeconds is set', () => {
    const s = step(thinking({ bidSeconds: 20 }), { type: 'thinking.end' }, host(T0 + 1000));
    expect(s.timer).toMatchObject({
      kind: 'bid',
      durationMs: 20_000,
      deadlineAt: T0 + 21_000,
      running: true,
    });
  });
});

describe('notesEditable', () => {
  test('editable during round_intro and thinking, never in lobby or round_prep', () => {
    expect(notesEditable(lobby(), 'private')).toBe(false);
    expect(notesEditable(step(lobby(), { type: 'game.start' }), 'private')).toBe(false);
    expect(notesEditable(intro(), 'private')).toBe(true);
    expect(notesEditable(intro(), 'team')).toBe(true);
    expect(notesEditable(thinking(), 'private')).toBe(true);
    expect(notesEditable(thinking(), 'team')).toBe(true);
  });

  test('locked after thinking by default, open with lockNotesAfterThinking: false', () => {
    const locked = step(thinking(), { type: 'thinking.end' });
    expect(notesEditable(locked, 'private')).toBe(false);
    expect(notesEditable(locked, 'team')).toBe(false);
    const open = step(thinking({ lockNotesAfterThinking: false }), { type: 'thinking.end' });
    expect(notesEditable(open, 'private')).toBe(true);
    expect(notesEditable(open, 'team')).toBe(true);
  });

  test('respects listMode', () => {
    const teamOnly = thinking({ listMode: 'team_only' });
    expect(notesEditable(teamOnly, 'private')).toBe(false);
    expect(notesEditable(teamOnly, 'team')).toBe(true);
    const privateOnly = thinking({ listMode: 'private_only' });
    expect(notesEditable(privateOnly, 'private')).toBe(true);
    expect(notesEditable(privateOnly, 'team')).toBe(false);
  });

  test('uses the resume phase while paused and is closed in finished/aborted', () => {
    const paused = step(thinking(), { type: 'game.pause' });
    expect(notesEditable(paused, 'private')).toBe(true);
    expect(notesEditable(step(thinking(), { type: 'game.end' }), 'private')).toBe(false);
    expect(notesEditable(step(thinking(), { type: 'game.abort' }), 'team')).toBe(false);
  });
});
