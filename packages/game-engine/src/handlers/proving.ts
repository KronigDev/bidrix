import { normalize } from '@bidrix/shared';
import type { Handlers } from './registry.ts';
import {
  addAttempt,
  changeStrikes,
  endProof,
  judgeAttempt,
  MAX_PENDING_ATTEMPTS,
  pendingCount,
  provingState,
} from '../proving.ts';
import { sideOfPlayer } from '../sides.ts';
import { actorPlayerId, fail, player } from '../util.ts';

export const provingHandlers: Handlers = {
  'proof.submit'(s, cmd, ctx, out) {
    const p = provingState(s);
    const pl = player(s, actorPlayerId(ctx));
    if (sideOfPlayer(s, pl.id) !== p.sideId) fail('NOT_ON_SIDE', 'Nur die Beweisseite reicht Antworten ein');
    if (pendingCount(p) >= MAX_PENDING_ATTEMPTS)
      fail('INVALID_TRANSITION', `Höchstens ${String(MAX_PENDING_ATTEMPTS)} offene Antworten`);
    // Ein erneut gesendeter Begriff (zweiter Tipp, neue actionId) darf keinen zweiten offenen Versuch anlegen,
    // sonst könnte er doppelt gewertet werden (z. B. ein zusätzliches Kreuz).
    const key = normalize(cmd.text);
    if (p.attempts.some((x) => x.verdict === 'pending' && normalize(x.text) === key))
      fail('ALREADY_PENDING', 'Dieser Begriff wartet bereits auf eine Wertung');
    const a = addAttempt(
      s,
      cmd.text,
      { source: 'player', playerId: pl.id, noteItemId: cmd.noteItemId ?? null },
      ctx,
    );
    // Nur Regie (die Projektion zeigt sie später auch der Beweisseite); `match` verweist auf verdeckte Lösungen.
    out.event('proof.submitted', { attempt: structuredClone(a) }, 'host');
  },

  'proof.record'(s, cmd, ctx, out) {
    const verdict = cmd.verdict ?? (cmd.answerId !== undefined ? 'correct' : null);
    // Falsch trägt keine Lösung; richtig/doppelt ohne Lösung lehnt judgeAttempt ab (INVALID_PAYLOAD).
    if (verdict === 'wrong' && cmd.answerId !== undefined)
      fail('INVALID_PAYLOAD', 'Ein falscher Begriff trägt keine Lösung');
    const a = addAttempt(s, cmd.text, { source: 'host', playerId: null, noteItemId: null }, ctx);
    out.event('proof.submitted', { attempt: structuredClone(a) }, 'host');
    if (verdict !== null) judgeAttempt(s, a, verdict, cmd.answerId, ctx, out);
  },

  'proof.judge'(s, cmd, ctx, out) {
    const a = provingState(s).attempts.find((x) => x.id === cmd.attemptId);
    if (!a) fail('NOT_FOUND', 'Versuch nicht gefunden');
    judgeAttempt(s, a, cmd.verdict, cmd.answerId, ctx, out);
  },

  'proof.strike'(s, cmd, ctx, out) {
    changeStrikes(s, cmd.delta, ctx, out);
  },

  'proof.end'(s, cmd, ctx, out) {
    provingState(s);
    endProof(s, cmd.result, 'host', ctx, out);
  },
};
