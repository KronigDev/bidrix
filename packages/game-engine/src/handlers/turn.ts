import type { Handlers } from './registry.ts';
import { computeTurnOrder, nextEligiblePlayer } from '../order.ts';
import { actorPlayerId, eligible, fail, player, round } from '../util.ts';
import {
  currentQuestion,
  dropPendingAttempt,
  failAndAdvance,
  giveTurn,
  recordAttempt,
} from './turn-effects.ts';

const TEXT_MAX = 200;

function cleanAnswer(text: string): string {
  const t = text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  if (t.length < 1 || t.length > TEXT_MAX) fail('INVALID_PAYLOAD', 'Antwort muss 1–200 Zeichen lang sein');
  return t;
}

function requireEligible(s: Parameters<typeof eligible>[0], playerId: string): void {
  if (!eligible(s).some((p) => p.id === playerId)) fail('INVALID_PAYLOAD', 'Spieler kann nicht antworten');
}

export const turnHandlers: Handlers = {
  'turns.open'(s, _cmd, ctx, out) {
    const r = round(s);
    r.order = computeTurnOrder(s, ctx);
    r.activePlayerId = r.order[0] ?? null;
    r.failedSinceCorrect = [];
    s.phase = 'player_select';
    out.event('turns.opened', { order: r.order });
  },

  'turn.start'(s, cmd, ctx, out) {
    requireEligible(s, cmd.playerId);
    giveTurn(s, cmd.playerId, ctx, out);
  },

  'turn.switch'(s, cmd, ctx, out) {
    requireEligible(s, cmd.playerId);
    dropPendingAttempt(s);
    round(s).wrongThisTurn = 0;
    round(s).activePlayerId = null;
    giveTurn(s, cmd.playerId, ctx, out);
  },

  'turn.skip'(s, _cmd, ctx, out) {
    dropPendingAttempt(s);
    const next = nextEligiblePlayer(s, round(s).activePlayerId);
    if (next === null) fail('INVALID_TRANSITION', 'Kein weiterer Spieler');
    round(s).activePlayerId = null;
    giveTurn(s, next, ctx, out);
  },

  'answer.submit'(s, cmd, ctx, out) {
    const pid = actorPlayerId(ctx);
    if (round(s).activePlayerId !== pid) fail('NOT_YOUR_TURN');
    const text = cleanAnswer(cmd.text);
    const noteItemId = typeof cmd.noteItemId === 'string' ? cmd.noteItemId.slice(0, 64) : null;
    const a = recordAttempt(s, ctx, pid, text, 'player', noteItemId);
    s.timer = null;
    s.phase = 'answer_submitted';
    out.event('answer.submitted', { attemptId: a.id, playerId: pid });
  },

  'answer.record'(s, cmd, ctx, out) {
    const pid = round(s).activePlayerId;
    if (pid === null) fail('INVALID_TRANSITION', 'Kein aktiver Spieler');
    const a = recordAttempt(s, ctx, pid, cleanAnswer(cmd.text), 'host', null);
    s.timer = null;
    s.phase = 'answer_review';
    out.event('answer.recorded', { attemptId: a.id, playerId: pid });
  },

  'answer.assign'(s, cmd, _ctx, out) {
    if (cmd.answerId !== null && !currentQuestion(s).answers.some((a) => a.id === cmd.answerId)) {
      fail('NOT_FOUND', 'Lösung nicht gefunden');
    }
    round(s).assignedAnswerId = cmd.answerId;
    s.phase = 'answer_review';
    out.event('answer.assigned', { answerId: cmd.answerId }, 'host');
  },

  'answer.pass'(s, _cmd, ctx, out) {
    const r = round(s);
    const pid = r.activePlayerId;
    if (pid === null) fail('INVALID_TRANSITION', 'Kein aktiver Spieler');
    if (ctx.actor.role === 'player' && ctx.actor.playerId !== pid) fail('NOT_YOUR_TURN');
    recordAttempt(s, ctx, pid, '', ctx.actor.role === 'host' ? 'host' : 'player', null, 'pass');
    player(s, pid).stats.passes++;
    out.event('answer.passed', { playerId: pid });
    failAndAdvance(s, pid, ctx, out);
  },
};
