import type { Handlers } from './registry.ts';
import { computeResults } from '../results.ts';
import { newRound, nextQuestionIndex, prepareRound } from '../rounds.ts';
import { clearTimer } from '../timer.ts';
import type { GameState } from '../types.ts';
import { addScore, fail, round } from '../util.ts';
import { finishGame, recordRoundScores } from './finish.ts';

function currentAnswers(s: GameState) {
  const q = s.questions[round(s).questionIndex];
  if (!q) fail('NOT_FOUND', 'Frage nicht gefunden');
  return q.answers;
}

export const resolutionHandlers: Handlers = {
  /** Regie beendet die Runde vor dem Beweis: keine Wertung, `outcome` bleibt `null`. */
  'round.end'(s, _cmd, _ctx, out) {
    const r = round(s);
    clearTimer(s);
    s.phase = 'round_resolution';
    out.event('round.ended', { roundIndex: r.index });
  },

  'reveal.one'(s, cmd, ctx, out) {
    const r = round(s);
    const answer = currentAnswers(s).find((a) => a.id === cmd.answerId);
    if (!answer) fail('NOT_FOUND', 'Lösung nicht gefunden');
    if (r.reveals.some((x) => x.answerId === answer.id)) fail('ALREADY_REVEALED');
    r.reveals.push({ answerId: answer.id, bySideId: null, at: ctx.now });
    out.event('answer.revealed', { answerId: answer.id, answerText: answer.text });
  },

  'reveal.all'(s, _cmd, ctx, out) {
    const r = round(s);
    const answerIds: string[] = [];
    for (const a of currentAnswers(s)) {
      if (r.reveals.some((x) => x.answerId === a.id)) continue;
      r.reveals.push({ answerId: a.id, bySideId: null, at: ctx.now });
      answerIds.push(a.id);
    }
    out.event('answers.revealedAll', { answerIds });
  },

  'standings.show'(s, _cmd, _ctx, out) {
    recordRoundScores(s);
    s.phase = 'standings';
    out.event('standings.shown', { roundIndex: round(s).index });
  },

  /**
   * Nächste Runde oder Spielende. Die gespielte Frage gilt als verbraucht. Sind die regulären Runden gespielt
   * (höchstens so viele wie Fragen) oder ist keine Frage mehr übrig, folgt bei `tiebreak_round` und Gleichstand auf
   * Platz 1 eine Stechrunde nur für die Führenden (solange Fragen übrig sind), sonst endet das Spiel.
   */
  'round.next'(s, _cmd, ctx, out) {
    const r = round(s);
    if (!s.usedQuestions.includes(r.questionIndex)) s.usedQuestions.push(r.questionIndex);
    s.roundsPlayed++;
    clearTimer(s);
    const hasQuestion = nextQuestionIndex(s) !== null;
    const regularDone = r.tiebreak || s.roundsPlayed >= Math.min(s.config.rounds, s.questions.length);

    if (regularDone || !hasQuestion) {
      const { winners } = computeResults(s);
      if (s.config.tieBreak === 'tiebreak_round' && winners.length > 1 && hasQuestion) {
        s.tiebreakSideIds = winners;
        prepareRound(s, true);
        s.phase = 'round_prep';
        out.event('tiebreak.started', { roundIndex: round(s).index, sideIds: winners });
        return;
      }
      finishGame(s, ctx, out);
      return;
    }
    prepareRound(s);
    s.phase = 'round_prep';
    out.event('round.prepared', { roundIndex: round(s).index });
  },

  /** Dieselbe Frage noch einmal: Punkte der Runde werden per `round_repeat` zurückgebucht. */
  'round.repeat'(s, _cmd, _ctx, out) {
    const r = round(s);
    for (const [sideId, points] of Object.entries(r.outcome?.awards ?? {}))
      addScore(s, out, sideId, -points, 'round_repeat');
    s.roundScores = s.roundScores.filter((x) => x.roundIndex !== r.index);
    s.round = { ...newRound(r.index, r.questionIndex, r.tiebreak, r.sideIds), repeats: r.repeats + 1 };
    clearTimer(s);
    s.phase = 'round_prep';
    out.event('round.repeated', { roundIndex: r.index, repeats: r.repeats + 1 });
  },
};
