import { describe, expect, test } from 'vitest';
import { apply, createGame } from '../src/index.ts';
import { as, BUNDESLAENDER, config, expectError, host, lobby, step, sys, T0 } from './helpers.ts';

describe('lobby', () => {
  test('creates a game in the lobby at version 0', () => {
    const s = createGame({ id: 'g', config: config(), questions: [BUNDESLAENDER], now: T0 });
    expect(s.phase).toBe('lobby');
    expect(s.version).toBe(0);
    expect(s.players).toEqual([]);
  });

  test('adds players in join order', () => {
    const s = lobby(['A', 'B', 'C']);
    expect(s.players.map((p) => p.id)).toEqual(['A', 'B', 'C']);
    expect(s.players.map((p) => p.joinOrder)).toEqual([0, 1, 2]);
    expect(s.version).toBe(3);
  });

  test('rejects players beyond maxPlayers', () => {
    const s = lobby(['A', 'B'], { maxPlayers: 2 });
    expectError(
      apply(s, { type: 'player.add', playerId: 'C', name: 'C', avatarSeed: 'c' }, sys()),
      'ROOM_FULL',
    );
  });

  test('rejects a duplicate player id', () => {
    const s = lobby(['A']);
    expectError(
      apply(s, { type: 'player.add', playerId: 'A', name: 'A', avatarSeed: 'a' }, sys()),
      'INVALID_PAYLOAD',
    );
  });

  test('a player can only set their own ready state', () => {
    const s = step(lobby(), { type: 'player.ready', ready: true }, as('B'));
    expect(s.players.find((p) => p.id === 'B')?.ready).toBe(true);
    expect(s.players.find((p) => p.id === 'A')?.ready).toBe(false);
  });

  test('players cannot start the game', () => {
    expectError(apply(lobby(), { type: 'game.start' }, as('A')), 'FORBIDDEN');
  });

  test('game.start needs minPlayers', () => {
    expectError(apply(lobby(['A']), { type: 'game.start' }, host()), 'NOT_ENOUGH_PLAYERS');
  });

  test('game.start moves to round_prep and bumps the version', () => {
    const s0 = lobby(['A', 'B']);
    const s = step(s0, { type: 'game.start' });
    expect(s.phase).toBe('round_prep');
    expect(s.version).toBe(s0.version + 1);
    expect(s.round?.index).toBe(0);
    expect(s.round?.questionIndex).toBe(0);
  });

  test('rejects commands that are not allowed in the current phase', () => {
    expectError(apply(lobby(), { type: 'thinking.start' }, host()), 'INVALID_TRANSITION');
  });

  test('rejects a stale expectedVersion', () => {
    expectError(apply(lobby(), { type: 'game.start', expectedVersion: 99 }, host()), 'STALE_VERSION');
  });

  test('does not mutate the input state', () => {
    const s = lobby();
    const copy = structuredClone(s);
    apply(s, { type: 'game.start' }, host());
    apply(s, { type: 'player.remove', playerId: 'A' }, host());
    expect(s).toEqual(copy);
  });

  test('reorder must be a permutation of the active players', () => {
    const s = step(lobby(), { type: 'player.reorder', order: ['C', 'A', 'B'] });
    expect(s.players.map((p) => p.id)).toEqual(['C', 'A', 'B']);
    expectError(apply(s, { type: 'player.reorder', order: ['A', 'B'] }, host()), 'INVALID_PAYLOAD');
    expectError(apply(s, { type: 'player.reorder', order: ['A', 'B', 'X'] }, host()), 'INVALID_PAYLOAD');
  });

  test('rename validates the name length', () => {
    const s = step(lobby(), { type: 'player.rename', playerId: 'A', name: '  Anna  ' });
    expect(s.players[0]?.name).toBe('Anna');
    expectError(apply(s, { type: 'player.rename', playerId: 'A', name: ' ' }, host()), 'INVALID_PAYLOAD');
    expectError(
      apply(s, { type: 'player.rename', playerId: 'A', name: 'x'.repeat(33) }, host()),
      'INVALID_PAYLOAD',
    );
  });

  test('late join is refused when disabled', () => {
    const s = step(lobby(['A', 'B'], { allowLateJoin: false }), { type: 'game.start' });
    expectError(
      apply(s, { type: 'player.add', playerId: 'Z', name: 'Z', avatarSeed: 'z' }, sys()),
      'LATE_JOIN_DISABLED',
    );
  });

  test('late join appends the player when allowed', () => {
    const s0 = step(lobby(['A', 'B']), { type: 'game.start' });
    const s = step(s0, { type: 'player.add', playerId: 'Z', name: 'Z', avatarSeed: 'z' }, sys());
    expect(s.players.map((p) => p.id)).toEqual(['A', 'B', 'Z']);
  });

  test('removing a player in the lobby drops them entirely', () => {
    const s = step(lobby(), { type: 'player.remove', playerId: 'B' });
    expect(s.players.map((p) => p.id)).toEqual(['A', 'C']);
  });

  test('the server (system) may remove a player who leaves on their own', () => {
    const s = step(lobby(), { type: 'player.remove', playerId: 'B' }, sys());
    expect(s.players.map((p) => p.id)).toEqual(['A', 'C']);
  });

  test('a player cannot remove anyone', () => {
    expectError(apply(lobby(), { type: 'player.remove', playerId: 'B' }, as('A')), 'FORBIDDEN');
  });
});
