import { z } from 'zod';
import { fold } from '../matching.ts';
import { THINKING_SECONDS, ThinkingSecondsSchema } from './game-config.ts';

const id = z.string().min(1).max(64);
const text = (max: number) => z.string().trim().min(1).max(max);

export const AnswerSchema = z.strictObject({
  id,
  text: text(200),
  aliases: z.array(text(200)).max(30),
  points: z.int().min(1).max(100).nullable(),
  rank: z.int().min(1).max(500).nullable(),
});
export type Answer = z.infer<typeof AnswerSchema>;

const questionShape = {
  id,
  prompt: text(500),
  category: text(80),
  description: z.string().max(1000).nullable(),
  hints: z.array(z.string().max(300)).max(5),
  source: z.string().max(500).nullable(),
  asOf: z.iso.date().nullable(),
  // Position im Objekt ist Teil des Inhaltsschlüssels (`contentKey`); Listrix überschreibt den Wert an gleicher Stelle.
  thinkingSeconds: ThinkingSecondsSchema.optional(),
  ordered: z.boolean(),
  mediaRef: z.string().max(500).nullable(),
};

/** Eindeutigkeit und Ränge einer Frage; gilt für Bidrix- und (nach dem Lesen) Listrix-Fragen gleichermaßen. */
function checkQuestion(
  q: { ordered: boolean; answers: { id: string; text: string; aliases: string[]; rank: number | null }[] },
  ctx: z.core.$RefinementCtx,
): void {
  {
    const seen = new Map<string, string>();
    const ids = new Set<string>();
    for (const a of q.answers) {
      if (ids.has(a.id))
        ctx.addIssue({ code: 'custom', message: `Doppelte Antwort-ID ${a.id}`, path: ['answers'] });
      ids.add(a.id);
      // Dieselbe Faltung wie die Antworterkennung: was dort gleich aussieht, darf nur einer Antwort gehören.
      for (const form of new Set([a.text, ...a.aliases].map(fold))) {
        const owner = seen.get(form);
        if (owner !== undefined && owner !== a.id) {
          ctx.addIssue({
            code: 'custom',
            message: `„${form}“ ist mehrfach vergeben: Antworten ${owner} und ${a.id}`,
            path: ['answers'],
          });
        }
        seen.set(form, a.id);
      }
    }
    if (q.ordered) {
      const ranks = q.answers.map((a) => a.rank);
      if (ranks.some((r) => r === null)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Geordnete Fragen brauchen einen Rang je Antwort',
          path: ['answers'],
        });
      } else if (new Set(ranks).size !== ranks.length) {
        ctx.addIssue({ code: 'custom', message: 'Ränge müssen eindeutig sein', path: ['answers'] });
      }
    }
  }
}

export const QuestionSchema = z
  .strictObject({
    ...questionShape,
    answers: z.array(AnswerSchema).min(1).max(200),
  })
  .superRefine(checkQuestion);
export type Question = z.infer<typeof QuestionSchema>;

const fileShape = {
  version: z.literal(1),
  title: text(120),
  description: z.string().max(2000),
  category: text(80),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  tags: z.array(text(40)).max(20),
  language: z.enum(['de', 'en']),
};

/** Das Bidrix-Austauschformat (strikt). Export und JSON Schema beziehen sich ausschließlich darauf. */
export const BidrixQuestionSetFileSchema = z.strictObject({
  format: z.literal('bidrix.question-set'),
  ...fileShape,
  questions: z.array(QuestionSchema).min(1).max(500),
});
export type QuestionSetFile = z.infer<typeof BidrixQuestionSetFileSchema>;

/**
 * Listrix-Dateien (`listrix.question-set`) werden beim Import angenommen. Felder, die Bidrix nicht mehr kennt
 * (Antwortzeit je Frage, Antwortpunkte, alte Modusfelder), werden akzeptiert und verworfen; die Überprüfung auf
 * Kollisionen und Ränge bleibt dieselbe. Das Ergebnis ist eine Bidrix-Datei.
 */
const ListrixQuestionSchema = z
  .object({
    ...questionShape,
    thinkingSeconds: z.int().nullable().optional(),
    answers: z
      .array(
        z.object({
          id,
          text: text(200),
          aliases: z.array(text(200)).max(30),
          points: z.int().nullable().optional(),
          rank: z.int().min(1).max(500).nullable(),
        }),
      )
      .min(1)
      .max(200),
  })
  .superRefine(checkQuestion)
  .transform(({ thinkingSeconds, answers, ...q }): Question => {
    return {
      ...q,
      ...(thinkingSeconds === undefined || thinkingSeconds === null
        ? {}
        : {
            thinkingSeconds: Math.min(THINKING_SECONDS.max, Math.max(THINKING_SECONDS.min, thinkingSeconds)),
          }),
      answers: answers.map(({ points: _points, ...a }) => ({ ...a, points: null })),
    };
  });

const ListrixQuestionSetFileSchema = z
  .object({
    format: z.literal('listrix.question-set'),
    ...fileShape,
    questions: z.array(ListrixQuestionSchema).min(1).max(500),
  })
  .transform(({ format: _format, ...f }): QuestionSetFile => ({ format: 'bidrix.question-set', ...f }));

/** Eingabeformat beim Import: Bidrix (strikt) oder Listrix (Alias). Die Ausgabe ist immer das Bidrix-Format. */
export const QuestionSetFileSchema = z.discriminatedUnion('format', [
  BidrixQuestionSetFileSchema,
  ListrixQuestionSetFileSchema,
]);

export const MIN_ANSWERS_FOR_BIDDING = 10;

export interface QuestionSetWarning {
  path: string;
  code: 'TOO_FEW_ANSWERS';
  message: string;
}

/** Hinweise, die den Import nicht verhindern: Fragen mit weniger als 10 Antworten taugen kaum zum Bieten. */
export function questionSetWarnings(file: { questions: { answers: unknown[] }[] }): QuestionSetWarning[] {
  return file.questions.flatMap((q, i) =>
    q.answers.length < MIN_ANSWERS_FOR_BIDDING
      ? [
          {
            path: `questions.${String(i)}`,
            code: 'TOO_FEW_ANSWERS' as const,
            message: 'Zu wenige Antworten zum Bieten',
          },
        ]
      : [],
  );
}
