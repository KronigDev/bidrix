import { describe, expect, test } from 'vitest';
import type { GameConfig } from '@bidrix/shared';
import { apply, type GameState } from '../src/index.ts';
import { as, BUNDESLAENDER, expectError, FARBEN, host, lobby, run, step, sys, T0 } from './helpers.ts';

function thinking(over: Partial<GameConfig> = {}): GameState {
  const s = run(
    lobby(['A', 'B'], over, [BUNDESLAENDER, FARBEN]),
    { type: 'game.start' },
    { type: 'round.intro' },
  );
  return step(s, { type: 'thinking.start' }, host(T0));
}

describe('game.pause / game.resume', () => {
  test('pausing thinking freezes the timer and resume continues with the rest', () => {
    const r = apply(thinking(), { type: 'game.pause' }, host(T0 + 100_000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('paused');
    expect(r.state.paused).toEqual({ resumePhase: 'thinking', timerWasRunning: true });
    expect(r.state.timer).toMatchObject({ remainingMs: 200_000, deadlineAt: null, running: false });
    expect(r.timer).toEqual({ kind: 'clear' });
    const back = apply(r.state, { type: 'game.resume' }, host(T0 + 500_000));
    expect(back.ok && back.state.phase).toBe('thinking');
    expect(back.ok && back.state.paused).toBeNull();
    expect(back.ok && back.state.timer?.deadlineAt).toBe(T0 + 700_000);
    expect(back.ok && back.timer).toMatchObject({ kind: 'set', deadlineAt: T0 + 700_000 });
  });

  test('pausing bidding freezes the bid time; resume sets deadline = now + rest', () => {
    let s = step(thinking({ bidSeconds: 30 }), { type: 'thinking.end' }, host(T0));
    expect(s.timer).toMatchObject({ kind: 'bid', deadlineAt: T0 + 30_000 });
    s = step(s, { type: 'game.pause' }, host(T0 + 12_000));
    expect(s.paused).toEqual({ resumePhase: 'bidding', timerWasRunning: true });
    expect(s.timer).toMatchObject({ kind: 'bid', remainingMs: 18_000, deadlineAt: null, running: false });
    s = step(s, { type: 'game.resume' }, host(T0 + 600_000));
    expect(s.phase).toBe('bidding');
    expect(s.timer).toMatchObject({
      kind: 'bid',
      deadlineAt: T0 + 618_000,
      remainingMs: null,
      running: true,
    });
  });

  test('a timer stopped by the host stays stopped after resume', () => {
    let s = step(thinking(), { type: 'timer.pause' }, host(T0 + 1000));
    s = step(s, { type: 'game.pause' }, host(T0 + 2000));
    expect(s.paused?.timerWasRunning).toBe(false);
    s = step(s, { type: 'game.resume' }, host(T0 + 9000));
    expect(s.timer).toMatchObject({ running: false, remainingMs: 299_000 });
  });

  test('the system may pause (server restart); only the host resumes', () => {
    const s = step(thinking(), { type: 'game.pause' }, sys(T0 + 1000));
    expect(s.phase).toBe('paused');
    expectError(apply(s, { type: 'game.resume' }, sys()), 'FORBIDDEN');
    expectError(apply(thinking(), { type: 'game.pause' }, as('A')), 'FORBIDDEN');
  });

  test('pausing without a timer works', () => {
    const started = step(lobby(['A', 'B']), { type: 'game.start' });
    const s = run(started, { type: 'game.pause' }, { type: 'game.resume' });
    expect(s.phase).toBe('round_prep');
  });

  test('undo of an action taken during a pause does not re-pause a resumed game', () => {
    let s = step(thinking(), { type: 'game.pause' }, host(T0 + 100_000));
    s = step(s, { type: 'score.adjust', sideId: 'T2', delta: 2, reason: 'Korrektur' }, host(T0 + 110_000));
    s = step(s, { type: 'game.resume' }, host(T0 + 120_000));
    s = step(s, { type: 'undo' }, host(T0 + 130_000));
    expect(s.phase).toBe('thinking');
    expect(s.paused).toBeNull();
    expect(s.sides.find((x) => x.id === 'T2')?.score).toBe(0);
    expect(s.timer?.running).toBe(true);
    // Restzeit beim Snapshot (200 s) zählt ab dem Undo weiter.
    expect(s.timer?.deadlineAt).toBe(T0 + 330_000);
  });

  test('timer.adjust changes the frozen rest during a pause; expire is refused', () => {
    let s = step(thinking(), { type: 'game.pause' }, host(T0 + 100_000));
    s = step(s, { type: 'timer.adjust', deltaMs: 60_000 });
    expect(s.timer?.remainingMs).toBe(260_000);
    expectError(
      apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 300_000)),
      'INVALID_TRANSITION',
    );
    expectError(apply(s, { type: 'game.pause' }, host()), 'INVALID_TRANSITION');
    s = step(s, { type: 'game.resume' }, host(T0 + 200_000));
    expect(s.timer?.deadlineAt).toBe(T0 + 460_000);
  });
});

describe('game.end / game.abort', () => {
  test('game.end finishes the game from a running phase or a pause', () => {
    const r = apply(thinking(), { type: 'game.end' }, host());
    expect(r.ok && r.state.phase).toBe('finished');
    expect(r.ok && r.state.timer).toBeNull();
    expect(r.ok && r.timer).toEqual({ kind: 'clear' });
    const paused = step(thinking(), { type: 'game.pause' });
    const s = step(paused, { type: 'game.end' });
    expect(s.phase).toBe('finished');
    expect(s.paused).toBeNull();
  });

  test('game.end is not allowed in the lobby, game.abort is', () => {
    expectError(apply(lobby(), { type: 'game.end' }, host()), 'INVALID_TRANSITION');
    const s = step(lobby(), { type: 'game.abort' });
    expect(s.phase).toBe('aborted');
  });

  test('game.abort clears timer, pause and undo stack', () => {
    let s = step(thinking(), { type: 'thinking.end' });
    s = step(s, { type: 'game.pause' });
    s = step(s, { type: 'game.abort' });
    expect(s).toMatchObject({ phase: 'aborted', timer: null, paused: null, undoStack: [] });
    expectError(apply(s, { type: 'game.resume' }, host()), 'INVALID_TRANSITION');
  });
});
