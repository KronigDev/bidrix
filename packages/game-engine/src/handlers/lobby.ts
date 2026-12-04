import { MAX_TEAMS, TEAM_COLORS } from '@bidrix/shared';
import type { Handlers } from './registry.ts';
import { drawSeed, shuffleWithSeed } from '../questions.ts';
import { activeSides } from '../sides.ts';
import type { GameState, PlayerState, RoundState, SideState } from '../types.ts';
import { activePlayers, actorPlayerId, cleanName, cleanTeamName, fail, player, side } from '../util.ts';

/** Höchstzahl Mitglieder je Team (Spezifikation: 1–8 Mitglieder; leere Teams sind erlaubt). */
export const MAX_TEAM_MEMBERS = 8;

function requireTeamMode(s: GameState): void {
  if (s.config.teamMode !== 'teams') fail('INVALID_TRANSITION', 'Nur im Teammodus');
}

function requireUniqueTeamName(s: GameState, name: string, exceptId: string | null): void {
  const key = name.toLowerCase();
  if (s.sides.some((t) => t.id !== exceptId && t.name.toLowerCase() === key))
    fail('INVALID_PAYLOAD', 'Teamname ist bereits vergeben');
}

/** Ordnet einen Spieler einem Team zu (oder löst die Zuordnung mit `null`). */
function assignToTeam(s: GameState, p: PlayerState, teamId: string | null): void {
  if (teamId !== null) {
    side(s, teamId);
    const members = s.players.filter((x) => !x.removed && x.sideId === teamId && x.id !== p.id).length;
    if (members >= MAX_TEAM_MEMBERS)
      fail('TEAM_LIMIT', `Ein Team hat höchstens ${String(MAX_TEAM_MEMBERS)} Mitglieder`);
  }
  p.sideId = teamId;
}

function renumber(sides: SideState[]): void {
  sides.forEach((x, i) => {
    x.position = i;
  });
}

