import { describe, expect, test } from 'vitest';
import type { Question } from '@bidrix/shared';
import { apply, type Command, type GameState, type ProvingState } from '../src/index.ts';
import {
  as,
  BUNDESLAENDER,
  expectError,
  FARBEN,
  host,
  lobby,
  run,
  step,
  sys,
  T0,
  teamsProving,
  toBidding,
  type Step,
} from './helpers.ts';

const QS: Question[] = [BUNDESLAENDER, FARBEN];

function proving(s: GameState): ProvingState {
  const p = s.round?.proving;
  if (!p) throw new Error('proving expected');
  return p;
}

const submit = (text: string, playerId = 'A'): Step => [{ type: 'proof.submit', text }, as(playerId)];
const record = (text: string, answerId?: string): Command =>
  answerId === undefined ? { type: 'proof.record', text } : { type: 'proof.record', text, answerId };
const judge = (attemptId: string, verdict: 'correct' | 'wrong' | 'duplicate', answerId?: string): Command =>
  answerId === undefined
    ? { type: 'proof.judge', attemptId, verdict }
    : { type: 'proof.judge', attemptId, verdict, answerId };

const lastAttempt = (s: GameState) => {
  const a = proving(s).attempts.at(-1);
  if (!a) throw new Error('attempt expected');
  return a;
};

/** Spieler reicht ein, Regie wertet den Versuch. */
function submitAndJudge(
  s: GameState,
  text: string,
  verdict: 'correct' | 'wrong' | 'duplicate',
  answerId?: string,
): GameState {
  const t = run(s, submit(text));
  return step(t, judge(lastAttempt(t).id, verdict, answerId));
}

describe('proof.submit', () => {
  test('a player of the bidding side submits an attempt with a host-only match', () => {
    const s = teamsProving();
    const r = apply(s, { type: 'proof.submit', text: '  Bayern ', noteItemId: 'n1' }, as('C', T0 + 10));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a = lastAttempt(r.state);
    expect(a).toMatchObject({
      sideId: 'T1',
      playerId: 'C',
      text: 'Bayern',
      source: 'player',
      noteItemId: 'n1',
      verdict: 'pending',
      answerId: null,
      at: T0 + 10,
    });
    expect(a.match?.exact).toEqual({ answerId: 'by', revealed: false });
    const ev = r.events.find((e) => e.type === 'proof.submitted');
    expect(ev?.audience).toBe('host');
    expect(r.events.filter((e) => e.audience === 'public')).toEqual([]);
    // Spielereinreichungen sind nicht rückgängig zu machen.
    expect(r.state.undoStack).toEqual(s.undoStack);
  });

  test('a player of the opposing side → NOT_ON_SIDE', () => {
    expectError(apply(teamsProving(), { type: 'proof.submit', text: 'Bayern' }, as('B')), 'NOT_ON_SIDE');
  });

  test('text must be 1–200 characters after trimming; players never send a side', () => {
    const s = teamsProving();
    expectError(apply(s, { type: 'proof.submit', text: '   ' }, as('A')), 'INVALID_PAYLOAD');
    expectError(apply(s, { type: 'proof.submit', text: 'x'.repeat(201) }, as('A')), 'INVALID_PAYLOAD');
    expect(
      step(s, { type: 'proof.submit', text: 'x'.repeat(200) }, as('A')).round?.proving?.attempts,
    ).toHaveLength(1);
    expectError(
      apply(s, { type: 'proof.submit', text: 'Bayern', sideId: 'T1' } as unknown as Command, as('A')),
      'INVALID_PAYLOAD',
    );
    expectError(apply(s, { type: 'proof.submit', text: 'Bayern' }, host()), 'FORBIDDEN');
  });

  test('a resent submission (same text, still pending) never creates a second attempt', () => {
    let s = run(teamsProving(), submit('Bayern'));
    // Zweiter Tipp nach freigegebener Sperre (neue actionId) – auch vom Teamkollegen, auch anders geschrieben.
    expectError(apply(s, { type: 'proof.submit', text: 'Bayern' }, as('A')), 'ALREADY_PENDING');
    expectError(apply(s, { type: 'proof.submit', text: '  BAYERN!' }, as('C')), 'ALREADY_PENDING');
    expect(proving(s).attempts).toHaveLength(1);
    // Nach der Wertung ist derselbe Begriff wieder einreichbar (die Regie wertet ihn dann als doppelt).
    s = step(s, judge(lastAttempt(s).id, 'correct', 'by'));
    expect(step(s, { type: 'proof.submit', text: 'Bayern' }, as('A')).round?.proving?.attempts).toHaveLength(
      2,
    );
  });

  test('at most 20 pending attempts', () => {
    let s = teamsProving();
    for (let i = 0; i < 20; i++) s = run(s, submit(`Versuch ${String(i)}`));
    expectError(apply(s, { type: 'proof.submit', text: 'zu viel' }, as('A')), 'INVALID_TRANSITION');
    s = step(s, judge(proving(s).attempts[0]?.id ?? '', 'correct', 'bw'));
    expect(
      step(s, { type: 'proof.submit', text: 'jetzt wieder' }, as('A')).round?.proving?.attempts,
    ).toHaveLength(21);
  });
});

