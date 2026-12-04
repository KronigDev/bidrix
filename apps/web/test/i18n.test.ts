import { describe, expect, test } from 'vitest';
import { ERROR_CODES } from '@bidrix/shared';
import { CLIENT_ERROR_CODES } from '../src/lib/errors.ts';
import { de, en } from '../src/lib/locales.ts';

function flatten(obj: unknown, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object') for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
      else out.set(key, v);
    }
  }
  return out;
}

describe('locales', () => {
  test('locales have identical keys', () => {
    const a = flatten(de);
    const b = flatten(en);
    expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
    for (const [k, v] of [...a, ...b]) {
      expect(typeof v, k).toBe('string');
      expect((v as string).trim().length, k).toBeGreaterThan(0);
    }
  });

  test('placeholders match between languages', () => {
    const a = flatten(de);
    const b = flatten(en);
    const vars = (s: unknown) => [...String(s).matchAll(/\{\{(\w+)\}\}/gu)].map((m) => m[1]).sort();
    for (const [k, v] of a) expect(vars(b.get(k)), k).toEqual(vars(v));
  });

  test('every shared and client error code has a text in both languages', () => {
    const a = flatten(de);
    const b = flatten(en);
    const missing = [...ERROR_CODES, ...CLIENT_ERROR_CODES].flatMap((code) => [
      ...(a.has(`errors.${code}`) ? [] : [`de:${code}`]),
      ...(b.has(`errors.${code}`) ? [] : [`en:${code}`]),
    ]);
    expect(missing).toEqual([]);
  });
});
