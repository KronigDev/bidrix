import { describe, expect, test } from 'vitest';
import { HANDLERS } from '../src/handlers/index.ts';
import {
  apply,
  eventsFor,
  notesEditable,
  playerViewOf,
  projectHost,
  projectHostState,
  projectPlayer,
  projectPlayersFor,
  projectPublic,
  TRANSITIONS,
  type DomainEvent,
  type GameState,
} from '../src/index.ts';
import {
  as,
  BUNDESLAENDER,
  FARBEN,
  host,
  lobby,
  run,
  soloProving,
  step,
  sys,
  T0,
  teamsProving,
  toBidding,
  TOP5_LAENDER,
} from './helpers.ts';

/** Offener Versuch eines Spielers der Beweisseite. */
const submit = (s: GameState, playerId: string, text: string): GameState =>
  step(s, { type: 'proof.submit', text }, as(playerId));

const lastAttemptId = (s: GameState): string => {
  const id = s.round?.proving?.attempts.at(-1)?.id;
  if (id === undefined) throw new Error('no attempt');
  return id;
};

const judge = (s: GameState, verdict: 'correct' | 'wrong' | 'duplicate', answerId?: string): GameState =>
  step(s, {
    type: 'proof.judge',
    attemptId: lastAttemptId(s),
    verdict,
    ...(answerId === undefined ? {} : { answerId }),
  });

const intro = (over = {}) =>
  run(lobby(['A', 'B', 'C'], over), { type: 'game.start' }, { type: 'round.intro' });