describe('proof.record', () => {
  test('host records a pending attempt for the bidding side', () => {
    const s = step(teamsProving(), record('Hessen'));
    expect(lastAttempt(s)).toMatchObject({
      sideId: 'T1',
      playerId: null,
      source: 'host',
      noteItemId: null,
      verdict: 'pending',
      text: 'Hessen',
    });
    expect(s.undoStack.at(-1)?.command).toBe('proof.record');
  });

  test('with answerId the attempt is judged correct immediately', () => {
    const r = apply(teamsProving(), record('Hessen', 'he'), host(T0 + 5));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(lastAttempt(r.state)).toMatchObject({ verdict: 'correct', answerId: 'he' });
    expect(proving(r.state).correct).toBe(1);
    expect(r.state.round?.reveals).toEqual([{ answerId: 'he', bySideId: 'T1', at: T0 + 5 }]);
  });

  test('verdict wrong judges in the same command: one strike, one undo step', () => {
    const s0 = teamsProving();
    const s = step(s0, { type: 'proof.record', text: 'Atlantis', verdict: 'wrong' });
    expect(lastAttempt(s)).toMatchObject({ verdict: 'wrong', answerId: null, source: 'host' });
    expect(proving(s).strikes).toBe(1);
    expect(proving(s).lastJudgedAttemptId).toBe(lastAttempt(s).id);
    expect(s.undoStack.length).toBe(s0.undoStack.length + 1);
    const back = step(s, { type: 'undo' });
    expect(proving(back).attempts).toHaveLength(0);
    expect(proving(back).strikes).toBe(0);
  });

  test('verdict duplicate needs a revealed answer; correct/duplicate without answerId are rejected', () => {
    const s = step(teamsProving(), record('Hessen', 'he'));
    const d = step(s, { type: 'proof.record', text: 'hessen', answerId: 'he', verdict: 'duplicate' });
    expect(lastAttempt(d)).toMatchObject({ verdict: 'duplicate', answerId: 'he' });
    expect(proving(d).correct).toBe(1);
    expectError(
      apply(s, { type: 'proof.record', text: 'x', answerId: 'by', verdict: 'duplicate' }, host()),
      'NOT_REVEALED',
    );
    expectError(
      apply(s, { type: 'proof.record', text: 'x', verdict: 'duplicate' }, host()),
      'INVALID_PAYLOAD',
    );
    expectError(apply(s, { type: 'proof.record', text: 'x', verdict: 'correct' }, host()), 'INVALID_PAYLOAD');
    expectError(
      apply(s, { type: 'proof.record', text: 'x', answerId: 'by', verdict: 'wrong' }, host()),
      'INVALID_PAYLOAD',
    );
    // Abgelehnt heißt: kein Versuch bleibt zurück.
    const r = apply(s, { type: 'proof.record', text: 'x', verdict: 'correct' }, host());
    expect(r.ok).toBe(false);
    expect(proving(s).attempts).toHaveLength(1);
  });

  test('explicit verdict correct equals the answerId default', () => {
    const s = step(teamsProving(), {
      type: 'proof.record',
      text: 'Hessen',
      answerId: 'he',
      verdict: 'correct',
    });
    expect(lastAttempt(s)).toMatchObject({ verdict: 'correct', answerId: 'he' });
  });

  test('with answerId: unknown → NOT_FOUND, revealed → ALREADY_REVEALED', () => {
    const s = step(teamsProving(), record('Hessen', 'he'));
    expectError(apply(s, record('Hessen', 'he'), host()), 'ALREADY_REVEALED');
    expectError(apply(s, record('Atlantis', 'xx'), host()), 'NOT_FOUND');
  });
});

