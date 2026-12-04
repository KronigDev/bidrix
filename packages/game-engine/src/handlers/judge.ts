import type { Handlers } from './registry.ts';
import { getMode } from '../modes.ts';
import { addScore, fail, player, round } from '../util.ts';
import {
  advanceTurn,
  checkRoundEnd,
  currentQuestion,
  failAndAdvance,
  giveTurn,
  pendingAttempt,
} from './turn-effects.ts';

export const judgeHandlers: Handlers = {
  'answer.judge'(s, cmd, ctx, out) {
    const r = round(s);
    const attempt = pendingAttempt(s);
    if (!attempt) fail('INVALID_TRANSITION', 'Keine offene Antwort');
    const q = currentQuestion(s);
    const p = player(s, attempt.playerId);
    const answerId = cmd.answerId ?? r.assignedAnswerId;
    if (answerId !== null && !q.answers.some((a) => a.id === answerId))
      fail('NOT_FOUND', 'Lösung nicht gefunden');
    r.assignedAnswerId = null;
    // Der zwischengespeicherte Abgleich gilt nur für offene Versuche.
    delete attempt.match;

    if (cmd.verdict === 'correct') {
      if (answerId === null) fail('INVALID_PAYLOAD', 'Richtige Antwort braucht eine Lösung');
      if (r.reveals.some((x) => x.answerId === answerId)) fail('ALREADY_REVEALED');
      const mode = getMode(s.config.mode);
      const points = mode.pointsFor(q, answerId, s.config);
      Object.assign(attempt, { verdict: 'correct', answerId, points });
      r.reveals.push({ answerId, byPlayerId: p.id, points, at: ctx.now });
      addScore(s, out, p.id, points, 'correct', attempt.id);
      p.stats.correct++;
      r.failedSinceCorrect = [];
      r.wrongThisTurn = 0;
      out.event('answer.correct', { attemptId: attempt.id, playerId: p.id, answerId, points });
      if (checkRoundEnd(s, out)) return;
      if (mode.staysActiveAfterCorrect) giveTurn(s, p.id, ctx, out);
      else advanceTurn(s, ctx, out);
      return;
    }

    if (cmd.verdict === 'wrong') {
      Object.assign(attempt, { verdict: 'wrong', answerId: null, points: -s.config.wrongPenalty });
      addScore(s, out, p.id, -s.config.wrongPenalty, 'penalty', attempt.id);
      p.stats.wrong++;
      r.wrongThisTurn++;
      out.event('answer.wrong', { attemptId: attempt.id, playerId: p.id });
      if (r.wrongThisTurn < s.config.maxWrongPerTurn) {
        if (!checkRoundEnd(s, out)) giveTurn(s, p.id, ctx, out);
      } else {
        failAndAdvance(s, p.id, ctx, out);
      }
      return;
    }

    if (answerId === null) fail('INVALID_PAYLOAD', 'Ein Duplikat braucht eine Lösung');
    if (!r.reveals.some((x) => x.answerId === answerId))
      fail('NOT_REVEALED', 'Ein Duplikat setzt eine bereits aufgedeckte Lösung voraus');
    Object.assign(attempt, { verdict: 'duplicate', answerId, points: 0 });
    p.stats.duplicates++;
    out.event('answer.duplicate', { attemptId: attempt.id, playerId: p.id, answerId }, 'host');
    if (s.config.duplicateBehavior === 'retry') {
      if (!checkRoundEnd(s, out)) giveTurn(s, p.id, ctx, out);
    } else {
      failAndAdvance(s, p.id, ctx, out);
    }
  },
};
