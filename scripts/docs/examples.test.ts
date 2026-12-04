import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { previewCsv } from '../../apps/server/src/question-sets/csv.ts';
import { QuestionSetFileSchema } from '../../packages/shared/src/index.ts';

/** Die Beispiele in docs/question-set-format.md müssen gültig bleiben. */
const DOC = readFileSync(
  fileURLToPath(new URL('../../docs/question-set-format.md', import.meta.url)),
  'utf8',
);

function example(marker: string, lang: string): string {
  const re = new RegExp(`<!-- example:${marker} -->\\s*\`\`\`${lang}\\r?\\n([\\s\\S]*?)\`\`\``, 'u');
  const body = re.exec(DOC)?.[1];
  if (body === undefined) throw new Error(`Beispiel ${marker} nicht gefunden`);
  return body;
}

describe('docs/question-set-format.md', () => {
  test('JSON-Beispiel erfüllt QuestionSetFileSchema', () => {
    const r = QuestionSetFileSchema.safeParse(JSON.parse(example('question-set', 'json')));
    expect(r.error?.issues ?? []).toEqual([]);
    expect(r.data?.questions).toHaveLength(2);
  });

  test('CSV-Beispiel lässt sich fehlerfrei importieren und entspricht dem JSON-Beispiel', () => {
    const preview = previewCsv(example('csv', 'csv'));
    expect(preview.errors).toEqual([]);
    const file = QuestionSetFileSchema.parse(JSON.parse(example('question-set', 'json')));
    expect(preview.questions.map((q) => [q.prompt, q.ordered, q.answers.map((a) => a.text)])).toEqual(
      file.questions.map((q) => [q.prompt, q.ordered, q.answers.map((a) => a.text)]),
    );
  });
});
