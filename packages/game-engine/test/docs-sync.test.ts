import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { PHASES, TRANSITIONS } from '../src/index.ts';

test('docs/game-state-machine.md documents every command and phase', () => {
  const doc = readFileSync(new URL('../../../docs/game-state-machine.md', import.meta.url), 'utf8');
  const missing = [...Object.keys(TRANSITIONS), ...PHASES].filter((k) => !doc.includes(`\`${k}\``));
  expect(missing).toEqual([]);
});
