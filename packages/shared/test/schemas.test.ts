import { describe, expect, test } from 'vitest';
import { ERROR_CODES } from '../src/errors.ts';
import {
  CLIENT_EVENTS,
  MAX_PRIVATE_NOTE_ITEMS,
  MAX_TEAM_NOTE_ITEMS,
  MAX_TEAMS,
  PLAYER_COMMANDS,
  SERVER_EVENTS,
  TEAM_COLORS,
  TeamNoteOpSchema,
} from '../src/protocol.ts';
import { DEFAULT_GAME_CONFIG, GameConfigSchema } from '../src/schemas/game-config.ts';
import { selectQuestions, unknownQuestionIds } from '../src/schemas/question-selection.ts';
import {
  BidrixQuestionSetFileSchema,
  QuestionSchema,
  QuestionSetFileSchema,
  questionSetWarnings,
  type Question,
} from '../src/schemas/question.ts';

const question = (over: Partial<Question> = {}): unknown => ({
  id: 'q1',
  prompt: 'Nenne alle 16 deutschen Bundesländer.',
  category: 'Deutschland',
  description: null,
  hints: [],
  source: null,
  asOf: null,
  ordered: false,
  mediaRef: null,
  answers: [
    { id: 'by', text: 'Bayern', aliases: ['Freistaat Bayern'], points: null, rank: null },
    { id: 'be', text: 'Berlin', aliases: [], points: null, rank: null },
  ],
  ...over,
});

