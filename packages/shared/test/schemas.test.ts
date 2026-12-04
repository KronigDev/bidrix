import { describe, expect, test } from 'vitest';
import { DEFAULT_GAME_CONFIG, GameConfigSchema } from '../src/schemas/game-config.ts';
import { selectQuestions, unknownQuestionIds } from '../src/schemas/question-selection.ts';
import { QuestionSchema, QuestionSetFileSchema, type Question } from '../src/schemas/question.ts';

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
  test('fills defaults from an empty object', () => {
    expect(GameConfigSchema.parse({})).toEqual(DEFAULT_GAME_CONFIG);
    expect(DEFAULT_GAME_CONFIG).toMatchObject({
      mode: 'classic',
      thinkingSeconds: 60,
      answerSeconds: 30,
      pointsPerAnswer: 1,
      wrongPenalty: 0,
      minPlayers: 2,
      maxPlayers: 12,
      fuzzyThreshold: 0.8,
    });
  });
  test('accepts unlimited timers', () => {
    expect(GameConfigSchema.parse({ thinkingSeconds: null, answerSeconds: null }).thinkingSeconds).toBeNull();
  });
  test('rejects thinking time below 10 s and above 600 s', () => {
    expect(GameConfigSchema.safeParse({ thinkingSeconds: 5 }).success).toBe(false);
    expect(GameConfigSchema.safeParse({ thinkingSeconds: 601 }).success).toBe(false);
  });
  test('rejects minPlayers greater than maxPlayers', () => {
    expect(GameConfigSchema.safeParse({ minPlayers: 5, maxPlayers: 3 }).success).toBe(false);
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
});
