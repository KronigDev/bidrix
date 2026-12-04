import { z } from 'zod';
import { fold } from '../matching.ts';
import { AnswerSecondsSchema, ThinkingSecondsSchema } from './game-config.ts';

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

export const QuestionSchema = z
  .strictObject({
    id,
    prompt: text(500),
    category: text(80),
    description: z.string().max(1000).nullable(),
    hints: z.array(z.string().max(300)).max(5),
    source: z.string().max(500).nullable(),
    asOf: z.iso.date().nullable(),
    thinkingSeconds: ThinkingSecondsSchema.optional(),
    answerSeconds: AnswerSecondsSchema.optional(),
    ordered: z.boolean(),
    mediaRef: z.string().max(500).nullable(),
    answers: z.array(AnswerSchema).min(1).max(200),
  })
  .superRefine((q, ctx) => {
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
  });
export type Question = z.infer<typeof QuestionSchema>;

export const QuestionSetFileSchema = z.strictObject({
  format: z.literal('bidrix.question-set'),
  version: z.literal(1),
  title: text(120),
  description: z.string().max(2000),
  category: text(80),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  tags: z.array(text(40)).max(20),
  language: z.enum(['de', 'en']),
  questions: z.array(QuestionSchema).min(1).max(500),
});
export type QuestionSetFile = z.infer<typeof QuestionSetFileSchema>;
