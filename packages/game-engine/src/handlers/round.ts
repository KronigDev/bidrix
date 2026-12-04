import type { Handlers } from './registry.ts';
import { enterBidding } from '../bidding.ts';
import { prepareRound } from '../rounds.ts';
import { membersOf } from '../sides.ts';
import { clearTimer, startTimer, thinkingSeconds } from '../timer.ts';
import type { Ctx, GameState } from '../types.ts';
import { actorPlayerId, fail, player, round, side, type Out } from '../util.ts';
import { finishGame } from './finish.ts';

/** Beendet die Überlegungszeit (Regie, Timerablauf oder alle Seiten fertig) und eröffnet die Bietphase. */
export function endThinking(s: GameState, ctx: Ctx, out: Out): void {
  clearTimer(s);
  out.event('thinking.ended');
  enterBidding(s, ctx, out);
}

/** Mit `autoEndThinking` endet die Überlegungszeit, sobald alle Seiten der Runde fertig gemeldet haben. */
export function maybeAutoEndThinking(s: GameState, ctx: Ctx, out: Out): void {
  if (s.phase !== 'thinking' || !s.config.autoEndThinking) return;
  // Seiten ohne (nicht entfernte) Mitglieder mit eigenem Gerät können nie „fertig“ melden und blockieren nicht.
  const ids = round(s).sideIds.filter((id) => membersOf(s, id).some((p) => !p.hostManaged));
  if (ids.length > 0 && ids.every((id) => s.sides.find((x) => x.id === id)?.thinkingDone === true))
    endThinking(s, ctx, out);
}

export const roundHandlers: Handlers = {
  'round.intro'(s, _cmd, _ctx, out) {
    // `game.start`, `round.skip` und `round.next` bereiten die Runde vor; nur ohne vorbereitete Runde hier.
    if (!s.round || s.usedQuestions.includes(s.round.questionIndex)) {
      if (!prepareRound(s)) fail('INVALID_TRANSITION', 'Keine Frage mehr übrig');
    }
    s.phase = 'round_intro';
    out.event('round.intro', { roundIndex: round(s).index });
  },

  'round.skip'(s, _cmd, ctx, out) {
    const r = round(s);
    s.usedQuestions.push(r.questionIndex);
    out.event('round.skipped', { roundIndex: r.index, questionIndex: r.questionIndex });
    clearTimer(s);
    if (!prepareRound(s, r.tiebreak)) {
      finishGame(s, ctx, out);
      return;
    }
    s.phase = 'round_prep';
  },

  'thinking.start'(s, _cmd, ctx, out) {
    for (const p of s.players) p.thinkingDone = false;
    for (const x of s.sides) x.thinkingDone = false;
    startTimer(s, 'thinking', thinkingSeconds(s), ctx.now);
    s.phase = 'thinking';
    out.event('thinking.started');
  },

  'thinking.done'(s, cmd, ctx, out) {
    const p = player(s, actorPlayerId(ctx));
    if (p.sideId === null || !round(s).sideIds.includes(p.sideId))
      fail('NOT_ON_SIDE', 'Spieler gehört zu keiner Seite dieser Runde');
    const x = side(s, p.sideId);
    p.thinkingDone = cmd.done;
    x.thinkingDone = cmd.done;
    out.event('thinking.done', { sideId: x.id, playerId: p.id, done: cmd.done });
    maybeAutoEndThinking(s, ctx, out);
  },

  'thinking.end'(s, _cmd, ctx, out) {
    endThinking(s, ctx, out);
  },
};