export const lobbyHandlers: Handlers = {
  'player.add'(s, cmd, ctx, out) {
    const { id, name, avatarSeed, hostManaged } = cmd.player;
    // Die Regie legt nur Gastspieler ohne Gerät an; Spieler mit Gerät kommen über den Server (system).
    if (ctx.actor.role === 'host' && !hostManaged) fail('FORBIDDEN', 'Die Regie legt nur Gastspieler an');
    if (ctx.actor.role === 'system' && hostManaged) fail('FORBIDDEN', 'Gastspieler legt nur die Regie an');
    if (s.players.some((p) => p.id === id)) fail('INVALID_PAYLOAD', 'Spieler existiert bereits');
    if (s.phase !== 'lobby') {
      // Im Einzelmodus wäre jeder neue Spieler eine neue Seite – die Seiten sind ab Spielstart eingefroren.
      if (s.config.teamMode === 'solo')
        fail('LATE_JOIN_DISABLED', 'Im Einzelmodus ist ein späterer Beitritt nicht möglich');
      if (!s.config.allowLateJoin) fail('LATE_JOIN_DISABLED');
    }
    if (activePlayers(s).length >= s.config.maxPlayers) fail('ROOM_FULL');
    const joinOrder = s.players.reduce((m, p) => Math.max(m, p.joinOrder + 1), 0);
    s.players.push({
      id,
      name: cleanName(name),
      avatarSeed: avatarSeed.slice(0, 64),
      joinOrder,
      sideId: null,
      ready: false,
      thinkingDone: false,
      removed: false,
      hostManaged,
    });
    out.event('player.added', { playerId: id, hostManaged });
  },

  'player.remove'(s, cmd, _ctx, out) {
    const p = player(s, cmd.playerId);
    if (s.phase === 'lobby') {
      s.players = s.players.filter((x) => x.id !== p.id);
    } else {
      // Die Seite bleibt bestehen (Seiten sind eingefroren, Punkte gehören der Seite).
      p.removed = true;
    }
    out.event('player.removed', { playerId: p.id });
  },

  'player.rename'(s, cmd, _ctx, out) {
    const p = player(s, cmd.playerId);
    p.name = cleanName(cmd.name);
    // Im Einzelmodus trägt die Seite den Spielernamen.
    if (s.config.teamMode === 'solo') {
      const own = s.sides.find((x) => x.id === p.id);
      if (own) own.name = p.name;
    }
    out.event('player.renamed', { playerId: p.id });
  },

  'player.ready'(s, cmd, ctx, out) {
    const p = player(s, actorPlayerId(ctx));
    p.ready = cmd.ready;
    out.event('player.ready', { playerId: p.id, ready: cmd.ready });
  },

  'player.chooseTeam'(s, cmd, ctx, out) {
    requireTeamMode(s);
    if (s.config.teamSelection !== 'players') fail('FORBIDDEN', 'Teams werden von der Regie zugeordnet');
    const p = player(s, actorPlayerId(ctx));
    // Nach Spielstart wählt nur, wer noch kein Team hat (Spätbeitritt); Wechsel verschiebt nur die Regie.
    if (s.sidesFrozen && p.sideId !== null)
      fail('INVALID_TRANSITION', 'Teamwechsel im laufenden Spiel nur durch die Regie');
    assignToTeam(s, p, cmd.teamId);
    out.event('player.teamChanged', { playerId: p.id, sideId: cmd.teamId });
  },

  'team.create'(s, cmd, _ctx, out) {
    requireTeamMode(s);
    const { id, color } = cmd.team;
    if (s.sides.length >= MAX_TEAMS) fail('TEAM_LIMIT', `Höchstens ${String(MAX_TEAMS)} Teams`);
    if (s.sides.some((t) => t.id === id)) fail('INVALID_PAYLOAD', 'Team existiert bereits');
    const name = cleanTeamName(cmd.team.name);
    requireUniqueTeamName(s, name, null);
    s.sides.push({ id, name, color, position: s.sides.length, score: 0, thinkingDone: false });
    out.event('team.created', { teamId: id });
  },

  'team.update'(s, cmd, _ctx, out) {
    requireTeamMode(s);
    const t = side(s, cmd.teamId);
    if (cmd.name !== undefined) {
      const name = cleanTeamName(cmd.name);
      requireUniqueTeamName(s, name, t.id);
      t.name = name;
    }
    if (cmd.color !== undefined) t.color = cmd.color;
    out.event('team.updated', { teamId: t.id });
  },

  'team.remove'(s, cmd, _ctx, out) {
    requireTeamMode(s);
    const t = side(s, cmd.teamId);
    s.sides = s.sides.filter((x) => x.id !== t.id);
    renumber(s.sides);
    for (const p of s.players) if (p.sideId === t.id) p.sideId = null;
    out.event('team.removed', { teamId: t.id });
  },

  'team.assign'(s, cmd, _ctx, out) {
    requireTeamMode(s);
    const p = player(s, cmd.playerId);
    assignToTeam(s, p, cmd.teamId);
    out.event('player.teamChanged', { playerId: p.id, sideId: cmd.teamId });
  },

  'game.start'(s, _cmd, ctx, out) {
    if (s.config.teamMode === 'solo') {
      const ps = activePlayers(s).sort((a, b) => a.joinOrder - b.joinOrder);
      if (ps.length < 2) fail('NOT_ENOUGH_SIDES', 'Mindestens zwei Spieler nötig');
      s.sides = ps.map((p, i) => ({
        id: p.id,
        name: p.name,
        color: TEAM_COLORS[i % TEAM_COLORS.length] ?? TEAM_COLORS[0],
        position: i,
        score: 0,
        thinkingDone: false,
      }));
      for (const p of ps) p.sideId = p.id;
    } else if (s.sides.length < 2) {
      fail('NOT_ENOUGH_SIDES', 'Mindestens zwei Teams nötig');
    }
    if (s.questions.length === 0) fail('INVALID_PAYLOAD', 'Keine Fragen');
    if (s.config.shuffleQuestions) {
      // Zufall nur über ctx; der Seed wird gespeichert, damit Wiederherstellung und Undo stabil bleiben.
      const seed = drawSeed(ctx);
      s.questions = shuffleWithSeed(s.questions, seed);
      s.questionSeed = seed;
      out.event('questions.shuffled', { seed }, 'host');
    }
    s.sidesFrozen = true;
    for (const p of s.players) p.thinkingDone = false;
    s.round = newRound(
      0,
      0,
      false,
      activeSides(s).map((x) => x.id),
    );
    s.phase = 'round_prep';
    out.event('game.started', { at: ctx.now, sideIds: s.round.sideIds });
  },
};

/** Frischer Rundenzustand; Bieten und Beweisen beginnen erst in ihren Phasen (Task 4–6). */
export function newRound(
  index: number,
  questionIndex: number,
  tiebreak: boolean,
  sideIds: string[],
): RoundState {
  return {
    index,
    questionIndex,
    tiebreak,
    sideIds,
    openerSideId: null,
    bidding: null,
    proving: null,
    outcome: null,
    reveals: [],
    repeats: 0,
  };
}