describe('public projection', () => {
  test('every command in the transition table has a handler', () => {
    expect(Object.keys(TRANSITIONS).filter((k) => !(k in HANDLERS))).toEqual([]);
  });

  test('no question is visible before the intro; the host sees the catalog', () => {
    const s = step(lobby(), { type: 'game.start' });
    expect(s.phase).toBe('round_prep');
    expect(projectPublic(s).question).toBeNull();
    expect(projectPublic(s).slots).toBeNull();
    expect(projectHost(s).questions).toHaveLength(3);
  });

  test('from the intro the question and its answer count are public, the answers are not', () => {
    const v = projectPublic(intro());
    expect(v.question).toEqual({
      prompt: BUNDESLAENDER.prompt,
      category: 'Deutschland',
      description: null,
      hints: ['Drei davon sind Stadtstaaten.'],
      source: null,
      asOf: null,
      ordered: false,
      answerCount: 16,
      mediaRef: null,
    });
    expect(v.slots).toHaveLength(16);
    expect(v.slots?.every((x) => x.revealed === null)).toBe(true);
    expect(v.revealed).toEqual([]);
    expect(v.roundNumber).toBe(1);
    expect(v.totalRounds).toBe(3);
    expect(v.tiebreak).toBe(false);
  });

  test('without showAnswerCount there are no slots and no count', () => {
    const v = projectPublic(intro({ showAnswerCount: false }));
    expect(v.question?.answerCount).toBeNull();
    expect(v.slots).toBeNull();
  });

  test('config exposes only the public settings', () => {
    expect(Object.keys(projectPublic(lobby()).config).sort()).toEqual(
      [
        'bidIncrement',
        'bidSeconds',
        'listMode',
        'maxStrikes',
        'minBid',
        'proofSeconds',
        'rounds',
        'showAnswerCount',
        'teamMode',
        'teamSelection',
        'thinkingSeconds',
      ].sort(),
    );
    // Spieler sehen, ob sie ihr Team selbst wählen dürfen.
    expect(projectPublic(lobby()).config.teamSelection).toBe('players');
  });

  test('players and sides have exactly the public fields', () => {
    const s = step(toBidding(['A', 'B', 'C'], {}), { type: 'bid.place', amount: 3 }, as('A'));
    const v = projectPublic(s);
    expect(v.players).toEqual([
      { id: 'A', name: 'Spieler A', avatarSeed: 'A', sideId: 'T1', ready: false, hostManaged: false },
      { id: 'B', name: 'Spieler B', avatarSeed: 'B', sideId: 'T2', ready: false, hostManaged: false },
      { id: 'C', name: 'Spieler C', avatarSeed: 'C', sideId: 'T1', ready: false, hostManaged: false },
    ]);
    expect(v.sides).toEqual([
      {
        id: 'T1',
        name: 'Team Rot',
        color: 'coral',
        score: 0,
        memberIds: ['A', 'C'],
        thinkingDone: false,
        passed: false,
        isTurn: false,
        isBidder: true,
      },
      {
        id: 'T2',
        name: 'Team Blau',
        color: 'azure',
        score: 0,
        memberIds: ['B'],
        thinkingDone: false,
        passed: false,
        isTurn: true,
        isBidder: false,
      },
    ]);
  });

  test('thinkingDone comes from the side flag', () => {
    const s = step(run(intro(), { type: 'thinking.start' }), { type: 'thinking.done', done: true }, as('C'));
    expect(projectPublic(s).sides.map((x) => [x.id, x.thinkingDone])).toEqual([
      ['T1', true],
      ['T2', false],
    ]);
  });

  test('bidding block: next legal bid, effective maximum and public history', () => {
    let s = toBidding(['A', 'B', 'C'], { minBid: 2, bidIncrement: 2 });
    expect(projectPublic(s).bidding).toEqual({
      turnSideId: 'T1',
      highBid: null,
      highSideId: null,
      maxBid: 16,
      minNextBid: 2,
      history: [],
    });
    s = step(s, { type: 'bid.place', amount: 3 }, as('A'));
    const b = projectPublic(s).bidding;
    expect(b).toMatchObject({ turnSideId: 'T2', highBid: 3, highSideId: 'T1', minNextBid: 5 });
    expect(b?.history).toEqual([{ sideId: 'T1', amount: 3, source: 'player', playerId: 'A', at: T0 }]);
    s = step(s, { type: 'bid.pass' }, as('B'));
    expect(projectPublic(s).sides.find((x) => x.id === 'T2')?.passed).toBe(true);
    expect(projectPublic(toBidding(['A', 'B'], { maxBid: 'unlimited' })).bidding?.maxBid).toBe(1000);
  });

  test('a hidden answer count also hides the answer-count bid limit', () => {
    const hidden = toBidding(['A', 'B', 'C'], { showAnswerCount: false });
    expect(projectPublic(hidden).bidding?.maxBid).toBeNull();
    expect(projectPlayer(hidden, 'A').me).toMatchObject({ canBid: true, minBid: 1, maxBid: null });
    // Die Regie sieht die Fragen samt Lösungen und damit die Obergrenze.
    expect(projectHost(hidden).questions[0]?.answers).toHaveLength(16);
    const unlimited = toBidding(['A', 'B'], { showAnswerCount: false, maxBid: 'unlimited' });
    expect(projectPublic(unlimited).bidding?.maxBid).toBe(1000);
  });

  test('proving block shows progress and strikes; pending attempts are not public', () => {
    let s = teamsProving(4);
    s = submit(s, 'A', 'Bayern');
    const v = projectPublic(s);
    expect(v.proving).toEqual({
      sideId: 'T1',
      target: 4,
      correct: 0,
      strikes: 0,
      maxStrikes: 3,
      remaining: 4,
      lastVerdict: null,
    });
    expect(JSON.stringify(v)).not.toContain('Bayern');
    expect('pendingProofsBySide' in v).toBe(false);
  });

  test('correct verdicts show the revealed answer; wrong texts follow showWrongAnswersPublicly', () => {
    let s = judge(submit(teamsProving(4), 'A', 'Freistaat Bayern'), 'correct', 'by');
    let v = projectPublic(s);
    expect(v.proving).toMatchObject({ correct: 1, remaining: 3 });
    expect(v.proving?.lastVerdict).toEqual({ verdict: 'correct', text: null, answerText: 'Bayern' });
    expect(v.revealed).toEqual([{ answerId: 'by', text: 'Bayern', bySideId: 'T1' }]);
    expect(v.slots?.[0]?.revealed).toEqual({ answerId: 'by', text: 'Bayern', bySideId: 'T1' });
    expect(JSON.stringify(v)).not.toContain('Freistaat');

    s = judge(submit(s, 'C', 'Mallorca'), 'wrong');
    v = projectPublic(s);
    expect(v.proving).toMatchObject({ strikes: 1 });
    expect(v.proving?.lastVerdict).toEqual({ verdict: 'wrong', text: 'Mallorca', answerText: null });

    s = judge(submit(s, 'C', 'Bayern'), 'duplicate', 'by');
    expect(projectPublic(s).proving?.lastVerdict).toEqual({
      verdict: 'duplicate',
      text: 'Bayern',
      answerText: 'Bayern',
    });

    const hidden = judge(
      submit(teamsProving(4, { showWrongAnswersPublicly: false }), 'A', 'Mallorca'),
      'wrong',
    );
    expect(projectPublic(hidden).proving?.lastVerdict).toEqual({
      verdict: 'wrong',
      text: null,
      answerText: null,
    });
    expect(JSON.stringify(projectPublic(hidden))).not.toContain('Mallorca');
  });

  test('lastVerdict follows the order of judgement, not of submission', () => {
    let s = submit(submit(teamsProving(4), 'A', 'Mallorca'), 'C', 'Hessen');
    const [first, second] = s.round?.proving?.attempts ?? [];
    s = step(s, { type: 'proof.judge', attemptId: second?.id ?? '', verdict: 'correct', answerId: 'he' });
    s = step(s, { type: 'proof.judge', attemptId: first?.id ?? '', verdict: 'wrong' });
    expect(projectPublic(s).proving?.lastVerdict).toEqual({
      verdict: 'wrong',
      text: 'Mallorca',
      answerText: null,
    });
    expect(s.round?.proving?.lastJudgedAttemptId).toBe(first?.id);
  });

  test('ordered questions place reveals at their rank', () => {
    const s = judge(submit(teamsProving(2, {}, [TOP5_LAENDER, FARBEN]), 'A', 'China'), 'correct', 'r4');
    const v = projectPublic(s);
    expect(v.slots?.[3]).toMatchObject({ index: 3, rank: 4, revealed: { text: 'China' } });
    expect(v.slots?.[0]).toMatchObject({ rank: 1, revealed: null });
  });

  test('outcome and timer are exposed as they are; unlimited thinking time is timer null', () => {
    const unlimited = run(intro({ thinkingSeconds: null }), { type: 'thinking.start' });
    expect(projectPublic(unlimited).timer).toBeNull();
    const timed = run(intro(), { type: 'thinking.start' });
    expect(projectPublic(timed).timer).toEqual(timed.timer);
    const failed = step(teamsProving(4), { type: 'proof.end', result: 'failure' });
    expect(projectPublic(failed).outcome).toEqual(failed.round?.outcome);
  });

  test('after finished there is no question in public, but results', () => {
    const s = step(judge(submit(teamsProving(4), 'A', 'Bayern'), 'correct', 'by'), { type: 'game.end' });
    expect(s.phase).toBe('finished');
    const v = projectPublic(s);
    expect(v.question).toBeNull();
    expect(v.slots).toBeNull();
    expect(v.revealed).toEqual([]);
    expect(v.results?.rows).toHaveLength(2);
    expect(JSON.stringify(v)).not.toContain('Bayern');
    expect(projectPublic(step(lobby(), { type: 'game.abort' })).question).toBeNull();
  });

  test('results only in standings and finished', () => {
    expect(projectPublic(teamsProving(4)).results).toBeNull();
    const s = run(teamsProving(4), { type: 'proof.end', result: 'success' }, { type: 'standings.show' });
    expect(projectPublic(s).results?.winners).toEqual(['T1']);
  });
});

