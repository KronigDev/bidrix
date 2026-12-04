import { describe, expect, test } from 'vitest';
import { TEAM_COLORS } from '@bidrix/shared';
import { activeSides, apply, membersOf, opponentsOf, sideOfPlayer, type GameState } from '../src/index.ts';
import {
  addPlayer,
  as,
  createTeam,
  expectError,
  host,
  lobby,
  newGame,
  run,
  step,
  sys,
  withPlayers,
} from './helpers.ts';

const start = { type: 'game.start' } as const;
const side = (s: GameState, id: string) => s.sides.find((x) => x.id === id);
const pl = (s: GameState, id: string) => s.players.find((x) => x.id === id);

describe('players', () => {
  test('creates a game in the lobby at version 0 without players or sides', () => {
    const s = newGame();
    expect(s.phase).toBe('lobby');
    expect(s.version).toBe(0);
    expect(s.players).toEqual([]);
    expect(s.sides).toEqual([]);
    expect(s.sidesFrozen).toBe(false);
    expect(s.round).toBeNull();
  });

  test('adds players in join order without a side', () => {
    const s = withPlayers(newGame(), ['A', 'B', 'C']);
    expect(s.players.map((p) => [p.id, p.joinOrder, p.sideId, p.hostManaged])).toEqual([
      ['A', 0, null, false],
      ['B', 1, null, false],
      ['C', 2, null, false],
    ]);
    expect(s.version).toBe(3);
  });

  test('host may add only host-managed guests, the system only device players', () => {
    const s = newGame();
    expectError(apply(s, addPlayer('G', false), host()), 'FORBIDDEN');
    expectError(apply(s, addPlayer('P', true), sys()), 'FORBIDDEN');
    const g = step(s, addPlayer('G', true), host());
    expect(pl(g, 'G')?.hostManaged).toBe(true);
    expectError(apply(s, addPlayer('X'), as('A')), 'FORBIDDEN');
  });

  test('rejects players beyond maxPlayers and duplicate ids', () => {
    const s = withPlayers(newGame({ maxPlayers: 2 }), ['A', 'B']);
    expectError(apply(s, addPlayer('C'), sys()), 'ROOM_FULL');
    expectError(apply(withPlayers(newGame(), ['A']), addPlayer('A'), sys()), 'INVALID_PAYLOAD');
  });

  test('rename validates the name length', () => {
    const s = step(withPlayers(newGame(), ['A']), { type: 'player.rename', playerId: 'A', name: '  Anna  ' });
    expect(pl(s, 'A')?.name).toBe('Anna');
    expectError(apply(s, { type: 'player.rename', playerId: 'A', name: ' ' }, host()), 'INVALID_PAYLOAD');
    expectError(
      apply(s, { type: 'player.rename', playerId: 'A', name: 'x'.repeat(33) }, host()),
      'INVALID_PAYLOAD',
    );
  });

  test('a player can only set their own ready state', () => {
    const s = step(withPlayers(newGame(), ['A', 'B']), { type: 'player.ready', ready: true }, as('B'));
    expect(pl(s, 'B')?.ready).toBe(true);
    expect(pl(s, 'A')?.ready).toBe(false);
  });

  test('removing a player in the lobby drops them entirely; players cannot remove anyone', () => {
    const s = withPlayers(newGame(), ['A', 'B', 'C']);
    expect(step(s, { type: 'player.remove', playerId: 'B' }).players.map((p) => p.id)).toEqual(['A', 'C']);
    expect(step(s, { type: 'player.remove', playerId: 'B' }, sys()).players.map((p) => p.id)).toEqual([
      'A',
      'C',
    ]);
    expectError(apply(s, { type: 'player.remove', playerId: 'B' }, as('A')), 'FORBIDDEN');
  });

  test('does not mutate the input state', () => {
    const s = lobby();
    const copy = structuredClone(s);
    apply(s, start, host());
    apply(s, { type: 'team.remove', teamId: 'T1' }, host());
    apply(s, { type: 'player.remove', playerId: 'A' }, host());
    expect(s).toEqual(copy);
  });

  test('rejects stale versions and commands not allowed in the phase', () => {
    expectError(apply(lobby(), { type: 'game.start', expectedVersion: 99 }, host()), 'STALE_VERSION');
    expectError(apply(lobby(), { type: 'player.ready', ready: true }, host()), 'FORBIDDEN');
  });
});

