import { describe, expect, test } from 'vitest';
import { PHASES } from '../src/phases.ts';
import { TRANSITIONS, isAllowed } from '../src/transitions.ts';

describe('phases', () => {
  test('lists the bidding phases', () => {
    expect(PHASES).toEqual([
      'lobby',
      'round_prep',
      'round_intro',
      'thinking',
      'bidding',
      'proving',
      'round_resolution',
      'standings',
      'finished',
      'paused',
      'aborted',
    ]);
  });
});

describe('isAllowed', () => {
  test('players may bid and pass, but not award', () => {
    expect(isAllowed('bid.place', 'bidding', 'player')).toBe(true);
    expect(isAllowed('bid.pass', 'bidding', 'player')).toBe(true);
    expect(isAllowed('bid.award', 'bidding', 'player')).toBe(false);
    expect(isAllowed('bid.award', 'bidding', 'host')).toBe(true);
    expect(isAllowed('bid.place', 'thinking', 'player')).toBe(false);
  });
  test('proof.submit is player-only and not reversible', () => {
    expect(isAllowed('proof.submit', 'proving', 'player')).toBe(true);
    expect(isAllowed('proof.submit', 'proving', 'host')).toBe(false);
    expect(TRANSITIONS['proof.submit'].reversible).toBe(false);
  });
  test('timers run in thinking, bidding and proving; adjust also while paused', () => {
    for (const p of ['thinking', 'bidding', 'proving'] as const) {
      expect(isAllowed('timer.expire', p, 'system')).toBe(true);
      expect(isAllowed('timer.pause', p, 'host')).toBe(true);
    }
    expect(isAllowed('timer.adjust', 'paused', 'host')).toBe(true);
    expect(isAllowed('timer.pause', 'standings', 'host')).toBe(false);
  });
  test('team management', () => {
    expect(isAllowed('team.create', 'lobby', 'host')).toBe(true);
    expect(isAllowed('team.create', 'thinking', 'host')).toBe(false);
    expect(isAllowed('team.assign', 'thinking', 'host')).toBe(true);
    expect(isAllowed('player.chooseTeam', 'lobby', 'player')).toBe(true);
    expect(isAllowed('player.chooseTeam', 'round_prep', 'player')).toBe(true);
    expect(TRANSITIONS['team.create'].outsidePhaseError).toBe('SIDES_FROZEN');
    expect(TRANSITIONS['team.remove'].outsidePhaseError).toBe('SIDES_FROZEN');
  });
  test('Listrix turn commands are gone', () => {
    expect(isAllowed('turn.start', 'bidding', 'host')).toBe(false);
    expect(isAllowed('answer.submit', 'proving', 'player')).toBe(false);
  });
  test('every bidding and proving command is reversible except proof.submit', () => {
    for (const c of [
      'bidding.setOpener',
      'bid.place',
      'bid.pass',
      'bid.award',
      'bidding.close',
      'proof.record',
      'proof.judge',
      'proof.strike',
      'proof.end',
    ] as const)
      expect(TRANSITIONS[c].reversible).toBe(true);
  });
  test('nothing is allowed in the terminal phases', () => {
    for (const [type, rule] of Object.entries(TRANSITIONS)) {
      expect(rule.phases, type).not.toContain('finished');
      expect(rule.phases, type).not.toContain('aborted');
    }
  });
  test('unknown commands are rejected', () => {
    expect(isAllowed('nope', 'lobby', 'host')).toBe(false);
  });
});
