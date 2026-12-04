import type { Handlers } from './registry.ts';
import { freeze, unfreeze } from '../timer.ts';
import type { PlayerState } from '../types.ts';
import { addScore, fail, player } from '../util.ts';
import { afterPlayerLeft } from './turn-effects.ts';

export const controlHandlers: Handlers = {
  'game.pause'(s, _cmd, ctx, out) {
    const timerWasRunning = s.timer?.running === true && s.timer.durationMs !== null;
    if (s.timer) freeze(s.timer, ctx.now);
    s.paused = { resumePhase: s.phase, timerWasRunning };
    s.phase = 'paused';
    out.event('game.paused');
  },

  'game.resume'(s, _cmd, ctx, out) {
    const p = s.paused;
    if (!p) fail('INVALID_TRANSITION');
    s.phase = p.resumePhase;
    if (s.timer && p.timerWasRunning) unfreeze(s.timer, ctx.now);
    s.paused = null;
    out.event('game.resumed');
  },

  'score.adjust'(s, cmd, _ctx, out) {
    if (!Number.isInteger(cmd.delta) || cmd.delta === 0 || Math.abs(cmd.delta) > 1000) {
      fail('INVALID_PAYLOAD', 'Korrektur muss eine ganze Zahl zwischen −1000 und 1000 sein');
    }
    const p = player(s, cmd.playerId);
    addScore(s, out, p.id, cmd.delta, 'adjust');
    out.event(
      'score.adjusted',
      { playerId: p.id, delta: cmd.delta, reason: cmd.reason.slice(0, 200) },
      'host',
    );
  },

  undo(s, _cmd, ctx, out) {
    const entry = s.undoStack.at(-1);
    if (!entry) fail('NOTHING_TO_UNDO');
    const restored = structuredClone(entry.state);
    const current = new Map(s.players.map((p) => [p.id, p]));

    // Nicht reversible Änderungen an der Teilnehmerschaft bleiben erhalten.
    const players: PlayerState[] = restored.players.map((rp) => {
      const cp = current.get(rp.id);
      return cp ? { ...rp, name: cp.name, avatarSeed: cp.avatarSeed, removed: cp.removed } : rp;
    });
    for (const cp of s.players) if (!players.some((p) => p.id === cp.id)) players.push(cp);

    // Ein Snapshot aus einer inzwischen beendeten Pause wird ohne Pause wiederhergestellt.
    if (restored.phase === 'paused' && restored.paused) {
      const { resumePhase, timerWasRunning } = restored.paused;
      restored.phase = resumePhase;
      restored.paused = null;
      if (restored.timer && timerWasRunning) unfreeze(restored.timer, entry.at);
    }

    // Laufende Timer behalten die Restzeit vom Zeitpunkt des Snapshots.
    const t = restored.timer;
    if (t?.running && t.deadlineAt !== null) t.deadlineAt = ctx.now + Math.max(0, t.deadlineAt - entry.at);

    const before = new Map(s.players.map((p) => [p.id, p.score]));
    const roundIndex = s.round?.index ?? null;
    const removedSince = restored.players
      .filter((rp) => !rp.removed && current.get(rp.id)?.removed)
      .map((p) => p.id);
    Object.assign(s, restored, { players, undoStack: s.undoStack.slice(0, -1) });
    // Spieler, die nach dem Snapshot entfernt wurden, dürfen nicht wieder am Zug sein.
    for (const id of removedSince) afterPlayerLeft(s, id, ctx, out);
    for (const p of s.players) {
      const delta = p.score - (before.get(p.id) ?? p.score);
      if (delta !== 0)
        out.scoreDeltas.push({ playerId: p.id, delta, reason: 'undo', roundIndex, attemptId: null });
    }
    out.event('action.undone', { command: entry.command });
  },
};