describe('teams', () => {
  test('creates teams in position order', () => {
    const s = run(
      newGame(),
      createTeam('T1', 'Team Rot', 'coral'),
      createTeam('T2', ' Team  Blau ', 'azure'),
    );
    expect(s.sides).toEqual([
      { id: 'T1', name: 'Team Rot', color: 'coral', position: 0, score: 0, thinkingDone: false },
      { id: 'T2', name: 'Team Blau', color: 'azure', position: 1, score: 0, thinkingDone: false },
    ]);
  });

  test('a 9th team is refused with TEAM_LIMIT', () => {
    const s = run(
      newGame(),
      ...TEAM_COLORS.map((c, i) => createTeam(`T${String(i)}`, `Team ${String(i)}`, c)),
    );
    expect(s.sides).toHaveLength(8);
    expectError(apply(s, createTeam('T9', 'Team 9', 'coral'), host()), 'TEAM_LIMIT');
  });

  test('team names are unique case-insensitively and 1–40 characters long', () => {
    const s = step(newGame(), createTeam('T1', 'Team Rot', 'coral'));
    expectError(apply(s, createTeam('T2', '  team rot ', 'azure'), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, createTeam('T2', '   ', 'azure'), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, createTeam('T2', 'x'.repeat(41), 'azure'), host()), 'INVALID_PAYLOAD');
    expectError(apply(s, createTeam('T1', 'Anders', 'azure'), host()), 'INVALID_PAYLOAD');
    expectError(
      apply(s, { type: 'team.create', team: { id: 'T2', name: 'X', color: 'pink' } } as never, host()),
      'INVALID_PAYLOAD',
    );
    expectError(
      apply(s, { type: 'team.update', teamId: 'T1', name: 'x'.repeat(41) }, host()),
      'INVALID_PAYLOAD',
    );
  });

  test('team.update renames and recolors; the own name may be kept with other casing', () => {
    const s = run(
      lobby(),
      { type: 'team.update', teamId: 'T1', name: 'TEAM ROT', color: 'lime' },
      { type: 'team.update', teamId: 'T2', name: 'Blau' },
    );
    expect(side(s, 'T1')).toMatchObject({ name: 'TEAM ROT', color: 'lime' });
    expect(side(s, 'T2')).toMatchObject({ name: 'Blau', color: 'azure' });
    expectError(apply(s, { type: 'team.update', teamId: 'T2', name: 'team rot' }, host()), 'INVALID_PAYLOAD');
    expectError(apply(s, { type: 'team.update', teamId: 'nope', name: 'X' }, host()), 'NOT_FOUND');
  });

  test('team.remove frees its members and renumbers positions', () => {
    let s = run(lobby(['A', 'B', 'C']), createTeam('T3', 'Team Grün', 'lime'));
    s = step(s, { type: 'team.remove', teamId: 'T1' });
    expect(s.sides.map((x) => [x.id, x.position])).toEqual([
      ['T2', 0],
      ['T3', 1],
    ]);
    expect(pl(s, 'A')?.sideId).toBeNull();
    expect(pl(s, 'C')?.sideId).toBeNull();
    expect(pl(s, 'B')?.sideId).toBe('T2');
    expectError(apply(s, { type: 'team.remove', teamId: 'T1' }, host()), 'NOT_FOUND');
  });

  test('team.assign moves players and can unassign them', () => {
    let s = step(lobby(['A', 'B']), { type: 'team.assign', playerId: 'A', teamId: 'T2' });
    expect(pl(s, 'A')?.sideId).toBe('T2');
    s = step(s, { type: 'team.assign', playerId: 'A', teamId: null });
    expect(pl(s, 'A')?.sideId).toBeNull();
    expectError(apply(s, { type: 'team.assign', playerId: 'A', teamId: 'nope' }, host()), 'NOT_FOUND');
    expectError(apply(s, { type: 'team.assign', playerId: 'nope', teamId: 'T1' }, host()), 'NOT_FOUND');
  });

  test('a team holds at most 8 members', () => {
    const names = Array.from({ length: 9 }, (_, i) => `P${String(i)}`);
    let s = run(withPlayers(newGame(), names), createTeam('T1', 'Rot', 'coral'));
    s = run(
      s,
      ...names.slice(0, 8).map((n) => ({ type: 'team.assign', playerId: n, teamId: 'T1' }) as const),
    );
    expectError(apply(s, { type: 'team.assign', playerId: 'P8', teamId: 'T1' }, host()), 'TEAM_LIMIT');
  });

  test('player.chooseTeam works only with teamSelection players', () => {
    const s = step(
      lobby(['A', 'B'], { teamSelection: 'players' }),
      { type: 'player.chooseTeam', teamId: 'T2' },
      as('A'),
    );
    expect(pl(s, 'A')?.sideId).toBe('T2');
    expectError(apply(s, { type: 'player.chooseTeam', teamId: 'nope' }, as('A')), 'NOT_FOUND');
    expectError(
      apply(
        lobby(['A', 'B'], { teamSelection: 'host' }),
        { type: 'player.chooseTeam', teamId: 'T2' },
        as('A'),
      ),
      'FORBIDDEN',
    );
  });

  test('team commands are not available in solo mode', () => {
    const s = withPlayers(newGame({ teamMode: 'solo' }), ['A', 'B']);
    expectError(apply(s, createTeam('T1', 'Rot', 'coral'), host()), 'INVALID_TRANSITION');
    expectError(apply(s, { type: 'player.chooseTeam', teamId: 'B' }, as('A')), 'INVALID_TRANSITION');
  });
});

