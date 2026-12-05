import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

/**
 * Sichtbarer Fokus überall (DESIGN.md): Niemand schaltet den globalen 2-px-Ring ab oder ersetzt ihn durch einen
 * blassen Schatten. Ausnahmen nur, wo ein umgebender Kasten den Ring per `has-[…:focus-visible]` trägt.
 */
const SRC = resolve(import.meta.dirname, '../src');
/** Erlaubte Unterdrückungen je Datei, genau gezählt, jeweils mit dem Kasten, der den Ring trägt. */
const ALLOWED: Record<string, { count: number; carrier: string }> = {
  // Randloses Alias-Feld im Kasten (`outline-none` + `focus-visible:outline-none`); der Kasten trägt den Ring.
  'features/sets/AnswerRows.tsx': { count: 2, carrier: 'has-[input:focus-visible]:outline-2' },
  // Radio in einer Karte; die Karte trägt den Ring.
  'features/sets/AiCreateDialog.tsx': { count: 1, carrier: 'has-[:focus-visible]:outline-2' },
};
const SUPPRESS_TSX = /(?:focus-visible:|focus:|(?<=[\s'"`]))outline-(?:none|hidden|0)\b/gu;
const FAKE_RING = /focus(?:-visible|-within)?:ring-/u;
const SUPPRESS_CSS = /outline(?:-style)?\s*:\s*(?:none|0)\b|outline-width\s*:\s*0\b/gu;

function files(dir: string, ext: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), ext) : e.name.endsWith(ext) ? [join(dir, e.name)] : [],
  );
}

describe('control boundaries (WCAG 1.4.11)', () => {
  // `line-strong` ist dekorativ (1,5–2:1); Bedienelemente brauchen den Zustandsrand `state` (≥ 3:1).
  test('switch track and its off thumb, and the notes checkbox use the state colour', () => {
    const sw = readFileSync(join(SRC, 'ui/Switch.tsx'), 'utf8');
    expect(sw).not.toMatch(/border-line-strong/u);
    expect(sw).toMatch(/border border-state/u);
    expect(sw).toMatch(/bg-state data-\[state=checked\]:bg-white/u);
    const notes = readFileSync(join(SRC, 'features/player/NotesList.tsx'), 'utf8');
    expect(notes).toContain("'border-state bg-surface'");
  });
});

describe('focus ring', () => {
  test('no component suppresses the focus outline or fakes it with a faint ring', () => {
    const offenders: string[] = [];
    for (const f of files(SRC, '.tsx')) {
      const rel = relative(SRC, f).replaceAll('\\', '/');
      if (rel.startsWith('dev/')) continue;
      const src = readFileSync(f, 'utf8');
      const count = src.match(SUPPRESS_TSX)?.length ?? 0;
      const allowed = ALLOWED[rel];
      if (FAKE_RING.test(src)) offenders.push(`${rel}: focus:ring`);
      if (count === 0 && !allowed) continue;
      if (allowed && count === allowed.count && src.includes(allowed.carrier)) continue;
      offenders.push(`${rel}: ${String(count)} outline suppression(s)`);
    }
    expect(offenders).toEqual([]);
  });

  test('no stylesheet removes the outline', () => {
    const offenders = files(SRC, '.css').flatMap((f) =>
      (readFileSync(f, 'utf8').match(SUPPRESS_CSS) ?? []).map((m) => `${relative(SRC, f)}: ${m}`),
    );
    expect(offenders).toEqual([]);
  });
});
