import type { Handlers } from './registry.ts';
import { activePlayers, actorPlayerId, cleanName, fail, player } from '../util.ts';
import { drawSeed, shuffleWithSeed } from '../questions.ts';
import { afterPlayerLeft } from './turn-effects.ts';

export const lobbyHandlers: Handlers = {
  'player.add'(s, cmd, _ctx, out) {
    if (s.players.some((p) => p.id === cmd.playerId)) fail('INVALID_PAYLOAD', 'Spieler existiert bereits');
    if (s.phase !== 'lobby' && !s.config.allowLateJoin) fail('LATE_JOIN_DISABLED');
    if (activePlayers(s).length >= s.config.maxPlayers) fail('ROOM_FULL');
    const joinOrder = s.players.reduce((m, p) => Math.max(m, p.joinOrder + 1), 0);
    s.players.push({
      id: cmd.playerId,
      name: cleanName(cmd.name),
      avatarSeed: cmd.avatarSeed.slice(0, 64),
      joinOrder,
      ready: false,
      thinkingDone: false,
      sittingOut: false,
      removed: false,
      score: 0,
      stats: { correct: 0, wrong: 0, duplicates: 0, passes: 0, timeouts: 0 },
    });
    out.event('player.added', { playerId: cmd.playerId });
  },

  'player.remove'(s, cmd, ctx, out) {
    const p = player(s, cmd.playerId);
    if (s.phase === 'lobby') {
      s.players = s.players.filter((x) => x.id !== p.id);
    } else {
      p.removed = true;
      afterPlayerLeft(s, p.id, ctx, out);
    }
    out.event('player.removed', { playerId: p.id });
  },

  'player.rename'(s, cmd, _ctx, out) {
    player(s, cmd.playerId).name = cleanName(cmd.name);
    out.event('player.renamed', { playerId: cmd.playerId });
  },

  'player.reorder'(s, cmd, _ctx, out) {
    const active = activePlayers(s).map((p) => p.id);
    const order = cmd.order;
    const valid =
      order.length === active.length &&
      new Set(order).size === order.length &&
      order.every((id) => active.includes(id));
    if (!valid) fail('INVALID_PAYLOAD', 'Reihenfolge muss alle aktiven Spieler genau einmal enthalten');
    const removed = s.players.filter((p) => p.removed);
    s.players = [...order.map((id) => player(s, id)), ...removed];
    out.event('player.reordered', { order });
  },

  'player.sitOut'(s, cmd, ctx, out) {
    const p = player(s, cmd.playerId);
    p.sittingOut = cmd.sittingOut;
    if (cmd.sittingOut) afterPlayerLeft(s, p.id, ctx, out);
    out.event('player.sitOut', { playerId: p.id, sittingOut: cmd.sittingOut });
  },

  'player.ready'(s, cmd, ctx, out) {
    const p = player(s, actorPlayerId(ctx));
    p.ready = cmd.ready;
    out.event('player.ready', { playerId: p.id, ready: cmd.ready });
  },

  'game.start'(s, _cmd, ctx, out) {
    if (activePlayers(s).length < s.config.minPlayers) fail('NOT_ENOUGH_PLAYERS');
    if (s.questions.length === 0) fail('INVALID_PAYLOAD', 'Keine Fragen');
    if (s.config.shuffleQuestions) {
      // Zufall nur über ctx; der Seed wird gespeichert, damit Wiederherstellung und Undo stabil bleiben.
      const seed = drawSeed(ctx);
      s.questions = shuffleWithSeed(s.questions, seed);
      s.questionSeed = seed;
      out.event('questions.shuffled', { seed }, 'host');
    }
    s.round = newRound(0, 0, false);
    s.phase = 'round_prep';
    out.event('game.started', { at: ctx.now });
  },
};

export function newRound(index: number, questionIndex: number, tiebreak: boolean) {
  return {
    index,
    questionIndex,
    tiebreak,
    order: [],
    activePlayerId: null,
    failedSinceCorrect: [],
    wrongThisTurn: 0,
    attempts: [],
    reveals: [],
    assignedAnswerId: null,
    endReason: null,
  };
}
