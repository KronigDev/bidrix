import { z } from 'zod';

export const GameModeSchema = z.enum(['classic', 'round_robin', 'ranking']);
export type GameMode = z.infer<typeof GameModeSchema>;

export const TurnOrderSchema = z.enum(['manual', 'random', 'join', 'rotate', 'score']);
export type TurnOrder = z.infer<typeof TurnOrderSchema>;

export const THINKING_SECONDS = { min: 10, max: 600 } as const;
export const ANSWER_SECONDS = { min: 5, max: 300 } as const;

export const ThinkingSecondsSchema = z.int().min(THINKING_SECONDS.min).max(THINKING_SECONDS.max).nullable();
export const AnswerSecondsSchema = z.int().min(ANSWER_SECONDS.min).max(ANSWER_SECONDS.max).nullable();

export const GameConfigSchema = z
  .strictObject({
    mode: GameModeSchema.default('classic'),
    rounds: z.int().min(1).max(50).default(5),
    thinkingSeconds: ThinkingSecondsSchema.default(60),
    answerSeconds: AnswerSecondsSchema.default(30),
    pointsPerAnswer: z.int().min(1).max(100).default(1),
    wrongPenalty: z.int().min(0).max(100).default(0),
    maxWrongPerTurn: z.int().min(1).max(5).default(1),
    duplicateBehavior: z.enum(['next', 'retry']).default('next'),
    timeoutBehavior: z.enum(['auto', 'manual']).default('auto'),
    turnOrder: TurnOrderSchema.default('rotate'),
    autoEndThinking: z.boolean().default(false),
    lockNotesAfterThinking: z.boolean().default(true),
    showAnswerCount: z.boolean().default(true),
    maxAttemptsPerRound: z.int().min(1).max(500).nullable().default(null),
    rankScoring: z.enum(['flat', 'ascending', 'descending']).default('flat'),
    tieBreak: z.enum(['shared', 'tiebreak_round']).default('shared'),
    minPlayers: z.int().min(1).max(64).default(2),
    maxPlayers: z.int().min(1).max(64).default(12),
    allowLateJoin: z.boolean().default(true),
    disconnectBehavior: z.enum(['wait', 'skip']).default('wait'),
    showWrongAnswersPublicly: z.boolean().default(true),
    fuzzyThreshold: z.number().min(0.5).max(1).default(0.8),
    /** Geordnete Fragenauswahl aus dem Set; `null` = alle Fragen in Set-Reihenfolge. */
    questionIds: z.array(z.string().min(1).max(64)).min(1).max(500).nullable().default(null),
    /** Mischt die (gewählten) Fragen beim Spielstart deterministisch über `ctx.random`. */
    shuffleQuestions: z.boolean().default(false),
  })
  .refine((c) => c.minPlayers <= c.maxPlayers, {
    error: 'minPlayers darf nicht größer als maxPlayers sein',
    path: ['minPlayers'],
  })
  .refine((c) => c.questionIds === null || new Set(c.questionIds).size === c.questionIds.length, {
    error: 'Jede Frage darf nur einmal gewählt werden',
    path: ['questionIds'],
  })
  .refine((c) => c.questionIds === null || c.questionIds.length >= c.rounds, {
    error: 'Die Auswahl braucht mindestens so viele Fragen wie Runden',
    path: ['questionIds'],
  });

export type GameConfig = z.infer<typeof GameConfigSchema>;

export const DEFAULT_GAME_CONFIG: GameConfig = Object.freeze(GameConfigSchema.parse({}));
