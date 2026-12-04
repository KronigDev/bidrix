import { describe, expect, test } from 'vitest';
import { apply, computeResults, type Command, type GameState } from '../src/index.ts';
import { answering, as, expectError, host, judge, lobby, ok, step, submit, TOP5_LAENDER } from './helpers.ts';

const scoreOf = (s: GameState, id: string) => s.players.find((p) => p.id === id)?.score;

describe('review fixes', () => {
  test('undo never re-activates a player removed after the snapshot', () => {
    let s = ok(judge(submit(answering(), 'A', 'x'), 'wrong'));
    s = step(s, { type: 'player.remove', playerId: 'A' });
    s = step(s, { type: 'undo' });
    expect(s.round?.activePlayerId).not.toBe('A');
    expect(s.players.find((p) => p.id === s.round?.activePlayerId)?.removed).toBe(false);
  });

  test('descending rank scoring never gives zero or negative points for gaps in ranks', () => {
    const q = {
      ...TOP5_LAENDER,
      answers: TOP5_LAENDER.answers.slice(0, 3).map((a, i) => ({ ...a, rank: [1, 2, 10][i] ?? null })),
    };
    const s = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'descending' }, [q]), 'A', 'USA'),
        'correct',
        'r3',
      ),
    );
    expect(scoreOf(s, 'A')).toBe(1);
    const top = ok(
      judge(
        submit(answering({ mode: 'ranking', rankScoring: 'descending' }, [q]), 'A', 'Russland'),
        'correct',
        'r1',
      ),
    );
    expect(scoreOf(top, 'A')).toBe(10);
  });

  test('game.start and phase progress cannot be undone', () => {
    let s = step(lobby(), { type: 'player.sitOut', playerId: 'C', sittingOut: true });
    s = step(s, { type: 'game.start' });
    expectError(apply(s, { type: 'undo' }, host()), 'NOTHING_TO_UNDO');
    s = step(step(s, { type: 'player.sitOut', playerId: 'C', sittingOut: false }), { type: 'round.intro' });
    expectError(apply(s, { type: 'undo' }, host()), 'NOTHING_TO_UNDO');
  });

  test('undo of an action taken during a pause does not re-pause a resumed game', () => {
    let s = step(answering(), { type: 'game.pause' });
    s = step(s, { type: 'score.adjust', playerId: 'B', delta: 2, reason: '' });
    s = step(s, { type: 'game.resume' });
    s = step(s, { type: 'undo' });
    expect(s.phase).toBe('answering');
    expect(s.paused).toBeNull();
    expect(scoreOf(s, 'B')).toBe(0);
    expect(s.timer?.running).toBe(true);
  });

  test('malformed payloads are rejected instead of throwing', () => {
    const bad = [
      { type: 'answer.submit', text: 123, noteItemId: null },
      { type: 'score.adjust', playerId: 'A', delta: 1 },
      { type: 'nope' },
      { type: 'turn.start', playerId: 'A', extra: true },
      { type: 'game.start', expectedVersion: 'x' },
    ] as unknown as Command[];
    const s = answering();
    for (const cmd of bad) {
      const actor = cmd.type === 'answer.submit' ? as('A') : host();
      expectError(apply(s, cmd, actor), 'INVALID_PAYLOAD');
    }
  });

  test('events that hint at hidden answers are host-only', () => {
    const s = submit(answering(), 'A', 'Bayern');
    const r = apply(s, { type: 'answer.assign', answerId: 'by' }, host());
    expect(r.ok && r.events.find((e) => e.type === 'answer.assigned')?.audience).toBe('host');
    const sub = apply(answering(), { type: 'answer.submit', text: 'x', noteItemId: null }, as('A'));
    expect(sub.ok && sub.events.every((e) => e.audience === 'public')).toBe(true);
  });

  test('results expose manual adjustments separately so rows add up', () => {
    let s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    s = step(s, { type: 'score.adjust', playerId: 'A', delta: 5, reason: 'Bonus' });
    s = step(s, { type: 'game.end' });
    const a = computeResults(s).ranking.find((r) => r.playerId === 'A');
    expect(a).toMatchObject({ score: 6, perRound: [1], adjustments: 5 });
  });

  test('a pending answer keeps the round open until it is judged', () => {
    let s = step(answering(), { type: 'answer.pass' }, as('A'));
    s = step(s, { type: 'turn.switch', playerId: 'A' });
    s = submit(s, 'A', 'Bayern');
    s = step(s, { type: 'player.sitOut', playerId: 'B', sittingOut: true });
    s = step(s, { type: 'player.sitOut', playerId: 'C', sittingOut: true });
    expect(s.phase).toBe('answer_submitted');
    s = ok(judge(s, 'correct', 'by'));
    expect(scoreOf(s, 'A')).toBe(1);
  });

  test('everyone sitting out during player selection ends the round', () => {
    let s = step(
      step(
        step(step(step(lobby(), { type: 'game.start' }), { type: 'round.intro' }), {
          type: 'thinking.start',
        }),
        { type: 'thinking.end' },
      ),
      { type: 'turns.open' },
    );
    for (const id of ['A', 'B', 'C']) s = step(s, { type: 'player.sitOut', playerId: id, sittingOut: true });
    expect(s.phase).toBe('round_resolution');
    expect(s.round?.endReason).toBe('all_failed');
  });

  test('undo snapshots do not copy the question catalogue or config', () => {
    const s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    for (const e of s.undoStack) {
      expect('questions' in e.state).toBe(false);
      expect('config' in e.state).toBe(false);
    }
  });
});
