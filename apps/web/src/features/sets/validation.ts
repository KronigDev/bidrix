import { normalize, QuestionSchema, QuestionSetFileSchema } from '@bidrix/shared';
import type { TFunction } from 'i18next';
import type { z } from 'zod';

/**
 * Lokale Validierung mit den gemeinsamen Zod-Schemas. Zod-Meldungen sind englisch und technisch; deshalb werden
 * Fehler hier in übersetzbare Schlüssel mit Parametern übersetzt. Doppelte Antworten und Rangfehler rechnen wir
 * selbst nach, damit sie an der richtigen Antwortzeile stehen (das Schema meldet sie nur pauschal an `answers`).
 */

export interface Issue {
  /** Punktpfad, z. B. `questions.0.answers.2.text`. */
  path: string;
  key: string;
  params?: Record<string, string | number>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function describe(issue: z.core.$ZodIssue): Pick<Issue, 'key' | 'params'> {
  switch (issue.code) {
    case 'too_small': {
      const min = Number(issue.minimum);
      if (issue.origin === 'string')
        return min <= 1 ? { key: 'required' } : { key: 'tooShort', params: { min } };
      if (issue.origin === 'array') return { key: 'tooFew', params: { min } };
      return { key: 'tooSmall', params: { min } };
    }
    case 'too_big': {
      const max = Number(issue.maximum);
      if (issue.origin === 'string') return { key: 'tooLong', params: { max } };
      if (issue.origin === 'array') return { key: 'tooMany', params: { max } };
      return { key: 'tooBig', params: { max } };
    }
    case 'invalid_type':
      if (issue.expected === 'int') return { key: 'integer' };
      return { key: 'invalidType', params: { expected: issue.expected } };
    case 'invalid_format':
      return issue.format === 'date' ? { key: 'invalidDate' } : { key: 'invalid' };
    case 'invalid_value':
      return {
        key: 'invalidValue',
        params: { values: issue.values.map((v) => JSON.stringify(v)).join(', ') },
      };
    case 'unrecognized_keys':
      return { key: 'unknownKeys', params: { keys: issue.keys.join(', ') } };
    default:
      return { key: 'invalid' };
  }
}

/** Doppelte Antworttexte/Aliasse, doppelte IDs und Rangfehler einer Frage – Pfade relativ zur Frage. */
export function answerConflicts(question: unknown): Issue[] {
  if (!isObj(question) || !Array.isArray(question.answers)) return [];
  const out: Issue[] = [];
  const owners = new Map<string, number>();
  const ids = new Map<string, number>();
  const ranks = new Map<number, number>();
  question.answers.forEach((a: unknown, i) => {
    if (!isObj(a)) return;
    if (typeof a.id === 'string') {
      if (ids.has(a.id))
        out.push({ path: `answers.${String(i)}.id`, key: 'duplicateId', params: { id: a.id } });
      else ids.set(a.id, i);
    }
    const fields: [string, unknown[]][] = [
      ['text', [a.text]],
      ['aliases', Array.isArray(a.aliases) ? a.aliases : []],
    ];
    const mine = new Set<string>();
    for (const [field, values] of fields) {
      for (const v of values) {
        if (typeof v !== 'string') continue;
        const form = normalize(v);
        if (form === '' || mine.has(form)) continue;
        mine.add(form);
        const owner = owners.get(form);
        if (owner === undefined) owners.set(form, i);
        else
          out.push({
            path: `answers.${String(i)}.${field}`,
            key: 'duplicate',
            params: { form: v.trim(), other: owner + 1 },
          });
      }
    }
    if (question.ordered === true) {
      if (typeof a.rank !== 'number') out.push({ path: `answers.${String(i)}.rank`, key: 'rankRequired' });
      else if (ranks.has(a.rank))
        out.push({ path: `answers.${String(i)}.rank`, key: 'rankDuplicate', params: { rank: a.rank } });
      else ranks.set(a.rank, i);
    }
  });
  return out;
}

function getAt(data: unknown, path: PropertyKey[]): unknown {
  let cur = data;
  for (const p of path) {
    if (typeof p === 'symbol' || cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[p];
  }
  return cur;
}

function mapIssues(data: unknown, issues: z.core.$ZodIssue[]): Issue[] {
  const out: Issue[] = [];
  const explained = new Set<string>();
  for (const issue of issues) {
    const path = issue.path.map(String).join('.');
    if (issue.code === 'custom') {
      const qPath = issue.path.slice(0, -1);
      const prefix = qPath.length > 0 ? `${qPath.map(String).join('.')}.` : '';
      if (explained.has(prefix)) continue;
      explained.add(prefix);
      const own = answerConflicts(getAt(data, qPath)).map((c) => ({ ...c, path: prefix + c.path }));
      out.push(...(own.length > 0 ? own : [{ path, key: 'invalid' }]));
      continue;
    }
    const missing = issue.code === 'invalid_type' && getAt(data, issue.path) === undefined;
    out.push({ path, ...(missing ? { key: 'missing' } : describe(issue)) });
  }
  return out;
}

export function validateQuestion(q: unknown): Issue[] {
  const r = QuestionSchema.safeParse(q);
  return r.success ? [] : mapIssues(q, r.error.issues);
}

export function validateFile(data: unknown): Issue[] {
  const r = QuestionSetFileSchema.safeParse(data);
  return r.success ? [] : mapIssues(data, r.error.issues);
}

export function issueText(t: TFunction, issue: Issue): string {
  return t(`setIssues.${issue.key}`, { ...issue.params, defaultValue: t('setIssues.invalid') });
}

/** Erste Meldung je Pfad, für Formularfelder. */
export function byPath(issues: Issue[]): Map<string, Issue> {
  const m = new Map<string, Issue>();
  for (const i of issues) if (!m.has(i.path)) m.set(i.path, i);
  return m;
}

export type JsonParse = { ok: true; data: unknown } | { ok: false; message: string };

/** Liest JSON aus einer KI-Antwort: erlaubt Codeblöcke und Begleittext um das Objekt herum. */
export function parseLooseJson(text: string): JsonParse {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/u.exec(trimmed)?.[1];
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  const candidates = [trimmed, fenced, start >= 0 && end > start ? trimmed.slice(start, end + 1) : undefined];
  let first: unknown;
  for (const c of candidates) {
    if (c === undefined) continue;
    try {
      return { ok: true, data: JSON.parse(c) };
    } catch (e) {
      first ??= e;
    }
  }
  return { ok: false, message: first instanceof Error ? first.message : String(first) };
}