describe('players projection', () => {
  test('pending proofs of the proving side reach only that side, without match info', () => {
    const s = submit(submit(teamsProving(4), 'A', 'Bayren'), 'C', 'NRW');
    const pub = projectPublic(s);
    const own = projectPlayersFor(pub, s, 'T1');
    const other = projectPlayersFor(pub, s, 'T2');
    const ids = s.round?.proving?.attempts.map((a) => a.id) ?? [];
    expect(own.pendingProofsBySide).toEqual({
      T1: [
        { id: ids[0], text: 'Bayren', playerId: 'A' },
        { id: ids[1], text: 'NRW', playerId: 'C' },
      ],
    });
    expect(other.pendingProofsBySide).toEqual({});
    expect(projectPlayersFor(pub, s, null).pendingProofsBySide).toEqual({});
    for (const v of [pub, own, other]) expect(JSON.stringify(v)).not.toContain('"match"');
    expect(JSON.stringify(other)).not.toContain('NRW');
    // Gewertete Versuche sind nicht mehr offen.
    const judged = judge(s, 'correct', 'nw');
    expect(projectPlayersFor(projectPublic(judged), judged, 'T1').pendingProofsBySide.T1).toHaveLength(1);
  });

  test('host-recorded pending attempts are shown to the proving side with playerId null', () => {
    const s = step(teamsProving(4), { type: 'proof.record', text: 'Hessen' });
    const v = projectPlayersFor(projectPublic(s), s, 'T1');
    expect(v.pendingProofsBySide.T1).toEqual([{ id: lastAttemptId(s), text: 'Hessen', playerId: null }]);
  });

  test('pending proofs are dropped once the proof ended', () => {
    const s = step(submit(teamsProving(4), 'A', 'Bayren'), { type: 'proof.end', result: 'failure' });
    expect(projectPlayersFor(projectPublic(s), s, 'T1').pendingProofsBySide).toEqual({});
  });

  test('playerViewOf never shows pending proofs of another side', () => {
    const s = submit(teamsProving(4), 'A', 'Bayren');
    const shared = projectPlayersFor(projectPublic(s), s, 'T1');
    expect(playerViewOf(shared, 'C').pendingProofsBySide.T1).toHaveLength(1);
    expect(playerViewOf(shared, 'B').pendingProofsBySide).toEqual({});
  });

  test('canBid/canPass only for the side at turn; no pass before the opening bid', () => {
    let s = toBidding(['A', 'B', 'C'], {});
    expect(projectPlayer(s, 'A').me).toEqual({
      playerId: 'A',
      sideId: 'T1',
      canBid: true,
      canPass: false,
      canSubmitProof: false,
      minBid: 1,
      maxBid: 16,
      notesEditable: { private: false, team: false },
    });
    expect(projectPlayer(s, 'C').me.canBid).toBe(true);
    expect(projectPlayer(s, 'B').me).toMatchObject({ canBid: false, canPass: false });
    s = step(s, { type: 'bid.place', amount: 5 }, as('C'));
    expect(projectPlayer(s, 'B').me).toMatchObject({ canBid: true, canPass: true, minBid: 6, maxBid: 16 });
    expect(projectPlayer(s, 'A').me).toMatchObject({ canBid: false, canPass: false });
    const paused = step(s, { type: 'game.pause' });
    expect(projectPlayer(paused, 'B').me).toMatchObject({ canBid: false, canPass: false });
  });

  test('canSubmitProof only for the proving side while proving', () => {
    const s = teamsProving(4);
    expect(projectPlayer(s, 'A').me).toMatchObject({ canSubmitProof: true, canBid: false });
    expect(projectPlayer(s, 'C').me.canSubmitProof).toBe(true);
    expect(projectPlayer(s, 'B').me.canSubmitProof).toBe(false);
    expect(projectPlayer(step(s, { type: 'game.pause' }), 'A').me.canSubmitProof).toBe(false);
    expect(projectPlayer(soloProving(5), 'A').me.canSubmitProof).toBe(true);
    expect(projectPlayer(soloProving(5), 'B').me.canSubmitProof).toBe(false);
  });

  test('outside bidding there are no bid bounds; unknown players get nothing', () => {
    expect(projectPlayer(intro(), 'A').me).toMatchObject({ canBid: false, minBid: null, maxBid: null });
    expect(projectPlayer(intro(), 'nobody').me).toMatchObject({ sideId: null, canBid: false });
  });

  test('notesEditable: team notes need a team and are unavailable in solo mode', () => {
    const thinking = run(intro(), { type: 'thinking.start' });
    expect(projectPlayer(thinking, 'A').me.notesEditable).toEqual({ private: true, team: true });
    const solo = run(
      lobby(['A', 'B'], { teamMode: 'solo' }),
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
    );
    expect(notesEditable(solo, 'team')).toBe(false);
    expect(notesEditable(solo, 'private')).toBe(true);
    expect(projectPlayer(solo, 'A').me.notesEditable).toEqual({ private: true, team: false });
    const unassigned = run(
      lobby(['A', 'B', 'C']),
      { type: 'team.assign', playerId: 'C', teamId: null },
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
    );
    expect(projectPlayer(unassigned, 'C').me.notesEditable).toEqual({ private: true, team: false });
  });

  test('projectPlayer equals the shared view mapped for that player', () => {
    const states = [lobby(), intro(), toBidding(['A', 'B', 'C'], {}), submit(teamsProving(4), 'A', 'x')];
    for (const s of states) {
      const pub = projectPublic(s);
      for (const id of ['A', 'B', 'C']) {
        const sideId = s.players.find((p) => p.id === id)?.sideId ?? null;
        expect(projectPlayer(s, id)).toEqual(playerViewOf(projectPlayersFor(pub, s, sideId), id));
      }
    }
  });
});