describe('game.start', () => {
  test('team mode with a single team → NOT_ENOUGH_SIDES', () => {
    const s = run(withPlayers(newGame(), ['A', 'B']), createTeam('T1', 'Rot', 'coral'));
    expectError(apply(s, start, host()), 'NOT_ENOUGH_SIDES');
  });

  test('team mode with two empty teams starts (oral game)', () => {
    const s = run(newGame(), createTeam('T1', 'Rot', 'coral'), createTeam('T2', 'Blau', 'azure'), start);
    expect(s.phase).toBe('round_prep');
    expect(s.sides.map((x) => x.id)).toEqual(['T1', 'T2']);
    expect(s.sidesFrozen).toBe(true);
    expect(s.round).toMatchObject({ index: 0, questionIndex: 0, tiebreak: false, sideIds: ['T1', 'T2'] });
  });

  test('solo mode with one player → NOT_ENOUGH_SIDES', () => {
    expectError(apply(withPlayers(newGame({ teamMode: 'solo' }), ['A']), start, host()), 'NOT_ENOUGH_SIDES');
  });

  test('solo mode with three players creates three sides with the player ids', () => {
    let s = withPlayers(newGame({ teamMode: 'solo' }), ['A', 'B']);
    s = step(s, addPlayer('C', true), host());
    s = step(s, start);
    expect(s.sides).toEqual([
      { id: 'A', name: 'Spieler A', color: TEAM_COLORS[0], position: 0, score: 0, thinkingDone: false },
      { id: 'B', name: 'Spieler B', color: TEAM_COLORS[1], position: 1, score: 0, thinkingDone: false },
      { id: 'C', name: 'Spieler C', color: TEAM_COLORS[2], position: 2, score: 0, thinkingDone: false },
    ]);
    expect(s.players.map((p) => p.sideId)).toEqual(['A', 'B', 'C']);
    expect(s.round?.sideIds).toEqual(['A', 'B', 'C']);
  });

  test('solo colors cycle through TEAM_COLORS', () => {
    const names = Array.from({ length: 10 }, (_, i) => `P${String(i)}`);
    const s = step(withPlayers(newGame({ teamMode: 'solo' }), names), start);
    expect(s.sides[8]?.color).toBe(TEAM_COLORS[0]);
    expect(s.sides[9]?.color).toBe(TEAM_COLORS[1]);
  });

  test('needs at least one question; players cannot start', () => {
    expectError(apply(lobby(['A', 'B'], {}, []), start, host()), 'INVALID_PAYLOAD');
    expectError(apply(lobby(), start, as('A')), 'FORBIDDEN');
  });

  test('bumps the version and clears the undo stack', () => {
    const s0 = lobby();
    const s = step(s0, start);
    expect(s.version).toBe(s0.version + 1);
    expect(s.undoStack).toEqual([]);
  });
});

