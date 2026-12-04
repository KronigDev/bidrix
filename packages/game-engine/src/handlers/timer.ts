import type { Handlers } from './registry.ts';
import { onBidTimerExpired } from '../bidding.ts';
import { onProofTimerExpired } from '../proving.ts';
import { EXPIRE_TOLERANCE_MS, freeze, remainingMs, unfreeze } from '../timer.ts';
import type { Ctx, GameState, TimerState } from '../types.ts';
import { fail, type Out } from '../util.ts';
import { endThinking } from './round.ts';

function bounded(s: GameState): TimerState {
  const t = s.timer;
  if (!t || t.durationMs === null) fail('INVALID_TRANSITION', 'Kein begrenzter Timer aktiv');
  return t;
}

/** Reaktion auf einen abgelaufenen Timer, abhängig von der Phase. */
export function onTimerZero(s: GameState, ctx: Ctx, out: Out): void {
  const t = s.timer;
  if (t) {
    t.running = false;
    t.expired = true;
    t.deadlineAt = null;
    t.remainingMs = 0;
  }
  out.event('timer.expired', { kind: t?.kind });
  if (s.phase === 'thinking') endThinking(s, ctx, out);
  else if (s.phase === 'bidding') onBidTimerExpired(s, ctx, out);
  else if (s.phase === 'proving') onProofTimerExpired(s, ctx, out);
}

export const timerHandlers: Handlers = {
  'timer.pause'(s, _cmd, ctx, out) {
    const t = bounded(s);
    if (!t.running) fail('INVALID_TRANSITION', 'Timer ist bereits angehalten');
    freeze(t, ctx.now);
    out.event('timer.paused', { remainingMs: t.remainingMs });
  },

  'timer.resume'(s, _cmd, ctx, out) {
    const t = bounded(s);
    if (t.running || t.expired) fail('INVALID_TRANSITION', 'Timer läuft bereits oder ist abgelaufen');
    unfreeze(t, ctx.now);
    out.event('timer.resumed');
  },

  'timer.adjust'(s, cmd, ctx, out) {
    const t = bounded(s);
    if (!Number.isInteger(cmd.deltaMs) || Math.abs(cmd.deltaMs) > 3_600_000 || cmd.deltaMs === 0) {
      fail('INVALID_PAYLOAD', 'Ungültige Zeitänderung');
    }
    const left = Math.max(0, (remainingMs(t, ctx.now) ?? 0) + cmd.deltaMs);
    if (t.running) t.deadlineAt = ctx.now + left;
    else t.remainingMs = left;
    if (left > 0) t.expired = false;
    out.event('timer.adjusted', { deltaMs: cmd.deltaMs });
    // Während einer Pause bleibt der Timer bei 0 stehen; nach `game.resume` läuft er sofort ab.
    if (left === 0 && s.phase !== 'paused') onTimerZero(s, ctx, out);
  },

  'timer.reset'(s, _cmd, ctx, out) {
    const t = bounded(s);
    t.deadlineAt = ctx.now + (t.durationMs ?? 0);
    t.remainingMs = null;
    t.running = true;
    t.expired = false;
    out.event('timer.reset');
  },

  'timer.expire'(s, cmd, ctx, out) {
    const t = bounded(s);
    if (cmd.expectedVersion === undefined) fail('INVALID_PAYLOAD', 'timer.expire braucht expectedVersion');
    if (!t.running || t.deadlineAt === null || ctx.now + EXPIRE_TOLERANCE_MS < t.deadlineAt) {
      fail('INVALID_TRANSITION', 'Timer ist noch nicht abgelaufen');
    }
    onTimerZero(s, ctx, out);
  },
};
