import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BidrixQuestionSetFileSchema, fold } from '@bidrix/shared';
import { describe, expect, test } from 'vitest';

const DIR = fileURLToPath(new URL('../../../content/question-sets', import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));

// Task 20 importiert die echten Sets; bis dahin liegt hier genau eine Beispieldatei.
const load = (f: string) => BidrixQuestionSetFileSchema.parse(JSON.parse(readFileSync(join(DIR, f), 'utf8')));

describe('shipped question sets', () => {
  test('there is at least one shipped set', () => {
    expect(files.length).toBeGreaterThanOrEqual(1);
  });

  test('every file parses as a bidrix set (no pietsmiet content)', () => {
    for (const f of files) {
      const raw = readFileSync(join(DIR, f), 'utf8');
      const r = BidrixQuestionSetFileSchema.safeParse(JSON.parse(raw));
      expect(r.success, `${f}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))}`).toBe(true);
      expect(raw).not.toMatch(/pietsmiet/iu);
    }
  });

  test('every question has at least 15 answers', () => {
    for (const f of files)
      for (const q of load(f).questions) expect(q.answers.length, `${f}/${q.id}`).toBeGreaterThanOrEqual(15);
  });

  test('every question names a source', () => {
    for (const f of files)
      for (const q of load(f).questions) expect(q.source?.trim().length, `${f}/${q.id}`).toBeGreaterThan(10);
  });

  test('no two answers of a question collide after normalization (text and aliases)', () => {
    for (const f of files) {
      for (const q of load(f).questions) {
        const owner = new Map<string, string>();
        for (const a of q.answers) {
          for (const form of new Set([a.text, ...a.aliases].map(fold))) {
            const other = owner.get(form);
            expect(
              other === undefined || other === a.id,
              `${f}/${q.id}: „${form}“ in ${other} und ${a.id}`,
            ).toBe(true);
            owner.set(form, a.id);
          }
        }
      }
    }
  });
});
