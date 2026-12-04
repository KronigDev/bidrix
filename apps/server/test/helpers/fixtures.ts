import type { QuestionSetFile } from '@bidrix/shared';

export function sampleFile(over: Partial<QuestionSetFile> = {}): QuestionSetFile {
  return {
    format: 'bidrix.question-set',
    version: 1,
    title: 'Farben',
    description: 'Testset',
    category: 'Allgemein',
    difficulty: 'easy',
    tags: ['test'],
    language: 'de',
    questions: [
      {
        id: 'q1',
        prompt: 'Nenne die Grundfarben',
        category: 'Kunst',
        description: null,
        hints: [],
        source: 'Testquelle',
        asOf: null,
        ordered: false,
        mediaRef: null,
        thinkingSeconds: null,
        answers: [
          { id: 'a', text: 'Rot', aliases: ['rot'], points: null, rank: null },
          { id: 'b', text: 'Gelb', aliases: [], points: 2, rank: null },
          { id: 'c', text: 'Blau', aliases: [], points: null, rank: null },
        ],
      },
      {
        id: 'q2',
        prompt: 'Größte Planeten',
        category: 'Astronomie',
        description: 'Nach Durchmesser',
        hints: ['Gasriesen'],
        source: 'IAU',
        asOf: '2026-01-01',
        ordered: true,
        mediaRef: null,
        answers: [
          { id: 'j', text: 'Jupiter', aliases: [], points: null, rank: 1 },
          { id: 's', text: 'Saturn', aliases: [], points: null, rank: 2 },
        ],
      },
    ],
    ...over,
  };
}