describe('proof.judge', () => {
  test('correct reveals the answer and emits a public event with the answer text', () => {
    const s = run(teamsProving(), submit('bayern'));
    const r = apply(s, judge(lastAttempt(s).id, 'correct', 'by'), host(T0 + 7));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(proving(r.state)).toMatchObject({ correct: 1, strikes: 0 });
    expect(lastAttempt(r.state)).toMatchObject({ verdict: 'correct', answerId: 'by' });
    expect(r.state.round?.reveals).toEqual([{ answerId: 'by', bySideId: 'T1', at: T0 + 7 }]);
    const judged = r.events.filter((e) => e.type === 'proof.judged');
    expect(judged.map((e) => e.audience)).toEqual(['host', 'public']);
    expect(judged[0]?.data).toMatchObject({ verdict: 'correct', text: 'bayern', answerText: 'Bayern' });
    // Öffentlich nur die aufgedeckte Lösung, nie der eingereichte Text (könnte ein Alias sein).
    expect(judged[1]?.data).toMatchObject({ verdict: 'correct', answerId: 'by', answerText: 'Bayern' });
    expect(judged[1]?.data).not.toHaveProperty('text');
  });

  test('correct on an already revealed answer → ALREADY_REVEALED; unknown answer → NOT_FOUND', () => {
    let s = submitAndJudge(teamsProving(), 'Bayern', 'correct', 'by');
    s = run(s, submit('Freistaat Bayern'));
    const id = lastAttempt(s).id;
    expectError(apply(s, judge(id, 'correct', 'by'), host()), 'ALREADY_REVEALED');
    expectError(apply(s, judge(id, 'correct', 'xx'), host()), 'NOT_FOUND');
    expectError(apply(s, judge(id, 'correct'), host()), 'INVALID_PAYLOAD');
  });

  test('wrong adds a strike; the text is public only with showWrongAnswersPublicly', () => {
    const s = run(teamsProving(), submit('Atlantis'));
    const r = apply(s, judge(lastAttempt(s).id, 'wrong'), host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(proving(r.state).strikes).toBe(1);
    expect(r.events.find((e) => e.type === 'proof.judged' && e.audience === 'public')?.data).toMatchObject({
      verdict: 'wrong',
      text: 'Atlantis',
    });
    expect(r.events.find((e) => e.type === 'proof.strike')?.audience).toBe('public');

    const hidden = run(teamsProving(4, { showWrongAnswersPublicly: false }), submit('Atlantis'));
    const h = apply(hidden, judge(lastAttempt(hidden).id, 'wrong'), host());
    expect(
      h.ok && h.events.find((e) => e.type === 'proof.judged' && e.audience === 'public')?.data,
    ).not.toHaveProperty('text');
    expect(
      h.ok && h.events.find((e) => e.type === 'proof.judged' && e.audience === 'host')?.data,
    ).toMatchObject({ text: 'Atlantis' });
  });

  test('duplicate needs a revealed answer → NOT_REVEALED; no strike by default', () => {
    let s = submitAndJudge(teamsProving(), 'Bayern', 'correct', 'by');
    s = run(s, submit('Bayern'));
    const id = lastAttempt(s).id;
    expectError(apply(s, judge(id, 'duplicate', 'he'), host()), 'NOT_REVEALED');
    expectError(apply(s, judge(id, 'duplicate'), host()), 'INVALID_PAYLOAD');
    s = step(s, judge(id, 'duplicate', 'by'));
    expect(lastAttempt(s)).toMatchObject({ verdict: 'duplicate', answerId: 'by' });
    expect(proving(s)).toMatchObject({ correct: 1, strikes: 0 });
  });

  test('duplicateIsStrike → a duplicate adds a strike', () => {
    let s = submitAndJudge(teamsProving(4, { duplicateIsStrike: true }), 'Bayern', 'correct', 'by');
    s = submitAndJudge(s, 'Bayern', 'duplicate', 'by');
    expect(proving(s).strikes).toBe(1);
  });

  test('only pending attempts can be judged; unknown attempt → NOT_FOUND', () => {
    const s = submitAndJudge(teamsProving(), 'Atlantis', 'wrong');
    expectError(apply(s, judge(lastAttempt(s).id, 'correct', 'by'), host()), 'INVALID_TRANSITION');
    expectError(apply(s, judge('nope', 'wrong'), host()), 'NOT_FOUND');
  });
});

describe('proof.strike', () => {
  test('host adds and removes strikes; removing below 0 → INVALID_TRANSITION (no event, no snapshot)', () => {
    let s = step(teamsProving(), { type: 'proof.strike', delta: 1 });
    expect(proving(s).strikes).toBe(1);
    s = step(s, { type: 'proof.strike', delta: -1 });
    expect(proving(s).strikes).toBe(0);
    expectError(apply(s, { type: 'proof.strike', delta: -1 }, host()), 'INVALID_TRANSITION');
    expectError(
      apply(s, { type: 'proof.strike', delta: 2 } as unknown as Command, host()),
      'INVALID_PAYLOAD',
    );
  });

  test('reaching maxStrikes ends the round as failure (reason strikes)', () => {
    const s = run(
      teamsProving(4, { maxStrikes: 2 }),
      { type: 'proof.strike', delta: 1 },
      {
        type: 'proof.strike',
        delta: 1,
      },
    );
    expect(s.phase).toBe('round_resolution');
    expect(s.round?.outcome).toMatchObject({ result: 'failure', reason: 'strikes', strikes: 2 });
  });
});

describe('round end', () => {
  test('target reached with endProofAtTarget → success, outcome, public round.outcome event', () => {
    let s = teamsProving(2, { proofSeconds: 60 });
    s = submitAndJudge(s, 'Bayern', 'correct', 'by');
    s = run(s, submit('Hessen'), submit('Atlantis'));
    const r = apply(s, judge(proving(s).attempts[1]?.id ?? '', 'correct', 'he'), host());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('round_resolution');
    expect(r.state.timer).toBeNull();
    expect(r.timer).toEqual({ kind: 'clear' });
    const outcome = {
      result: 'success',
      sideId: 'T1',
      bid: 2,
      correct: 2,
      strikes: 0,
      reason: 'target',
      awards: { T1: 2 },
    };
    expect(r.state.round?.outcome).toEqual(outcome);
    expect(r.events.find((e) => e.type === 'round.outcome')).toMatchObject({
      audience: 'public',
      data: { outcome },
    });
    // Offene Versuche verfallen nicht, sie bleiben als `pending` im Protokoll.
    expect(lastAttempt(r.state)).toMatchObject({ text: 'Atlantis', verdict: 'pending' });
    expect(r.state.sides.find((x) => x.id === 'T1')?.score).toBe(2);
  });

  test('endProofAtTarget false: the proof continues past the target until proof.end', () => {
    let s = teamsProving(1, { endProofAtTarget: false });
    s = submitAndJudge(s, 'Bayern', 'correct', 'by');
    s = submitAndJudge(s, 'Hessen', 'correct', 'he');
    expect(s.phase).toBe('proving');
    s = step(s, { type: 'proof.end', result: 'success' });
    expect(s.round?.outcome).toMatchObject({ result: 'success', reason: 'host', correct: 2 });
  });

  test('proof.end by host ends with the given result', () => {
    const s = step(teamsProving(), { type: 'proof.end', result: 'failure' });
    expect(s.phase).toBe('round_resolution');
    expect(s.round?.outcome).toMatchObject({ result: 'failure', reason: 'host', sideId: 'T1', bid: 4 });
    expectError(apply(s, { type: 'proof.end', result: 'failure' }, host()), 'INVALID_TRANSITION');
  });

  test('proof timer expiry → failure (timeout) with proofTimeoutBehavior fail', () => {
    const s = teamsProving(4, { proofSeconds: 30 });
    const r = apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 30_000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('round_resolution');
    expect(r.state.round?.outcome).toMatchObject({ result: 'failure', reason: 'timeout' });
    expect(r.state.timer).toBeNull();
  });

  test('proof timer expiry with manual only marks the timer; the host decides', () => {
    const s = teamsProving(4, { proofSeconds: 30, proofTimeoutBehavior: 'manual' });
    const r = apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 30_000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('proving');
    expect(r.state.timer).toMatchObject({ kind: 'proof', expired: true, running: false });
    expect(step(r.state, { type: 'proof.end', result: 'success' }).round?.outcome?.result).toBe('success');
  });
});

describe('undo', () => {
  test('undo after success → proving, compensating undo deltas, answer hidden again', () => {
    let s = teamsProving(1);
    s = run(s, submit('Bayern'));
    const r1 = apply(s, judge(lastAttempt(s).id, 'correct', 'by'), host());
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.phase).toBe('round_resolution');
    expect(r1.scoreDeltas).toEqual([
      { sideId: 'T1', delta: 1, reason: 'bid_success', roundIndex: 0, attemptId: null },
    ]);
    const r = apply(r1.state, { type: 'undo' }, host(T0 + 1000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.phase).toBe('proving');
    expect(r.state.round?.outcome).toBeNull();
    expect(r.state.round?.reveals).toEqual([]);
    expect(lastAttempt(r.state).verdict).toBe('pending');
    expect(r.state.sides.find((x) => x.id === 'T1')?.score).toBe(0);
    expect(r.scoreDeltas).toEqual([
      { sideId: 'T1', delta: -1, reason: 'undo', roundIndex: 0, attemptId: null },
    ]);
    expect(r.events.find((e) => e.type === 'action.undone')?.data).toEqual({ command: 'proof.judge' });
    expect(r.state.undoStack).toHaveLength(r1.state.undoStack.length - 1);
  });

  test('undo keeps player submissions made after the snapshot (pending, order preserved)', () => {
    let s = run(teamsProving(), submit('Bayern'));
    const x = lastAttempt(s).id;
    s = step(s, judge(x, 'correct', 'by'));
    s = run(s, submit('Freistaat Bayern', 'C'), submit('Hessen'));
    s = step(s, { type: 'undo' });
    expect(proving(s).attempts.map((a) => [a.text, a.verdict])).toEqual([
      ['Bayern', 'pending'],
      ['Freistaat Bayern', 'pending'],
      ['Hessen', 'pending'],
    ]);
    expect(proving(s).attempts[0]?.id).toBe(x);
    expect(s.round?.reveals).toEqual([]);
    // Host-Hinweis wird gegen die wiederhergestellten Aufdeckungen neu berechnet.
    expect(proving(s).attempts[1]?.match?.exact).toEqual({ answerId: 'by', revealed: false });
  });

  test('undo of proof.record removes the host entry instead of keeping it as a judged attempt', () => {
    let s = run(teamsProving(), submit('Bayern'));
    const x = lastAttempt(s).id;
    s = step(s, record('Hessen', 'he'));
    expect(proving(s).attempts.map((a) => a.verdict)).toEqual(['pending', 'correct']);
    s = step(s, { type: 'undo' });
    expect(proving(s).attempts.map((a) => a.id)).toEqual([x]);
    expect(proving(s).correct).toBe(0);
    expect(s.round?.reveals).toEqual([]);
  });

  test('undo keeps current player assignments, removals and names', () => {
    let s = run(teamsProving(), { type: 'proof.strike', delta: 1 });
    s = run(
      s,
      { type: 'player.remove', playerId: 'C' },
      { type: 'player.rename', playerId: 'A', name: 'Anna' },
      { type: 'team.assign', playerId: 'B', teamId: 'T1' },
    );
    s = step(s, { type: 'undo' });
    expect(proving(s).strikes).toBe(0);
    expect(s.players.find((p) => p.id === 'C')?.removed).toBe(true);
    expect(s.players.find((p) => p.id === 'A')?.name).toBe('Anna');
    expect(s.players.find((p) => p.id === 'B')?.sideId).toBe('T1');
  });

  test('undo restores a running proof timer relative to now; nothing to undo → NOTHING_TO_UNDO', () => {
    let s = teamsProving(4, { proofSeconds: 60 });
    s = step(s, { type: 'proof.strike', delta: 1 }, host(T0 + 10_000));
    const r = apply(s, { type: 'undo' }, host(T0 + 40_000));
    expect(r.ok && r.state.timer).toMatchObject({ kind: 'proof', running: true, deadlineAt: T0 + 90_000 });
    expect(r.ok && r.timer).toMatchObject({ kind: 'set', deadlineAt: T0 + 90_000 });
    const empty = { ...teamsProving(), undoStack: [] };
    expectError(apply(empty, { type: 'undo' }, host()), 'NOTHING_TO_UNDO');
    expectError(apply(s, { type: 'undo' }, as('A')), 'FORBIDDEN');
  });
});

describe('carry-overs from bidding', () => {
  test('maxBid unlimited: a bid of 1000 ends bidding immediately', () => {
    const s = step(
      toBidding(['A', 'B'], { maxBid: 'unlimited' }),
      { type: 'bid.place', amount: 1000 },
      as('A'),
    );
    expect(s.phase).toBe('proving');
    expect(proving(s)).toMatchObject({ sideId: 'T1', target: 1000 });
  });

  test('bid.award ignores minBid and bidIncrement (host override)', () => {
    let s = toBidding(['A', 'B'], { minBid: 5, bidIncrement: 3 });
    s = step(s, { type: 'bid.award', sideId: 'T2', amount: 1 });
    expect(proving(s)).toMatchObject({ sideId: 'T2', target: 1 });
  });

  test('autoEndThinking skips sides whose members are all host-managed', () => {
    let s = lobby(['A'], { autoEndThinking: true }, QS);
    s = run(
      s,
      { type: 'player.add', player: { id: 'G', name: 'Gast', avatarSeed: 'g', hostManaged: true } },
      { type: 'team.assign', playerId: 'G', teamId: 'T2' },
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
    );
    expect(s.round?.sideIds).toEqual(['T1', 'T2']);
    s = step(s, { type: 'thinking.done', done: true }, as('A'));
    expect(s.phase).toBe('bidding');
  });
});
