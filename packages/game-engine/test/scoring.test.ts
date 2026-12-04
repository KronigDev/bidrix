import { describe, expect, test } from 'vitest';
import type { GameConfig } from '@bidrix/shared';
import { apply, type Command, type GameState, type Outcome } from '../src/index.ts';
import { computeAwards } from '../src/scoring.ts';
import { as, host, run, soloProving, teamsProving, type Step } from './helpers.ts';

const submit = (text: string): Step => [{ type: 'proof.submit', text }, as('A')];

/** Spieler reicht ein, Regie wertet den Versuch; liefert das Apply-Ergebnis des Urteils. */
function judgeNext(s: GameState, text: string, verdict: 'correct' | 'wrong', answerId?: string) {
  const t = run(s, submit(text));
  const id = t.round?.proving?.attempts.at(-1)?.id ?? '';
  const cmd: Command =
    answerId === undefined
      ? { type: 'proof.judge', attemptId: id, verdict }
      : { type: 'proof.judge', attemptId: id, verdict, answerId };
  return apply(t, cmd, host());
}

function stateOf(r: ReturnType<typeof apply>): GameState {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.state;
}

const CORRECT: [string, string][] = [
  ['Bayern', 'by'],
  ['Hessen', 'he'],
  ['Berlin', 'be'],
  ['Bremen', 'hb'],
  ['Hamburg', 'hh'],
  ['Saarland', 'sl'],
];

/** Wertet `n` richtige Antworten; liefert das Ergebnis der letzten Wertung. */
function correctN(s: GameState, n: number) {
  let cur = s;
  let r!: ReturnType<typeof apply>;
  for (const [text, id] of CORRECT.slice(0, n)) {
    r = judgeNext(cur, text, 'correct', id);
    cur = stateOf(r);
  }
  return r;
}

function wrongN(s: GameState, n: number) {
  let cur = s;
  let r!: ReturnType<typeof apply>;
  for (let i = 0; i < n; i++) {
    r = judgeNext(cur, `Falsch ${String(i)}`, 'wrong');
    cur = stateOf(r);
  }
  return r;
}

describe('scoring through the proof', () => {
  test('teams: T1 bids 4, 4× correct → success, +4 bid_success', () => {
    const r = correctN(teamsProving(4), 4);
    expect(r.ok && r.state.phase).toBe('round_resolution');
    expect(r.ok && r.scoreDeltas).toEqual([
      { sideId: 'T1', delta: 4, reason: 'bid_success', roundIndex: 0, attemptId: null },
    ]);
    expect(r.ok && r.state.round?.outcome).toMatchObject({
      result: 'success',
      reason: 'target',
      awards: { T1: 4 },
    });
  });

  test('teams: 3× wrong → failure, opponents get the full bid', () => {
    const r = wrongN(teamsProving(4), 3);
    expect(r.ok && r.state.round?.outcome).toMatchObject({
      result: 'failure',
      reason: 'strikes',
      strikes: 3,
    });
    expect(r.ok && r.scoreDeltas).toEqual([
      { sideId: 'T2', delta: 4, reason: 'bid_failure', roundIndex: 0, attemptId: null },
    ]);
  });

  test('solo, 3 sides, bid 5 failure → B +2, C +2', () => {
    const r = wrongN(soloProving(5), 3);
    expect(r.ok && r.scoreDeltas.map((d) => [d.sideId, d.delta, d.reason])).toEqual([
      ['B', 2, 'bid_failure'],
      ['C', 2, 'bid_failure'],
    ]);
    expect(r.ok && r.state.sides.map((x) => [x.id, x.score])).toEqual([
      ['A', 0],
      ['B', 2],
      ['C', 2],
    ]);
  });

  test('solo, bid 1 failure → no booking', () => {
    const r = wrongN(soloProving(1), 3);
    expect(r.ok && r.state.round?.outcome).toMatchObject({ result: 'failure', awards: {} });
    expect(r.ok && r.scoreDeltas).toEqual([]);
  });

  test('bidder_minus → bidder −bid', () => {
    const r = wrongN(teamsProving(4, { failurePoints: 'bidder_minus' }), 3);
    expect(r.ok && r.scoreDeltas).toEqual([
      { sideId: 'T1', delta: -4, reason: 'bid_failure', roundIndex: 0, attemptId: null },
    ]);
    expect(r.ok && r.state.sides.find((x) => x.id === 'T1')?.score).toBe(-4);
  });

  test('bid_plus_extra with endProofAtTarget false: 6 correct on bid 4 → +6', () => {
    const over: Partial<GameConfig> = { successPoints: 'bid_plus_extra', endProofAtTarget: false };
    const s = stateOf(correctN(teamsProving(4, over), 6));
    expect(s.phase).toBe('proving');
    const r = apply(s, { type: 'proof.end', result: 'success' }, host());
    expect(r.ok && r.scoreDeltas).toEqual([
      { sideId: 'T1', delta: 6, reason: 'bid_success', roundIndex: 0, attemptId: null },
    ]);
  });
});

describe('computeAwards', () => {
  const base = (result: Outcome['result'], bid: number, correct: number): Omit<Outcome, 'awards'> => ({
    result,
    sideId: 'A',
    bid,
    correct,
    strikes: 0,
    reason: 'host',
  });
  const solo = (over: Partial<GameConfig> = {}) => soloProving(5, over);
  const teams = (over: Partial<GameConfig> = {}) => teamsProving(4, over);

  test('success: bid, or bid plus extra answers', () => {
    expect(computeAwards(solo(), base('success', 4, 6))).toEqual({ A: 4 });
    expect(computeAwards(solo({ successPoints: 'bid_plus_extra' }), base('success', 4, 6))).toEqual({ A: 6 });
    // Weniger richtige als geboten (Regie beendet mit Erfolg): keine negative Zusatzwertung.
    expect(computeAwards(solo({ successPoints: 'bid_plus_extra' }), base('success', 4, 2))).toEqual({ A: 4 });
  });

  test('failure variants', () => {
    expect(computeAwards(solo(), base('failure', 5, 0))).toEqual({ B: 2, C: 2 });
    expect(computeAwards(solo({ failurePoints: 'opponents_full' }), base('failure', 5, 0))).toEqual({
      B: 5,
      C: 5,
    });
    expect(computeAwards(solo({ failurePoints: 'opponents_half' }), base('failure', 1, 0))).toEqual({});
    expect(computeAwards(solo({ failurePoints: 'none' }), base('failure', 5, 0))).toEqual({});
    expect(computeAwards(solo({ failurePoints: 'bidder_minus' }), base('failure', 5, 0))).toEqual({ A: -5 });
    expect(computeAwards(teams(), { ...base('failure', 4, 0), sideId: 'T1' })).toEqual({ T2: 4 });
    expect(
      computeAwards(teams({ failurePoints: 'opponents_half' }), { ...base('failure', 5, 0), sideId: 'T1' }),
    ).toEqual({
      T2: 2,
    });
  });
});
