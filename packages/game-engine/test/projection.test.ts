import { describe, expect, test } from 'vitest';
import { HANDLERS } from '../src/handlers/index.ts';
import {
  projectHost,
  playerViewOf,
  projectHostState,
  projectPlayer,
  projectPlayersFrom,
  projectPublic,
  TRANSITIONS,
} from '../src/index.ts';
import { answering, judge, lobby, ok, step, submit, TOP5_LAENDER } from './helpers.ts';

describe('projections', () => {
  test('every command in the transition table has a handler', () => {
    expect(Object.keys(TRANSITIONS).filter((k) => !(k in HANDLERS))).toEqual([]);
  });

  test('no question is visible before the intro', () => {
    const s = step(lobby(), { type: 'game.start' });
    expect(projectPublic(s).question).toBeNull();
    expect(projectHost(s).questions).toHaveLength(3);
  });

  test('public view shows slots and only revealed answers', () => {
    const s = ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by'));
    const v = projectPublic(s);
    expect(v.question?.answerCount).toBe(16);
    expect(v.slots).toHaveLength(16);
    expect(v.slots?.[0]).toEqual({
      index: 0,
      rank: null,
      revealed: { answerId: 'by', text: 'Bayern', byPlayerId: 'A', points: 1 },
    });
    expect(v.slots?.[1]?.revealed).toBeNull();
    expect(v.revealed).toHaveLength(1);
    expect(v.roundNumber).toBe(1);
    expect(v.activePlayerId).toBe('A');
  });

  test('without showAnswerCount there are no slots or count', () => {
    const v = projectPublic(answering({ showAnswerCount: false }));
    expect(v.slots).toBeNull();
    expect(v.question?.answerCount).toBeNull();
  });

  test('ordered questions place reveals at their rank', () => {
    const s = ok(
      judge(submit(answering({ mode: 'ranking' }, [TOP5_LAENDER]), 'A', 'China'), 'correct', 'r4'),
    );
    const v = projectPublic(s);
    expect(v.slots?.[3]).toMatchObject({ index: 3, rank: 4, revealed: { text: 'China' } });
    expect(v.slots?.[0]).toMatchObject({ rank: 1, revealed: null });
  });

  test('pending attempt text is not public; wrong text follows the setting', () => {
    const pending = submit(answering(), 'A', 'Mallorca');
    expect(projectPublic(pending).lastAttempt).toEqual({
      playerId: 'A',
      verdict: 'pending',
      text: null,
      answerText: null,
    });
    const wrong = ok(judge(pending, 'wrong'));
    expect(projectPublic(wrong).lastAttempt?.text).toBe('Mallorca');
    const hidden = ok(
      judge(submit(answering({ showWrongAnswersPublicly: false }), 'A', 'Mallorca'), 'wrong'),
    );
    expect(projectPublic(hidden).lastAttempt?.text).toBeNull();
  });

  test('player view says whether the player may answer', () => {
    const s = answering();
    expect(projectPlayer(s, 'A').me).toEqual({ playerId: 'A', canAnswer: true, notesEditable: false });
    expect(projectPlayer(s, 'B').me.canAnswer).toBe(false);
  });

  test('host view adds match suggestions for the pending attempt', () => {
    const v = projectHost(submit(answering(), 'A', 'Bayren'));
    expect(v.pendingMatch?.exact).toBeNull();
    expect(v.pendingMatch?.suggestions[0]?.answerId).toBe('by');
    expect(v.undoAvailable).toBe(3);
    expect(v.lastUndoable).toBe('turn.start');
    expect('undoStack' in v).toBe(false);
  });

  test('match suggestions are computed once per attempt and reused by every host projection', () => {
    const s = submit(answering(), 'A', 'Bayren');
    const attempt = s.round?.attempts.at(-1);
    expect(attempt?.match?.suggestions[0]?.answerId).toBe('by');
    expect(projectHost(s).pendingMatch).toEqual(attempt?.match);
    expect(projectHost(s).pendingMatch).toEqual(projectHost(s).pendingMatch);
    // Die Projektion liest den gespeicherten Abgleich, statt neu zu rechnen: ein nachträglich
    // veränderter Text ändert die Vorschläge nicht.
    const tampered = structuredClone(s);
    const last = tampered.round?.attempts.at(-1);
    if (last) last.text = 'Berlin';
    expect(projectHost(tampered).pendingMatch).toEqual(attempt?.match);
  });

  test('host-recorded attempts cache their match too; judged attempts drop it', () => {
    const recorded = step(answering(), { type: 'answer.record', text: 'NRW' });
    expect(recorded.round?.attempts.at(-1)?.match?.exact).toEqual({ answerId: 'nw', revealed: false });
    const judged = ok(judge(recorded, 'correct', 'nw'));
    expect(judged.round?.attempts.at(-1)).not.toHaveProperty('match');
    expect(projectHost(judged).pendingMatch).toBeNull();
  });

  test('attempts stored before the cache existed are still matched', () => {
    const s = submit(answering(), 'A', 'Bayren');
    const legacy = structuredClone(s);
    const last = legacy.round?.attempts.at(-1);
    if (last) delete last.match;
    expect(projectHost(legacy).pendingMatch).toEqual(projectHost(s).pendingMatch);
  });

  test('standings and finished views include results', () => {
    const s = step(step(answering(), { type: 'round.end' }), { type: 'standings.show' });
    expect(projectPublic(s).results?.ranking).toHaveLength(3);
    expect(projectPublic(answering()).results).toBeNull();
  });

  test('host state view is the host view without the static question catalog', () => {
    const s = submit(answering(), 'A', 'Bayren');
    const full = projectHost(s);
    const lean = projectHostState(s, 'k1');
    expect('questions' in lean).toBe(false);
    expect(lean.catalogKey).toBe('k1');
    const { questions, ...rest } = full;
    expect(questions).toHaveLength(s.questions.length);
    expect(JSON.parse(JSON.stringify(lean))).toEqual(
      JSON.parse(JSON.stringify({ ...rest, catalogKey: 'k1' })),
    );
  });

  test('host state view does not copy the state but never exposes the undo stack', () => {
    const s = answering();
    const lean = projectHostState(s, 'k');
    expect('undoStack' in lean).toBe(false);
    expect(lean.undoAvailable).toBe(s.undoStack.length);
    // Für sofortiges Serialisieren gedacht: teilt Teilobjekte mit dem (unveränderlichen) Zustand.
    expect(lean.players).toBe(s.players);
  });

  test('the shared players view yields exactly each player projection', () => {
    const states = [
      lobby(),
      step(lobby(), { type: 'game.start' }),
      answering(),
      answering({ lockNotesAfterThinking: false }),
      submit(answering(), 'A', 'Bayren'),
      ok(judge(submit(answering(), 'A', 'Bayern'), 'correct', 'by')),
    ];
    for (const s of states) {
      const shared = projectPlayersFrom(projectPublic(s), s);
      for (const id of ['A', 'B', 'C', 'unknown'])
        expect(playerViewOf(shared, id)).toEqual(projectPlayer(s, id));
      // Niemand bekommt mehr als die öffentliche Sicht plus Zugrecht und Bearbeitbarkeit der eigenen Liste.
      const { answeringPlayerId, notesEditable, ...pub } = shared;
      expect(pub).toEqual(projectPublic(s));
      expect(typeof notesEditable).toBe('boolean');
      expect(answeringPlayerId === null || s.players.some((p) => p.id === answeringPlayerId)).toBe(true);
    }
  });
});