describe('GameConfigSchema', () => {
  test('fills the bidding defaults from an empty object', () => {
    expect(GameConfigSchema.parse({})).toEqual(DEFAULT_GAME_CONFIG);
    expect(DEFAULT_GAME_CONFIG).toEqual({
      teamMode: 'teams',
      rounds: 3,
      thinkingSeconds: 300,
      bidSeconds: null,
      bidTimeoutBehavior: 'pass',
      proofSeconds: null,
      proofTimeoutBehavior: 'fail',
      openerRule: 'rotate',
      minBid: 1,
      bidIncrement: 1,
      maxBid: 'answer_count',
      maxStrikes: 3,
      duplicateIsStrike: false,
      endProofAtTarget: true,
      successPoints: 'bid',
      failurePoints: 'auto',
      listMode: 'private_and_team',
      teamSelection: 'players',
      autoEndThinking: false,
      lockNotesAfterThinking: true,
      showAnswerCount: true,
      showWrongAnswersPublicly: true,
      tieBreak: 'shared',
      maxPlayers: 16,
      allowLateJoin: true,
      fuzzyThreshold: 0.8,
      questionIds: null,
      shuffleQuestions: false,
    });
  });
  test('accepts unlimited timers', () => {
    const c = GameConfigSchema.parse({ thinkingSeconds: null, bidSeconds: null, proofSeconds: null });
    expect(c.thinkingSeconds).toBeNull();
  });
  test('rejects rounds above 30', () => {
    expect(GameConfigSchema.safeParse({ rounds: 30 }).success).toBe(true);
    expect(GameConfigSchema.safeParse({ rounds: 31 }).success).toBe(false);
  });
  test('rejects thinking time below 30 s and above 1800 s', () => {
    expect(GameConfigSchema.safeParse({ thinkingSeconds: 20 }).success).toBe(false);
    expect(GameConfigSchema.safeParse({ thinkingSeconds: 1801 }).success).toBe(false);
    expect(GameConfigSchema.safeParse({ thinkingSeconds: 30 }).success).toBe(true);
  });
  test('rejects out-of-range bid and strike settings', () => {
    expect(GameConfigSchema.safeParse({ bidSeconds: 4 }).success).toBe(false);
    expect(GameConfigSchema.safeParse({ bidIncrement: 11 }).success).toBe(false);
    expect(GameConfigSchema.safeParse({ maxStrikes: 0 }).success).toBe(false);
    expect(GameConfigSchema.safeParse({ maxPlayers: 65 }).success).toBe(false);
  });
  test('rejects unknown keys', () => {
    expect(GameConfigSchema.safeParse({ cheat: true }).success).toBe(false);
  });
  test('question selection defaults to every question in set order, unshuffled', () => {
    expect(DEFAULT_GAME_CONFIG.questionIds).toBeNull();
    expect(DEFAULT_GAME_CONFIG.shuffleQuestions).toBe(false);
  });
  test('accepts an ordered question selection with at least one question per round', () => {
    const c = GameConfigSchema.parse({ rounds: 2, questionIds: ['q3', 'q1'], shuffleQuestions: true });
    expect(c.questionIds).toEqual(['q3', 'q1']);
    expect(c.shuffleQuestions).toBe(true);
  });
  test('rejects duplicate question ids', () => {
    const r = GameConfigSchema.safeParse({ rounds: 1, questionIds: ['q1', 'q1'] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['questionIds']);
  });
  test('rejects a selection with fewer questions than rounds', () => {
    const r = GameConfigSchema.safeParse({ rounds: 3, questionIds: ['q1', 'q2'] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['questionIds']);
  });
  test('rejects an empty selection', () => {
    expect(GameConfigSchema.safeParse({ rounds: 1, questionIds: [] }).success).toBe(false);
  });
});

describe('unknownQuestionIds', () => {
  test('names selected ids that are not in the set', () => {
    expect(unknownQuestionIds(['q1', 'zz', 'q2'], ['q1', 'q2'])).toEqual(['zz']);
    expect(unknownQuestionIds(null, ['q1'])).toEqual([]);
  });
});

describe('selectQuestions', () => {
  const qs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  test('keeps all questions in set order without a selection', () => {
    expect(selectQuestions(qs, null).map((q) => q.id)).toEqual(['a', 'b', 'c']);
  });
  test('follows the selection order and skips ids the set no longer has', () => {
    expect(selectQuestions(qs, ['c', 'x', 'a']).map((q) => q.id)).toEqual(['c', 'a']);
  });
});

describe('QuestionSchema', () => {
  test('accepts a valid question', () => {
    expect(QuestionSchema.safeParse(question()).success).toBe(true);
  });
  test('rejects colliding answers and aliases, naming both answers', () => {
    const r = QuestionSchema.safeParse(
      question({
        answers: [
          { id: 'by', text: 'Bayern', aliases: [], points: null, rank: null },
          { id: 'x', text: 'Freistaat', aliases: ['bayern'], points: null, rank: null },
        ],
      }),
    );
    expect(r.success).toBe(false);
    const msg = r.error?.issues.map((i) => i.message).join(' ') ?? '';
    expect(msg).toContain('by');
    expect(msg).toContain('x');
  });
  test('rejects answers that only collide after umlaut folding, like the answer matcher sees them', () => {
    const r = QuestionSchema.safeParse(
      question({
        answers: [
          { id: 'th', text: 'Thüringen', aliases: [], points: null, rank: null },
          { id: 'x', text: 'Freistaat', aliases: ['Thueringen'], points: null, rank: null },
        ],
      }),
    );
    expect(r.success).toBe(false);
    const msg = r.error?.issues.map((i) => i.message).join(' ') ?? '';
    expect(msg).toContain('th');
    expect(msg).toContain('x');
    const spaced = question({
      answers: [
        { id: 'a', text: 'Straße', aliases: [], points: null, rank: null },
        { id: 'b', text: 'Stras se', aliases: [], points: null, rank: null },
      ],
    });
    expect(QuestionSchema.safeParse(spaced).success).toBe(false);
  });
  test('one answer may list folded variants of its own text', () => {
    const own = question({
      answers: [{ id: 'th', text: 'Thüringen', aliases: ['Thueringen'], points: null, rank: null }],
    });
    expect(QuestionSchema.safeParse(own).success).toBe(true);
  });
  test('ordered questions need unique ranks on every answer', () => {
    expect(QuestionSchema.safeParse(question({ ordered: true })).success).toBe(false);
    const ranked = question({
      ordered: true,
      answers: [
        { id: 'a', text: 'Russland', aliases: [], points: null, rank: 1 },
        { id: 'b', text: 'Kanada', aliases: [], points: null, rank: 1 },
      ],
    });
    expect(QuestionSchema.safeParse(ranked).success).toBe(false);
  });
  test('rejects __proto__ keys instead of polluting prototypes', () => {
    const payload: unknown = JSON.parse(
      `{"__proto__":{"polluted":true},${JSON.stringify(question()).slice(1)}`,
    );
    expect(QuestionSchema.safeParse(payload).success).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('QuestionSetFileSchema', () => {
  test('requires the bidrix format marker', () => {
    const file = {
      format: 'bidrix.question-set',
      version: 1,
      title: 'Deutschland',
      description: '',
      category: 'Geografie',
      difficulty: 'easy',
      tags: [],
      language: 'de',
      questions: [question()],
    };
    expect(QuestionSetFileSchema.safeParse(file).success).toBe(true);
    expect(QuestionSetFileSchema.safeParse({ ...file, format: 'other' }).success).toBe(false);
  });

  const listrix = () => ({
    format: 'listrix.question-set',
    version: 1,
    title: 'Altes Set',
    description: '',
    category: 'Geografie',
    difficulty: 'easy',
    tags: [],
    language: 'de',
    legacyMode: 'rounds',
    questions: [
      {
        ...(question() as object),
        answerSeconds: 45,
        thinkingSeconds: 20,
        answers: [{ id: 'a1', text: 'Rot', aliases: [], points: 5, rank: null }],
      },
    ],
  });

  test('accepts listrix files, ignores dropped fields and converts to the bidrix format', () => {
    const r = QuestionSetFileSchema.safeParse(listrix());
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.format).toBe('bidrix.question-set');
    const q = r.data.questions[0];
    expect(q).not.toHaveProperty('answerSeconds');
    expect(q?.answers[0]?.points).toBeNull();
    expect(q?.thinkingSeconds).toBe(30);
    expect(BidrixQuestionSetFileSchema.safeParse(r.data).success).toBe(true);
  });

  test('bidrix format stays strict about listrix-only fields', () => {
    const f = { ...listrix(), format: 'bidrix.question-set' };
    expect(QuestionSetFileSchema.safeParse(f).success).toBe(false);
  });

  test('listrix files still get the collision check with a path', () => {
    const f = listrix();
    f.questions[0]?.answers.push({ id: 'a2', text: 'ROT', aliases: [], points: 5, rank: null });
    const r = QuestionSetFileSchema.safeParse(f);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.path.join('.')).toBe('questions.0.answers');
  });
});

describe('questionSetWarnings', () => {
  const answers = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `a${String(i)}`,
      text: `Antwort ${String(i)}`,
      aliases: [],
      points: null,
      rank: null,
    }));
  const file = (n: number) =>
    BidrixQuestionSetFileSchema.parse({
      format: 'bidrix.question-set',
      version: 1,
      title: 'T',
      description: '',
      category: 'K',
      difficulty: 'easy',
      tags: [],
      language: 'de',
      questions: [{ ...(question() as object), answers: answers(n) }],
    });

  test('warns below ten answers, with path and exact text', () => {
    expect(questionSetWarnings(file(9))).toEqual([
      { path: 'questions.0', code: 'TOO_FEW_ANSWERS', message: 'Zu wenige Antworten zum Bieten' },
    ]);
  });
  test('no warning from ten answers on', () => {
    expect(questionSetWarnings(file(10))).toEqual([]);
  });
});

describe('team notes protocol', () => {
  const uuid = '3f2b8c1e-6a4d-4e2b-9c1a-7d5e8f9a0b1c';
  test('accepts every op kind', () => {
    for (const op of [
      { kind: 'add', id: uuid, text: 'Bayern' },
      { kind: 'add', id: uuid, text: 'Bayern', afterId: uuid },
      { kind: 'edit', id: uuid, text: 'Berlin' },
      { kind: 'remove', id: uuid },
      { kind: 'move', id: uuid, toIndex: 2 },
      { kind: 'toggleUsed', id: uuid },
    ])
      expect(TeamNoteOpSchema.safeParse(op).success).toBe(true);
  });
  test('rejects text over 120 chars, empty text and foreign fields', () => {
    expect(TeamNoteOpSchema.safeParse({ kind: 'add', id: uuid, text: 'x'.repeat(121) }).success).toBe(false);
    expect(TeamNoteOpSchema.safeParse({ kind: 'add', id: uuid, text: '' }).success).toBe(false);
    expect(TeamNoteOpSchema.safeParse({ kind: 'remove', id: uuid, extra: 1 }).success).toBe(false);
    expect(TeamNoteOpSchema.safeParse({ kind: 'remove', id: 'nope' }).success).toBe(false);
  });
  test('exposes event names, limits and player commands', () => {
    expect(SERVER_EVENTS.teamNotes).toBe('team-notes:state');
    expect(CLIENT_EVENTS.teamNotes).toBe('team-notes:op');
    expect(PLAYER_COMMANDS).toEqual([
      'player.ready',
      'player.chooseTeam',
      'thinking.done',
      'bid.place',
      'bid.pass',
      'proof.submit',
    ]);
    expect(MAX_TEAMS).toBe(8);
    expect(TEAM_COLORS).toHaveLength(8);
    expect(MAX_TEAM_NOTE_ITEMS).toBe(300);
    expect(MAX_PRIVATE_NOTE_ITEMS).toBe(200);
  });
  test('error codes list NOT_YOUR_TURN once and the bidding codes', () => {
    expect(ERROR_CODES.filter((c) => c === 'NOT_YOUR_TURN')).toHaveLength(1);
    for (const c of [
      'NOT_ENOUGH_SIDES',
      'BID_TOO_LOW',
      'BID_TOO_HIGH',
      'BID_STEP',
      'MUST_OPEN',
      'NOT_ON_SIDE',
      'TEAM_LIMIT',
      'SIDES_FROZEN',
      'LATE_JOIN_DISABLED',
      'ROOM_FULL',
    ])
      expect(ERROR_CODES).toContain(c);
    expect(ERROR_CODES).not.toContain('NOT_ENOUGH_PLAYERS');
  });
});
