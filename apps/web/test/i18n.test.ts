import i18next from 'i18next';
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

  test('every namespace file exists in both languages with the same keys and no empty values', () => {
    const files = import.meta.glob<Record<string, unknown>>('../src/locales/*/*.json', {
      eager: true,
      import: 'default',
    });
    const byLang = (lang: string) =>
      new Map(
        Object.entries(files)
          .filter(([p]) => p.includes(`/locales/${lang}/`))
          .map(([p, d]) => [p.split('/').at(-1) ?? p, d]),
      );
    const deFiles = byLang('de');
    const enFiles = byLang('en');
    expect([...deFiles.keys()].sort()).toEqual([...enFiles.keys()].sort());
    expect(deFiles.size).toBeGreaterThanOrEqual(10);
    for (const [ns, dict] of deFiles) {
      const a = flatten(dict);
      const b = flatten(enFiles.get(ns));
      expect([...b.keys()].sort(), ns).toEqual([...a.keys()].sort());
      for (const [k, v] of [...a, ...b]) expect(String(v).trim(), `${ns}:${k}`).not.toBe('');
    }
  });

  test('no locale string mentions Listrix, except the attribution in About', () => {
    const allowed = new Set(['about.basedOn']);
    for (const [lang, dict] of [
      ['de', de],
      ['en', en],
    ] as const) {
      const hits = [...flatten(dict)]
        .filter(([k, v]) => !allowed.has(k) && /listrix/iu.test(String(v)))
        .map(([k]) => `${lang}:${k}`);
      expect(hits).toEqual([]);
    }
    expect(flatten(de).get('about.basedOn')).toContain('Listrix');
  });

  test('placeholders match between languages', () => {
    const a = flatten(de);
    const b = flatten(en);
    const vars = (s: unknown) => [...String(s).matchAll(/\{\{(\w+)\}\}/gu)].map((m) => m[1]).sort();
    for (const [k, v] of a) expect(vars(b.get(k)), k).toEqual(vars(v));
  });

  test('remaining-seconds announcements are pluralised in host and stage', async () => {
    const t = i18next.createInstance();
    await t.init({ resources: { de: { translation: de }, en: { translation: en } }, lng: 'de' });
    for (const key of ['control.secondsLeft', 'stage.secondsLeft']) {
      expect(t.t(key, { lng: 'de', count: 1 }), key).toBe('Noch 1 Sekunde');
      expect(t.t(key, { lng: 'de', count: 5 }), key).toBe('Noch 5 Sekunden');
      expect(t.t(key, { lng: 'en', count: 1 }), key).toBe('1 second left');
      expect(t.t(key, { lng: 'en', count: 5 }), key).toBe('5 seconds left');
    }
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
