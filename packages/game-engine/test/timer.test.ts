import { describe, expect, test } from 'vitest';
import type { GameConfig } from '@bidrix/shared';
import { apply, EXPIRE_TOLERANCE_MS, type GameState } from '../src/index.ts';
import { clearTimer, remainingMs, startTimer } from '../src/timer.ts';
import { as, BUNDESLAENDER, expectError, FARBEN, host, lobby, run, step, sys, T0 } from './helpers.ts';

function thinking(over: Partial<GameConfig> = {}): GameState {
  const s = run(
    lobby(['A', 'B'], over, [BUNDESLAENDER, FARBEN]),
    { type: 'game.start' },
    { type: 'round.intro' },
  );
  return step(s, { type: 'thinking.start' }, host(T0));
}

const DEADLINE = T0 + 300_000;

describe('timer helpers', () => {
  test('startTimer sets an absolute deadline; null seconds means no timer', () => {
    const s = thinking();
    startTimer(s, 'proof', 90, T0 + 5);
    expect(s.timer).toEqual({
      kind: 'proof',
      durationMs: 90_000,
      deadlineAt: T0 + 90_005,
      remainingMs: null,
      running: true,
      expired: false,
    });
    if (!s.timer) throw new Error('timer expected');
    expect(remainingMs(s.timer, T0 + 30_005)).toBe(60_000);
    startTimer(s, 'bid', null, T0);
    expect(s.timer).toBeNull();
    startTimer(s, 'bid', 10, T0);
    clearTimer(s);
    expect(s.timer).toBeNull();
  });
});

describe('timer.expire', () => {
  test('at the deadline thinking ends and bidding begins', () => {
    const s = thinking();
    const r = apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(DEADLINE));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('bidding');
    expect(r.state.timer).toBeNull();
    expect(r.timer).toEqual({ kind: 'clear' });
    expect(r.events.map((e) => e.type).slice(0, 2)).toEqual(['timer.expired', 'thinking.ended']);
  });

  test('is accepted within the tolerance before the deadline', () => {
    const s = thinking();
    const r = apply(
      s,
      { type: 'timer.expire', expectedVersion: s.version },
      sys(DEADLINE - EXPIRE_TOLERANCE_MS),
    );
    expect(r.ok && r.state.phase).toBe('bidding');
  });

  test('is rejected clearly before the deadline', () => {
    const s = thinking();
    expectError(
      apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(DEADLINE - EXPIRE_TOLERANCE_MS - 1)),
      'INVALID_TRANSITION',
    );
  });

  test('needs an expectedVersion', () => {
    expectError(apply(thinking(), { type: 'timer.expire' }, sys(DEADLINE)), 'INVALID_PAYLOAD');
  });

  test('a stale expiry fails with STALE_VERSION', () => {
    const started = thinking();
    const adjusted = step(started, { type: 'timer.adjust', deltaMs: 10_000 });
    expectError(
      apply(adjusted, { type: 'timer.expire', expectedVersion: started.version }, sys(DEADLINE)),
      'STALE_VERSION',
    );
  });

  test('without a timer there is nothing to expire', () => {
    const s = thinking({ thinkingSeconds: null });
    expectError(
      apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(DEADLINE)),
      'INVALID_TRANSITION',
    );
  });

  test('a stopped timer does not expire', () => {
    const s = step(thinking(), { type: 'timer.pause' }, host(T0 + 1000));
    expectError(
      apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(DEADLINE)),
      'INVALID_TRANSITION',
    );
  });
});

describe('host timer controls', () => {
  test('timer.pause freezes the remaining time, timer.resume sets a new deadline', () => {
    let s = step(thinking(), { type: 'timer.pause' }, host(T0 + 15_000));
    expect(s.timer).toMatchObject({ remainingMs: 285_000, deadlineAt: null, running: false });
    expectError(apply(s, { type: 'timer.pause' }, host(T0 + 16_000)), 'INVALID_TRANSITION');
    const r = apply(s, { type: 'timer.resume' }, host(T0 + 100_000));
    expect(r.ok && r.state.timer).toMatchObject({
      deadlineAt: T0 + 385_000,
      running: true,
      remainingMs: null,
    });
    expect(r.ok && r.timer).toMatchObject({ kind: 'set', deadlineAt: T0 + 385_000 });
    s = r.ok ? r.state : s;
    expectError(apply(s, { type: 'timer.resume' }, host()), 'INVALID_TRANSITION');
  });

  test('timer.adjust moves the deadline (running) or the remaining time (stopped)', () => {
    const s = step(thinking(), { type: 'timer.adjust', deltaMs: 30_000 }, host(T0 + 1000));
    expect(s.timer?.deadlineAt).toBe(DEADLINE + 30_000);
    const stopped = step(thinking(), { type: 'timer.pause' }, host(T0 + 100_000));
    const t = step(stopped, { type: 'timer.adjust', deltaMs: -50_000 });
    expect(t.timer?.remainingMs).toBe(150_000);
  });

  test('timer.adjust rejects zero', () => {
    expectError(apply(thinking(), { type: 'timer.adjust', deltaMs: 0 }, host()), 'INVALID_PAYLOAD');
  });

  test('adjusting to zero ends thinking', () => {
    const s = step(thinking(), { type: 'timer.adjust', deltaMs: -999_999 }, host(T0 + 1000));
    expect(s.phase).toBe('bidding');
    expect(s.timer).toBeNull();
  });

  test('timer.reset restarts the full duration', () => {
    const s = step(thinking(), { type: 'timer.reset' }, host(T0 + 50_000));
    expect(s.timer?.deadlineAt).toBe(T0 + 350_000);
  });

  test('unlimited thinking time cannot be paused', () => {
    expectError(
      apply(thinking({ thinkingSeconds: null }), { type: 'timer.pause' }, host()),
      'INVALID_TRANSITION',
    );
  });

  test('players and the system cannot control timers', () => {
    const s = thinking();
    expectError(apply(s, { type: 'timer.adjust', deltaMs: 60_000 }, as('A')), 'FORBIDDEN');
    expectError(apply(s, { type: 'timer.pause' }, sys()), 'FORBIDDEN');
    expectError(apply(s, { type: 'timer.expire', expectedVersion: s.version }, as('A')), 'FORBIDDEN');
  });

  test('bid timer can be paused and resumed in bidding', () => {
    let s = step(thinking({ bidSeconds: 30 }), { type: 'thinking.end' }, host(T0));
    s = step(s, { type: 'timer.pause' }, host(T0 + 10_000));
    expect(s.timer).toMatchObject({ kind: 'bid', remainingMs: 20_000, running: false });
    s = step(s, { type: 'timer.resume' }, host(T0 + 50_000));
    expect(s.timer?.deadlineAt).toBe(T0 + 70_000);
  });
});
