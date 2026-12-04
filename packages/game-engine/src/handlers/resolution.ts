import type { Handlers } from './registry.ts';
import { computeResults } from '../results.ts';
import { addScore, fail, round } from '../util.ts';
import { finishGame, recordRoundScores } from './finish.ts';
import { newRound } from './lobby.ts';
import { nextQuestionIndex } from './round.ts';
import { currentQuestion, endRound } from './turn-effects.ts';

export const resolutionHandlers: Handlers = {
  'round.end'(s, _cmd, _ctx, out) {
    endRound(s, 'host', out);
  },

  'reveal.one'(s, cmd, ctx, out) {
    const r = round(s);
    if (!currentQuestion(s).answers.some((a) => a.id === cmd.answerId))
      fail('NOT_FOUND', 'Lösung nicht gefunden');
    if (r.reveals.some((x) => x.answerId === cmd.answerId)) fail('ALREADY_REVEALED');
    r.reveals.push({ answerId: cmd.answerId, byPlayerId: null, points: 0, at: ctx.now });
    out.event('answer.revealed', { answerId: cmd.answerId });
  },

  'reveal.all'(s, _cmd, ctx, out) {
    const r = round(s);
    for (const a of currentQuestion(s).answers) {
      if (!r.reveals.some((x) => x.answerId === a.id)) {
        r.reveals.push({ answerId: a.id, byPlayerId: null, points: 0, at: ctx.now });
      }
    }
    out.event('answers.revealedAll');
  },

  'standings.show'(s, _cmd, _ctx, out) {
    recordRoundScores(s);
    s.phase = 'standings';
    out.event('standings.shown');
  },

  'round.next'(s, _cmd, ctx, out) {
    const r = round(s);
    s.usedQuestions.push(r.questionIndex);
    s.roundsPlayed++;
    s.undoStack = [];
    const next = nextQuestionIndex(s);
    const regularDone = s.roundsPlayed >= s.config.rounds || r.tiebreak;

    if (regularDone || next === null) {
      const { winners } = computeResults(s);
      if (s.config.tieBreak === 'tiebreak_round' && winners.length > 1 && next !== null) {
        s.tiebreakPlayerIds = winners;
        s.round = newRound(r.index + 1, next, true);
        s.phase = 'round_prep';
        out.event('tiebreak.started', { playerIds: winners });
        return;
      }
      finishGame(s, ctx, out);
      return;
    }
    s.round = newRound(r.index + 1, next, false);
    s.phase = 'round_prep';
    out.event('round.prepared', { roundIndex: r.index + 1 });
  },

  'round.repeat'(s, _cmd, _ctx, out) {
    const r = round(s);
    for (const a of r.attempts) {
      const p = s.players.find((x) => x.id === a.playerId);
      if (!p) continue;
      if (a.verdict === 'correct') p.stats.correct--;
      else if (a.verdict === 'wrong') p.stats.wrong--;
      else if (a.verdict === 'duplicate') p.stats.duplicates--;
      else if (a.verdict === 'pass') p.stats.passes--;
      else if (a.verdict === 'timeout') p.stats.timeouts--;
    }
    const totals = new Map<string, number>();
    for (const a of r.attempts) {
      if (a.verdict === 'correct' || a.verdict === 'wrong')
        totals.set(a.playerId, (totals.get(a.playerId) ?? 0) + a.points);
    }
    for (const [playerId, pts] of totals) addScore(s, out, playerId, -pts, 'round_repeat');
    s.roundScores = s.roundScores.filter((x) => x.roundIndex !== r.index);
    s.round = { ...newRound(r.index, r.questionIndex, r.tiebreak), repeats: (r.repeats ?? 0) + 1 };
    s.timer = null;
    s.undoStack = [];
    s.phase = 'round_prep';
    out.event('round.repeated', { roundIndex: r.index });
  },

  'game.end'(s, _cmd, ctx, out) {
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