describe('after game.start', () => {
  test('sides are frozen: team.create and team.remove → SIDES_FROZEN', () => {
    const s = step(lobby(), start);
    expect(s.sidesFrozen).toBe(true);
    expectError(apply(s, createTeam('T3', 'Grün', 'lime'), host()), 'SIDES_FROZEN');
    expectError(apply(s, { type: 'team.remove', teamId: 'T1' }, host()), 'SIDES_FROZEN');
  });

  test('team.assign still works and points stay with the team', () => {
    const s0 = step(lobby(['A', 'B']), start);
    s0.sides = s0.sides.map((x) => (x.id === 'T1' ? { ...x, score: 7 } : x));
    const s = step(s0, { type: 'team.assign', playerId: 'A', teamId: 'T2' });
    expect(pl(s, 'A')?.sideId).toBe('T2');
    expect(side(s, 'T1')?.score).toBe(7);
    expect(side(s, 'T2')?.score).toBe(0);
  });

  test('team.update keeps the score', () => {
    const s0 = step(lobby(), start);
    s0.sides = s0.sides.map((x) => (x.id === 'T2' ? { ...x, score: 3 } : x));
    const s = step(s0, { type: 'team.update', teamId: 'T2', name: 'Die Blauen', color: 'teal' });
    expect(side(s, 'T2')).toMatchObject({ name: 'Die Blauen', color: 'teal', score: 3 });
  });

  test('solo mode: late join is impossible and team.assign is not available', () => {
    const s = step(withPlayers(newGame({ teamMode: 'solo', allowLateJoin: true }), ['A', 'B']), start);
    expectError(apply(s, addPlayer('Z'), sys()), 'LATE_JOIN_DISABLED');
    expectError(apply(s, addPlayer('G', true), host()), 'LATE_JOIN_DISABLED');
    expectError(apply(s, { type: 'team.assign', playerId: 'A', teamId: 'B' }, host()), 'INVALID_TRANSITION');
  });

  test('solo mode: renaming a player renames their side', () => {
    const s = step(step(withPlayers(newGame({ teamMode: 'solo' }), ['A', 'B']), start), {
      type: 'player.rename',
      playerId: 'A',
      name: 'Anna',
    });
    expect(side(s, 'A')?.name).toBe('Anna');
  });

  test('team mode with allowLateJoin: late player joins without a side', () => {
    const s = step(step(lobby(['A', 'B']), start), addPlayer('Z'), sys());
    expect(pl(s, 'Z')).toMatchObject({ sideId: null, joinOrder: 2 });
    expectError(
      apply(step(lobby(['A', 'B'], { allowLateJoin: false }), start), addPlayer('Z'), sys()),
      'LATE_JOIN_DISABLED',
    );
  });

  test('a late joiner without a team may choose one in round_prep (teamSelection players)', () => {
    const s0 = step(step(lobby(['A', 'B'], { teamSelection: 'players' }), start), addPlayer('Z'), sys());
    expect(s0.phase).toBe('round_prep');
    const s = step(s0, { type: 'player.chooseTeam', teamId: 'T2' }, as('Z'));
    expect(pl(s, 'Z')?.sideId).toBe('T2');
  });

  test('a player with a team cannot switch themselves after start', () => {
    const s = step(lobby(['A', 'B'], { teamSelection: 'players' }), start);
    expectError(apply(s, { type: 'player.chooseTeam', teamId: 'T2' }, as('A')), 'INVALID_TRANSITION');
  });

  test('team.create after the game finished/aborted stays INVALID_TRANSITION', () => {
    const s = { ...step(lobby(), start), phase: 'aborted' as const };
    expectError(apply(s, createTeam('T3', 'Grün', 'lime'), host()), 'INVALID_TRANSITION');
  });

  test('removing a player after start marks them removed', () => {
    const s = step(step(lobby(['A', 'B', 'C']), start), { type: 'player.remove', playerId: 'C' });
    expect(pl(s, 'C')?.removed).toBe(true);
    expect(membersOf(s, 'T1').map((p) => p.id)).toEqual(['A']);
  });
});

describe('sides helpers', () => {
  test('activeSides, membersOf, sideOfPlayer, opponentsOf', () => {
    const s = step(lobby(['A', 'B', 'C']), createTeam('T3', 'Grün', 'lime'));
    expect(activeSides(s).map((x) => x.id)).toEqual(['T1', 'T2', 'T3']);
    expect(membersOf(s, 'T1').map((p) => p.id)).toEqual(['A', 'C']);
    expect(sideOfPlayer(s, 'B')).toBe('T2');
    expect(sideOfPlayer(s, 'nope')).toBeNull();
    expect(opponentsOf(s, 'T2').map((x) => x.id)).toEqual(['T1', 'T3']);
    const tb = { ...s, tiebreakSideIds: ['T1', 'T3'] };
    expect(activeSides(tb).map((x) => x.id)).toEqual(['T1', 'T3']);
    expect(opponentsOf(tb, 'T1').map((x) => x.id)).toEqual(['T3']);
  });
});
