import type { Handlers } from './registry.ts';
import { matchFor } from '../proving.ts';
import { freeze, unfreeze } from '../timer.ts';
import type { PlayerState, SideState } from '../types.ts';
import { addScore, fail, side } from '../util.ts';
import { finishGame, recordRoundScores } from './finish.ts';

/** Länge der Begründung einer Punktekorrektur (nach Trimmen). */
export const ADJUST_REASON_MAX = 200;

export const controlHandlers: Handlers = {
  /** Punktekorrektur mit Begründung; die Begründung erhält nur die Regie. */
  'score.adjust'(s, cmd, _ctx, out) {
    const x = side(s, cmd.sideId);
    const reason = cmd.reason.trim();
    if (reason.length < 1 || reason.length > ADJUST_REASON_MAX)
      fail('INVALID_PAYLOAD', `Begründung muss 1–${String(ADJUST_REASON_MAX)} Zeichen lang sein`);
    addScore(s, out, x.id, cmd.delta, 'adjust');
    const data = { sideId: x.id, delta: cmd.delta, score: x.score };
    out.event('score.adjusted', { ...data, reason }, 'host');
    out.event('score.adjusted', data);
  },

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

  /**
   * Stellt den letzten Snapshot wieder her und bucht die Punktedifferenz je Seite als `undo`.
   * Beibehalten werden die Teilnehmerschaft (Seitenzuordnung, Entfernen, Namen, später Beigetretene) und
   * Seitennamen/-farben; laufende Timer behalten ihre Restzeit vom Zeitpunkt des Snapshots.
   */
  undo(s, _cmd, ctx, out) {
    const entry = s.undoStack.at(-1);
    if (!entry) fail('NOTHING_TO_UNDO');
    const restored = structuredClone(entry.state);

    const currentPlayers = new Map(s.players.map((p) => [p.id, p]));
    const players: PlayerState[] = restored.players.map((rp) => {
      const cp = currentPlayers.get(rp.id);
      return cp
        ? {
            ...rp,
            name: cp.name,
            avatarSeed: cp.avatarSeed,
            sideId: cp.sideId,
            removed: cp.removed,
            hostManaged: cp.hostManaged,
          }
        : rp;
    });
    for (const cp of s.players) if (!players.some((p) => p.id === cp.id)) players.push(cp);

    const currentSides = new Map(s.sides.map((x) => [x.id, x]));
    const sides: SideState[] = restored.sides.map((rx) => {
      const cx = currentSides.get(rx.id);
      return cx ? { ...rx, name: cx.name, color: cx.color } : rx;
    });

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

    const before = new Map(s.sides.map((x) => [x.id, x.score]));
    const roundIndex = s.round?.index ?? null;
    const currentProving = s.round?.proving ?? null;
    Object.assign(s, restored, { players, sides, undoStack: s.undoStack.slice(0, -1) });
    // Spielereinreichungen (`proof.submit`) sind nicht reversibel und bleiben erhalten: Spielerversuche, die nach
    // dem Snapshot hinzukamen, können nur offene Einreichungen sein. Einträge der Regie (`proof.record`) stammen
    // dagegen vom rückgängig gemachten Kommando selbst und entfallen. `match` wird gegen die wiederhergestellten
    // Aufdeckungen neu berechnet.
    const restoredProving = s.round?.proving ?? null;
    if (
      s.phase === 'proving' &&
      restoredProving &&
      currentProving &&
      s.round?.index === roundIndex &&
      restoredProving.sideId === currentProving.sideId
    ) {
      const known = new Set(restoredProving.attempts.map((a) => a.id));
      for (const a of currentProving.attempts) {
        if (!known.has(a.id) && a.source === 'player')
          restoredProving.attempts.push({ ...a, match: matchFor(s, a.text) });
      }
    }
    for (const x of s.sides) {
      const delta = x.score - (before.get(x.id) ?? x.score);
      if (delta !== 0)
        out.scoreDeltas.push({ sideId: x.id, delta, reason: 'undo', roundIndex, attemptId: null });
    }
    out.event('action.undone', { command: entry.command });
  },

  /**
   * Eine Runde, deren Stand per `standings.show` festgehalten wurde (`roundScores`), aber noch nicht per `round.next`
   * gezählt ist, zählt beim Beenden mit (`roundsPlayed`, verbrauchte Frage); eine offene Runde nicht. Endet das Spiel
   * in der Auflösung (auch pausiert) nach dem Beweis, sind die Punkte der Runde schon gebucht: ihr Stand wird wie bei
   * `standings.show` festgehalten, damit die Rundenstände den Endstand ergeben.
   */
  'game.end'(s, _cmd, ctx, out) {
    const r = s.round;
    const phase = s.phase === 'paused' ? s.paused?.resumePhase : s.phase;
    if (r?.outcome && r.index === s.roundsPlayed && phase === 'round_resolution') recordRoundScores(s);
    if (r && r.index === s.roundsPlayed && s.roundScores.some((x) => x.roundIndex === r.index)) {
      if (!s.usedQuestions.includes(r.questionIndex)) s.usedQuestions.push(r.questionIndex);
      s.roundsPlayed++;
    }
    finishGame(s, ctx, out);
  },

  'game.abort'(s, _cmd, _ctx, out) {
    s.phase = 'aborted';
    s.timer = null;
    s.paused = null;
    s.undoStack = [];
    out.event('game.aborted');
  },
};
