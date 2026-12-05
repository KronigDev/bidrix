import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

/**
 * Sichtbarer Fokus überall (DESIGN.md): Niemand schaltet den globalen 2-px-Ring ab oder ersetzt ihn durch einen
 * blassen Schatten. Ausnahmen nur, wo ein umgebender Kasten den Ring per `has-[…:focus-visible]` trägt.
 */
const SRC = resolve(import.meta.dirname, '../src');
const ALLOWED: Record<string, string> = {
  // Randloses Alias-Feld im Kasten; der Kasten trägt den Ring.
  'features/sets/AnswerRows.tsx': 'has-[input:focus-visible]:outline-2',
  // Radio in einer Karte; die Karte trägt den Ring.
  'features/sets/AiCreateDialog.tsx': 'has-[:focus-visible]:outline-2',
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [],
  );
}

describe('focus ring', () => {
  test('no component suppresses the focus outline or fakes it with a faint ring', () => {
    const offenders: string[] = [];
    for (const f of files(SRC)) {
      const rel = relative(SRC, f).replaceAll('\\', '/');
      if (rel.startsWith('dev/')) continue;
      const src = readFileSync(f, 'utf8');
      const suppresses =
        /(focus-visible:|focus:|\s)outline-(none|hidden|0)\b|focus(-visible|-within)?:ring-/u.test(src);
      if (!suppresses) continue;
      const carrier = ALLOWED[rel];
      if (carrier && src.includes(carrier) && !/focus(-visible|-within)?:ring-/u.test(src)) continue;
      offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