describe('host projection', () => {
  test('pending match per open attempt, undo info, never the undo stack', () => {
    const s = submit(submit(teamsProving(4), 'A', 'Bayren'), 'C', 'NRW');
    const [a1, a2] = s.round?.proving?.attempts ?? [];
    const v = projectHost(s);
    expect(Object.keys(v.pendingMatch)).toEqual([a1?.id, a2?.id]);
    expect(v.pendingMatch[a1?.id ?? '']?.suggestions[0]?.answerId).toBe('by');
    expect(v.pendingMatch[a2?.id ?? '']?.exact).toEqual({ answerId: 'nw', revealed: false });
    expect('undoStack' in v).toBe(false);
    expect(v.undoAvailable).toBe(s.undoStack.length);
    expect(v.lastUndoable).toBe(s.undoStack.at(-1)?.command ?? null);
    expect(v.results.rows).toHaveLength(2);
    const judged = judge(s, 'correct', 'nw');
    expect(Object.keys(projectHost(judged).pendingMatch)).toEqual([a1?.id]);
    expect(projectHost(lobby()).pendingMatch).toEqual({});
  });

  test('host state view is the host view without the static question catalog', () => {
    const s = submit(teamsProving(4), 'A', 'Bayren');
    const full = projectHost(s);
    const lean = projectHostState(s, 'k1');
    expect('questions' in lean).toBe(false);
    expect('undoStack' in lean).toBe(false);
    expect(lean.catalogKey).toBe('k1');
    const { questions, ...rest } = full;
    expect(questions).toHaveLength(s.questions.length);
    expect(JSON.parse(JSON.stringify(lean))).toEqual(
      JSON.parse(JSON.stringify({ ...rest, catalogKey: 'k1' })),
    );
  });
});

