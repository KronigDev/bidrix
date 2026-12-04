import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const dir = resolve(import.meta.dirname, '../src/styles');
const appCss = readFileSync(resolve(dir, 'app.css'), 'utf8');
const tokensCss = readFileSync(resolve(dir, 'tokens.css'), 'utf8');

/** Deklarationen eines Blocks, dessen Selektor exakt `selector` ist (erster Treffer). */
function block(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Block ${selector} fehlt`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const out = new Map<string, string>();
  for (const m of body.replaceAll(/\/\*[\s\S]*?\*\//gu, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu))
    out.set(m[1] ?? '', (m[2] ?? '').trim());
  return out;
}

const THEMES = {
  light: block(tokensCss, "[data-theme='light']"),
  dark: block(tokensCss, "[data-theme='dark']"),
};
const ON_BOARD = block(appCss, '.lx-on-board');

function resolveVar(value: string, vars: Map<string, string>): string {
  const m = /^var\((--[\w-]+)\)$/u.exec(value);
  return m ? resolveVar(vars.get(m[1] ?? '') ?? '', vars) : value;
}

function luminance(hex: string): number {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
}
function contrast(a: string, b: string): number {
  expect(a, 'Farbe als #rrggbb').toMatch(/^#[0-9a-f]{6}$/iu);
  expect(b, 'Farbe als #rrggbb').toMatch(/^#[0-9a-f]{6}$/iu);
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('global grid rule', () => {
  const selector = /\n\s*(\.grid:not\([^{]+\))\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\)/u.exec(
    appCss,
  )?.[1];
  const el = (cls: string) => {
    const d = document.createElement('div');
    d.className = cls;
    return d;
  };

  test('bounds grids that only set columns from a breakpoint on', () => {
    expect(selector).toBeTruthy();
    for (const cls of [
      'grid gap-2',
      'grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)_17rem]',
      'grid sm:grid-cols-2',
      'grid gap-4 md:grid-cols-[1fr_auto] lg:grid-cols-3',
    ])
      expect(el(cls).matches(selector ?? ''), cls).toBe(true);
  });

  test('leaves grids with their own base columns or column flow alone', () => {
    for (const cls of [
      'grid grid-cols-2',
      'grid gap-2 grid-cols-[minmax(0,1fr)_auto]',
      'grid-cols-3 grid',
      'grid grid-flow-col',
      'grid sm:grid-flow-col',
    ])
      expect(el(cls).matches(selector ?? ''), cls).toBe(false);
  });
});

describe('roles on the board', () => {
  test('.lx-on-board redefines state border and plate edges', () => {
    for (const v of ['--lx-border-state', '--lx-plate-edge', '--lx-plate-shade', '--lx-focus'])
      expect(ON_BOARD.has(v), v).toBe(true);
  });

  for (const [name, vars] of Object.entries(THEMES)) {
    test(`state border and focus on the board reach 3:1 (${name})`, () => {
      const board = resolveVar('var(--lx-board)', vars);
      const local = new Map([...vars, ...ON_BOARD]);
      expect(contrast(resolveVar('var(--lx-border-state)', local), board)).toBeGreaterThanOrEqual(3);
      expect(contrast(resolveVar('var(--lx-focus)', local), board)).toBeGreaterThanOrEqual(3);
    });

    test(`selection frame on revealed solution rows reaches 3:1 against board and page (${name})`, () => {
      // Aufgedeckte Zeile: Tafelblau; Auswahlrahmen außen in Textfarbe (outline-ink), Fokusring innen in board-ink.
      const board = resolveVar('var(--lx-board)', vars);
      const ink = resolveVar('var(--lx-text)', vars);
      for (const page of ['--lx-bg', '--lx-surface'])
        expect(contrast(ink, resolveVar(`var(${page})`, vars)), page).toBeGreaterThanOrEqual(3);
      expect(contrast(ink, board)).toBeGreaterThanOrEqual(3);
      expect(contrast(resolveVar('var(--lx-board-ink)', vars), board)).toBeGreaterThanOrEqual(3);
      // Normale Zeilen: Fokusfarbe gegen Seite und Schild.
      const focus = resolveVar('var(--lx-focus)', vars);
      for (const bg of ['--lx-bg', '--lx-plate'])
        expect(contrast(focus, resolveVar(`var(${bg})`, vars)), bg).toBeGreaterThanOrEqual(3);
    });
  }

  test('the focus colour is a theme colour, so outline-focus exists', () => {
    expect(block(appCss, '@theme inline').get('--color-focus')).toBe('var(--lx-focus)');
  });
});
