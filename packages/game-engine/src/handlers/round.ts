import type { Handlers } from './registry.ts';
import { startTimer, thinkingSeconds } from '../timer.ts';
import type { Ctx, GameState } from '../types.ts';
import { actorPlayerId, eligible, player, round, type Out } from '../util.ts';
import { finishGame } from './finish.ts';
import { newRound } from './lobby.ts';

export function nextQuestionIndex(s: GameState): number | null {
  for (let i = 0; i < s.questions.length; i++) {
    if (!s.usedQuestions.includes(i) && i !== s.round?.questionIndex) return i;
  }
  return null;
}

export function endThinking(s: GameState, out: Out): void {
  s.phase = 'thinking_done';
  s.timer = null;
  out.event('thinking.ended');
}

export const roundHandlers: Handlers = {
  'round.intro'(s, _cmd, _ctx, out) {
    s.phase = 'round_intro';
    out.event('round.intro', { roundIndex: round(s).index });
  },

  'round.skip'(s, _cmd, ctx, out) {
    const r = round(s);
    s.usedQuestions.push(r.questionIndex);
    out.event('round.skipped', { questionIndex: r.questionIndex });
    const next = nextQuestionIndex(s);
    if (next === null) {
      finishGame(s, ctx, out);
      return;
    }
    s.round = newRound(r.index, next, r.tiebreak);
    s.phase = 'round_prep';
  },

  'thinking.start'(s, _cmd, ctx, out) {
    for (const p of s.players) p.thinkingDone = false;
    startTimer(s, 'thinking', thinkingSeconds(s), ctx.now);
    s.phase = 'thinking';
    out.event('thinking.started');
  },

  'thinking.done'(s, cmd, ctx, out) {
    const p = player(s, actorPlayerId(ctx));
    p.thinkingDone = cmd.done;
    out.event('thinking.done', { playerId: p.id, done: cmd.done });
    maybeAutoEndThinking(s, ctx, out);
  },

  'thinking.end'(s, _cmd, _ctx, out) {
    endThinking(s, out);
  },
};

export function maybeAutoEndThinking(s: GameState, _ctx: Ctx, out: Out): void {
  if (s.phase !== 'thinking' || !s.config.autoEndThinking) return;
  const ps = eligible(s);
  if (ps.length > 0 && ps.every((p) => p.thinkingDone)) endThinking(s, out);
}
