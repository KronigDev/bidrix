import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BidrixQuestionSetFileSchema, fold, type QuestionSetFile } from '@bidrix/shared';
import { describe, expect, test } from 'vitest';

const DIR = fileURLToPath(new URL('../../../content/question-sets', import.meta.url));
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();

const raw = (f: string): string => readFileSync(join(DIR, f), 'utf8');
const sets: [string, QuestionSetFile][] = files.map((f) => [
  f,
  BidrixQuestionSetFileSchema.parse(JSON.parse(raw(f))),
]);
const questions = sets.flatMap(([f, s]) => s.questions.map((q) => ({ f, q })));

/** Prompts, die einen veränderlichen Stand behaupten, brauchen ein Datum. */
const TIME_DEPENDENT = /\bStand\b|\bheute\b|\baktuell/iu;

/** Ab diesem Anteil gemeinsamer Antworten (Jaccard) gelten zwei Fragen als dieselbe Liste. */
const MAX_JACCARD = 0.8;

/**
 * Bekannte Paare mit großer Schnittmenge, die trotzdem verschiedene Listen sind (Schlüssel: IDs sortiert, mit „|“).
 * Alle liegen derzeit unter der Schwelle; sie stehen hier, damit eine spätere Änderung bewusst entschieden wird.
 */
const OVERLAP_ALLOWED: Record<string, string> = {
  'eu-esa-mitglieder|eu-schengen':
    'ESA-Mitgliedschaft und Schengen-Raum sind verschiedene Verträge mit vielen gemeinsamen Staaten.',
  'geo-commonwealth|ku-linksverkehr':
    'Commonwealth-Mitglieder vs. Staaten mit Linksverkehr: ähnliche, aber verschiedene Listen.',
  'eu-euro-staaten|eu-schengen':
    'Euro-Raum ist keine Teilmenge des Schengen-Raums (z. B. Zypern), viele gemeinsam.',
  'aw-commonwealth-realms|geo-commonwealth':
    'Die 15 Realms sind eine Teilmenge der 56 Commonwealth-Staaten; andere Frage.',
  'geo-afrika-staaten|kl-afrika-flaeche':
    'Die 30 flächengrößten Staaten Afrikas sind eine Teilmenge aller 54.',
  'geo-afrika-staaten|hi-afrikanisches-jahr-1960':
    'Die 17 im Jahr 1960 unabhängigen Staaten sind eine Teilmenge aller 54.',
};

describe('shipped question sets', () => {
  test('at least 15 sets with at least 120 questions in total', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
    expect(questions.length).toBeGreaterThanOrEqual(120);
  });

  test('every file parses as a strict bidrix set (no pietsmiet content)', () => {
    for (const f of files) {
      const r = BidrixQuestionSetFileSchema.safeParse(JSON.parse(raw(f)));
      expect(r.success, `${f}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))}`).toBe(true);
      expect(raw(f)).not.toMatch(/pietsmiet/iu);
    }
  });

  test('every question has between 15 and 60 answers', () => {
    for (const { f, q } of questions) {
      expect(q.answers.length, `${f}/${q.id}`).toBeGreaterThanOrEqual(15);
      expect(q.answers.length, `${f}/${q.id}`).toBeLessThanOrEqual(60);
    }
  });

  test('every question names a source', () => {
    for (const { f, q } of questions) expect(q.source?.trim().length, `${f}/${q.id}`).toBeGreaterThan(10);
  });

  test('time-dependent prompts carry an asOf date', () => {
    for (const { f, q } of questions) {
      if (TIME_DEPENDENT.test(q.prompt)) expect(q.asOf, `${f}/${q.id}`).not.toBeNull();
    }
  });

  test('ordered questions rank their answers 1..N', () => {
    for (const { f, q } of questions) {
      if (!q.ordered) continue;
      const ranks = q.answers.map((a) => a.rank).sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(ranks, `${f}/${q.id}`).toEqual(q.answers.map((_, i) => i + 1));
    }
  });

  test('no two answers of a question collide after normalization (text and aliases)', () => {
    for (const { f, q } of questions) {
      const owner = new Map<string, string>();
      const ids = new Set<string>();
      for (const a of q.answers) {
        expect(ids.has(a.id), `${f}/${q.id}: Antwort-ID ${a.id} doppelt`).toBe(false);
        ids.add(a.id);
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
  });

  test('question ids are unique across all sets', () => {
    const seen = new Map<string, string>();
    for (const { f, q } of questions) {
      expect(seen.get(q.id), `${q.id} in ${f} und ${seen.get(q.id) ?? ''}`).toBeUndefined();
      seen.set(q.id, f);
    }
  });

  test('no normalized prompt appears twice across sets', () => {
    const seen = new Map<string, string>();
    for (const { f, q } of questions) {
      const key = fold(q.prompt);
      expect(seen.get(key), `${f}/${q.id}: Frage doppelt (${seen.get(key) ?? ''})`).toBeUndefined();
      seen.set(key, `${f}/${q.id}`);
    }
  });

  test('no two questions share most of their answers (Jaccard over folded texts)', () => {
    const texts = questions.map(({ f, q }) => ({
      f,
      id: q.id,
      set: new Set(q.answers.map((a) => fold(a.text))),
    }));
    const ids = new Set(texts.map((x) => x.id));
    for (const pair of Object.keys(OVERLAP_ALLOWED)) {
      for (const id of pair.split('|'))
        expect(ids.has(id), `Allow-Liste nennt unbekannte Frage ${id}`).toBe(true);
    }
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i];
        const b = texts[j];
        if (!a || !b) continue;
        const shared = [...a.set].filter((x) => b.set.has(x)).length;
        const jaccard = shared / (a.set.size + b.set.size - shared);
        if (jaccard < MAX_JACCARD) continue;
        const key = [a.id, b.id].sort().join('|');
        expect(
          OVERLAP_ALLOWED[key],
          `${a.f}/${a.id} und ${b.f}/${b.id} teilen ${String(Math.round(jaccard * 100))} % der Antworten`,
        ).toBeDefined();
      }
    }
  });
});
