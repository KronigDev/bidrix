import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import de from '../src/locales/de/host.json';
import en from '../src/locales/en/host.json';

const ENGINE = resolve(__dirname, '../../../packages/game-engine/src');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? sources(join(dir, d.name)) : d.name.endsWith('.ts') ? [join(dir, d.name)] : [],
  );
}

describe('control log translations', () => {
  test('every event the engine emits has a log text in de and en', () => {
    const types = new Set<string>();
    for (const f of sources(ENGINE))
      for (const m of readFileSync(f, 'utf8').matchAll(/\.event\('([\w.]+)'/gu)) if (m[1]) types.add(m[1]);
    expect(types.size).toBeGreaterThan(20);
    const key = (t: string) => t.replaceAll('.', '_');
    const missingDe = [...types].filter((t) => !(key(t) in de.control.ev));
    const missingEn = [...types].filter((t) => !(key(t) in en.control.ev));
    expect({ missingDe, missingEn }).toEqual({ missingDe: [], missingEn: [] });
  });
});