describe('eventsFor', () => {
  const ev = (type: string, audience: 'host' | 'public', data = {}): DomainEvent => ({
    type,
    audience,
    at: T0,
    data,
  });

  test('host gets the host variant only; players and public get public events', () => {
    const r = apply(
      teamsProving(4),
      { type: 'score.adjust', sideId: 'T2', delta: 2, reason: 'Schiri' },
      host(),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.events.filter((e) => e.type === 'score.adjusted')).toHaveLength(2);
    const forHost = eventsFor(r.events, 'host');
    expect(forHost).toHaveLength(1);
    expect(forHost[0]).toMatchObject({ audience: 'host', data: { reason: 'Schiri' } });
    for (const role of ['player', 'public'] as const) {
      const evs = eventsFor(r.events, role);
      expect(evs).toHaveLength(1);
      expect(evs[0]?.data).not.toHaveProperty('reason');
    }
  });

  test('host-only events never reach players; unrelated public events reach everyone in order', () => {
    const events = [
      ev('bid.placed', 'public'),
      ev('proof.submitted', 'host'),
      ev('score.adjusted', 'host', { reason: 'x' }),
      ev('score.adjusted', 'public'),
      ev('round.outcome', 'public'),
    ];
    expect(eventsFor(events, 'host').map((e) => `${e.type}:${e.audience}`)).toEqual([
      'bid.placed:public',
      'proof.submitted:host',
      'score.adjusted:host',
      'round.outcome:public',
    ]);
    expect(eventsFor(events, 'player').map((e) => e.type)).toEqual([
      'bid.placed',
      'score.adjusted',
      'round.outcome',
    ]);
    expect(eventsFor(events, 'public')).toEqual(eventsFor(events, 'player'));
  });

  test('a timeout pass is visible to everyone as an event', () => {
    const s = step(toBidding(['A', 'B'], { bidSeconds: 10 }), { type: 'bid.place', amount: 2 }, as('A'));
    const r = apply(s, { type: 'timer.expire', expectedVersion: s.version }, sys(T0 + 10_000));
    if (!r.ok) throw new Error(r.error);
    expect(eventsFor(r.events, 'public')).toContainEqual(
      expect.objectContaining({ type: 'bid.passed', data: { sideId: 'T2', amount: null, timeout: true } }),
    );
  });
});
