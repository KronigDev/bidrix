import { describe, expect, test } from 'vitest';
import { apply, notesEditable, type GameState } from '../src/index.ts';
import { as, BUNDESLAENDER, expectError, FARBEN, host, lobby, step, sys, T0 } from './helpers.ts';

function intro(over = {}, questions = [BUNDESLAENDER, FARBEN]): GameState {
  return step(step(lobby(['A', 'B'], over, questions), { type: 'game.start' }), { type: 'round.intro' });
}

describe('round intro and thinking phase', () => {
  test('thinking.start sets an absolute deadline from the default 60 s', () => {
    const r = apply(intro(), { type: 'thinking.start' }, host(T0));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('thinking');
    expect(r.state.timer).toMatchObject({
      kind: 'thinking',
      durationMs: 60_000,
      deadlineAt: T0 + 60_000,
      running: true,
    });
    expect(r.timer).toEqual({ kind: 'set', deadlineAt: T0 + 60_000, version: r.state.version });
  });

  test('a question can override the thinking time', () => {
    const s = step(intro({}, [{ ...BUNDESLAENDER, thinkingSeconds: 20 }]), { type: 'thinking.start' });
    expect(s.timer?.deadlineAt).toBe(T0 + 20_000);
  });

  test('unlimited thinking time has no deadline', () => {
    const r = apply(intro({ thinkingSeconds: null }), { type: 'thinking.start' }, host());
    expect(r.ok && r.state.timer).toMatchObject({ durationMs: null, deadlineAt: null, running: true });
    expect(r.ok && r.timer).toEqual({ kind: 'none' });
    expectError(apply(r.ok ? r.state : intro(), { type: 'timer.pause' }, host()), 'INVALID_TRANSITION');
  });

  test('pause keeps the remaining time and resume sets a new deadline', () => {
    let s = step(intro(), { type: 'thinking.start' }, host(T0));
    s = step(s, { type: 'timer.pause' }, host(T0 + 15_000));
    expect(s.timer).toMatchObject({ remainingMs: 45_000, deadlineAt: null, running: false });
    const r = apply(s, { type: 'timer.resume' }, host(T0 + 100_000));
    expect(r.ok && r.state.timer?.deadlineAt).toBe(T0 + 145_000);
  });

  test('adjust moves the deadline', () => {
    let s = step(intro(), { type: 'thinking.start' }, host(T0));
    s = step(s, { type: 'timer.adjust', deltaMs: 30_000 }, host(T0 + 1000));
    expect(s.timer?.deadlineAt).toBe(T0 + 90_000);
  });

  test('adjusting below zero ends the thinking phase', () => {
    let s = step(intro(), { type: 'thinking.start' }, host(T0));
    s = step(s, { type: 'timer.adjust', deltaMs: -999_999 }, host(T0 + 1000));
    expect(s.phase).toBe('thinking_done');
    expect(s.timer).toBeNull();
  });

  test('reset restarts from the full duration', () => {
    let s = step(intro(), { type: 'thinking.start' }, host(T0));
    s = step(s, { type: 'timer.reset' }, host(T0 + 50_000));
    expect(s.timer?.deadlineAt).toBe(T0 + 110_000);
  });

  test('stale timer.expire is ignored', () => {
    const started = step(intro(), { type: 'thinking.start' }, host(T0));
    const adjusted = step(started, { type: 'timer.adjust', deltaMs: 10_000 });
    expectError(
      apply(adjusted, { type: 'timer.expire', expectedVersion: started.version }, sys(T0 + 60_000)),
      'STALE_VERSION',
    );
  });

  test('timer.expire with the current version ends thinking', () => {
    const s = step(intro(), { type: 'thinking.start' }, host(T0));
    const r = apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 60_000));
    expect(r.ok && r.state.phase).toBe('thinking_done');
    expect(r.ok && r.timer).toEqual({ kind: 'clear' });
  });

  test('timer.expire before the deadline is rejected', () => {
    const s = step(intro(), { type: 'thinking.start' }, host(T0));
    expectError(
      apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 1000)),
      'INVALID_TRANSITION',
    );
  });

  test('players cannot manipulate timers', () => {
    const s = step(intro(), { type: 'thinking.start' });
    expectError(apply(s, { type: 'timer.adjust', deltaMs: 60_000 }, as('A')), 'FORBIDDEN');
    expectError(apply(s, { type: 'timer.expire', expectedVersion: s.version }, as('A')), 'FORBIDDEN');
  });

  test('autoEndThinking ends the phase once everyone is done', () => {
    let s = step(intro({ autoEndThinking: true }), { type: 'thinking.start' });
    s = step(s, { type: 'thinking.done', done: true }, as('A'));
    expect(s.phase).toBe('thinking');
    s = step(s, { type: 'thinking.done', done: true }, as('B'));
    expect(s.phase).toBe('thinking_done');
  });

  test('without autoEndThinking the phase stays open', () => {
    let s = step(intro(), { type: 'thinking.start' });
    s = step(s, { type: 'thinking.done', done: true }, as('A'));
    s = step(s, { type: 'thinking.done', done: true }, as('B'));
    expect(s.phase).toBe('thinking');
    expect(s.players.every((p) => p.thinkingDone)).toBe(true);
  });

  test('notesEditable follows the lock setting', () => {
    let s = step(intro(), { type: 'thinking.start' });
    expect(notesEditable(s)).toBe(true);
    s = step(s, { type: 'thinking.end' });
    expect(notesEditable(s)).toBe(false);
    let u = step(intro({ lockNotesAfterThinking: false }), { type: 'thinking.start' });
    u = step(u, { type: 'thinking.end' });
    expect(notesEditable(u)).toBe(true);
    expect(notesEditable(lobby())).toBe(false);
  });

  test('thinking.start resets the done flags', () => {
    const s = step(intro(), { type: 'thinking.start' });
    expect(s.players.every((p) => !p.thinkingDone)).toBe(true);
  });

  test('round.skip moves to the next question without counting the round', () => {
    const s = step(intro(), { type: 'round.skip' });
    expect(s.phase).toBe('round_prep');
    expect(s.round?.questionIndex).toBe(1);
    expect(s.roundsPlayed).toBe(0);
  });

  test('round.skip on the last question finishes the game', () => {
    let s = step(intro(), { type: 'round.skip' });
    s = step(s, { type: 'round.skip' });
    expect(s.phase).toBe('finished');
  });
});
