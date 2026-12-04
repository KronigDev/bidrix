import { z } from 'zod';

export const THINKING_SECONDS = { min: 30, max: 1800 } as const;
export const BID_SECONDS = { min: 5, max: 300 } as const;
export const PROOF_SECONDS = { min: 30, max: 1800 } as const;

export const ThinkingSecondsSchema = z.int().min(THINKING_SECONDS.min).max(THINKING_SECONDS.max).nullable();
export const BidSecondsSchema = z.int().min(BID_SECONDS.min).max(BID_SECONDS.max).nullable();
export const ProofSecondsSchema = z.int().min(PROOF_SECONDS.min).max(PROOF_SECONDS.max).nullable();

export const GameConfigSchema = z
  .strictObject({
    teamMode: z.enum(['teams', 'solo']).default('teams'),
    rounds: z.int().min(1).max(30).default(3),
    thinkingSeconds: ThinkingSecondsSchema.default(300),
    bidSeconds: BidSecondsSchema.default(null),
    bidTimeoutBehavior: z.enum(['pass', 'manual']).default('pass'),
    proofSeconds: ProofSecondsSchema.default(null),
    proofTimeoutBehavior: z.enum(['fail', 'manual']).default('fail'),
    openerRule: z.enum(['rotate', 'lowest_score', 'random', 'host']).default('rotate'),
    minBid: z.int().min(1).max(100).default(1),
    bidIncrement: z.int().min(1).max(10).default(1),
    maxBid: z.enum(['answer_count', 'unlimited']).default('answer_count'),
    maxStrikes: z.int().min(1).max(10).default(3),
    duplicateIsStrike: z.boolean().default(false),
    endProofAtTarget: z.boolean().default(true),
    successPoints: z.enum(['bid', 'bid_plus_extra']).default('bid'),
    failurePoints: z
      .enum(['auto', 'opponents_full', 'opponents_half', 'none', 'bidder_minus'])
      .default('auto'),
    listMode: z.enum(['private_and_team', 'team_only', 'private_only']).default('private_and_team'),
    teamSelection: z.enum(['players', 'host']).default('players'),
    autoEndThinking: z.boolean().default(false),
    lockNotesAfterThinking: z.boolean().default(true),
    showAnswerCount: z.boolean().default(true),
    showWrongAnswersPublicly: z.boolean().default(true),
    tieBreak: z.enum(['shared', 'tiebreak_round']).default('shared'),
    maxPlayers: z.int().min(1).max(64).default(16),
    allowLateJoin: z.boolean().default(true),
    fuzzyThreshold: z.number().min(0.5).max(1).default(0.8),
    /** Geordnete Fragenauswahl aus dem Set; `null` = alle Fragen in Set-Reihenfolge. */
    questionIds: z.array(z.string().min(1).max(64)).min(1).max(500).nullable().default(null),
    /** Mischt die (gewählten) Fragen beim Spielstart deterministisch über `ctx.random`. */
    shuffleQuestions: z.boolean().default(false),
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
