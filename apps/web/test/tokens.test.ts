import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TEAM_COLORS } from '@bidrix/shared';
import { describe, expect, test } from 'vitest';
import { AVATAR_FIELDS } from '../src/ui/Avatar.tsx';
import { DURATION, EASE } from '../src/ui/motion.ts';

const dir = resolve(import.meta.dirname, '../src/styles');
const appCss = readFileSync(resolve(dir, 'app.css'), 'utf8');
const tokensCss = readFileSync(resolve(dir, 'tokens.css'), 'utf8');

/** Deklarationen eines Blocks, dessen Selektor mit `selector {` beginnt (erster Treffer). */
function block(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Block ${selector} fehlt`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  const out = new Map<string, string>();
  for (const m of body.replaceAll(/\/\*[\s\S]*?\*\//gu, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu))
    out.set(m[1] ?? '', (m[2] ?? '').trim());
  return out;
}

const THEMES = {
  light: block(tokensCss, "[data-theme='light']"),
  dark: block(tokensCss, "[data-theme='dark']"),
} as const;
const ROOT = block(tokensCss, ':root');
const ON_BOARD = block(appCss, '.lx-on-board');
const BOARD = ON_BOARD;

function hex(vars: Map<string, string>, name: string): string {
  let v = vars.get(name);
  for (let i = 0; i < 5 && v?.startsWith('var('); i++) v = vars.get(v.slice(4, -1));
  if (!v || !/^#[0-9a-f]{6}$/iu.test(v)) throw new Error(`${name} ist keine #rrggbb-Farbe: ${String(v)}`);
  return v;
}

const channels = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
function luminance(h: string): number {
  const [r = 0, g = 0, b = 0] = channels(h).map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Abstand in OKLab (0 = gleich, ~0,02 = gerade unterscheidbar). */
function deltaE(a: string, b: string): number {
  const lab = (h: string) => {
    const [r = 0, g = 0, bl = 0] = channels(h).map((v) =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
    );
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - (q[i] ?? 0)));
}

const SURFACES = ['--lx-bg', '--lx-surface', '--lx-surface-2', '--lx-plate'];
const TEXT = 4.5;
const UI = 3;

describe.each(Object.entries(THEMES))('colour roles (%s)', (_name, vars) => {
  const pair = (fg: string, bg: string, min: number) => {
    expect(contrast(hex(vars, fg), hex(vars, bg)), `${fg} auf ${bg}`).toBeGreaterThanOrEqual(min);
  };

  test('text roles reach 4.5:1 on every surface', () => {
    for (const fg of ['--lx-text', '--lx-text-muted', '--lx-text-faint', '--lx-accent-ink'])
      for (const bg of SURFACES) pair(fg, bg, TEXT);
  });

  test('status colours are legible as text on surfaces and on their soft fill', () => {
    for (const s of ['success', 'danger', 'warning']) {
      for (const bg of SURFACES) pair(`--lx-${s}`, bg, TEXT);
      pair(`--lx-${s}`, `--lx-${s}-soft`, TEXT);
    }
    pair('--lx-accent-ink', '--lx-accent-soft', TEXT);
  });

  test('labels on filled buttons and the board reach 4.5:1', () => {
    pair('--lx-accent-fg', '--lx-accent', TEXT);
    pair('--lx-accent-fg', '--lx-accent-hover', TEXT);
    pair('--lx-danger-fg', '--lx-danger', TEXT);
    pair('--lx-danger-fg', '--lx-danger-hover', TEXT);
    pair('--lx-board-ink', '--lx-board', TEXT);
    pair('--lx-board-muted', '--lx-board', TEXT);
    pair('--lx-text', '--lx-selection', TEXT);
  });

  test('field borders and the focus ring reach 3:1 against page and surfaces', () => {
    for (const bg of SURFACES) {
      pair('--lx-border-state', bg, UI);
      pair('--lx-focus', bg, UI);
    }
  });

  test('board panels (.lx-board): focus ring and state borders reach 3:1 on the orange', () => {
    // .lx-board teilt den Rollenblock mit .lx-on-board.
    expect(appCss).toMatch(/\.lx-board,\s*\.lx-on-board \{/u);
    const local = new Map([...vars, ...BOARD]);
    const board = hex(vars, '--lx-board');
    for (const v of ['--lx-focus', '--lx-border-state'])
      expect(contrast(hex(local, v), board), v).toBeGreaterThanOrEqual(UI);
    for (const v of ['--lx-text', '--lx-text-muted', '--lx-text-faint', '--lx-accent-ink'])
      expect(contrast(hex(local, v), board), v).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(hex(local, '--lx-text'), hex(local, '--lx-selection'))).toBeGreaterThanOrEqual(TEXT);
  });

  test('board panels (.lx-board): secondary/ghost buttons, kbd and muted text on the overlays reach 4.5:1', () => {
    const local = new Map([...vars, ...BOARD]);
    const board = hex(vars, '--lx-board');
    // Halbtransparente Überlagerungen (Schild, Fläche, Hover) über das Tafelorange gerechnet.
    const over = (name: string) => {
      const m = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/u.exec(local.get(name) ?? '');
      if (!m) throw new Error(`${name} ist keine rgb(r g b / a)-Farbe`);
      const a = Number(m[4]);
      const base = channels(board).map((v) => v * 255);
      return `#${[m[1], m[2], m[3]]
        .map((v, i) => Math.round(Number(v) * a + (base[i] ?? 0) * (1 - a)))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')}`;
    };
    // Sekundär = Schild (--lx-plate), Hover = --lx-surface-2, Ghost/Kbd = Tafel selbst; Kbd erbt die Textfarbe.
    for (const bg of [board, over('--lx-plate'), over('--lx-surface'), over('--lx-surface-2')])
      for (const fg of ['--lx-text', '--lx-text-muted', '--lx-text-faint'])
        expect(contrast(hex(local, fg), bg), `${fg} auf ${bg}`).toBeGreaterThanOrEqual(TEXT);
    // Primär auf der Tafel: Papier auf Tinte (auch für die Kbd darin).
    expect(contrast(hex(local, '--lx-accent-fg'), hex(local, '--lx-accent'))).toBeGreaterThanOrEqual(TEXT);
    // Gefahr-Knopf auf der Tafel (Falsch): Beschriftung auf Gefahrfläche.
    expect(contrast(hex(local, '--lx-danger-fg'), hex(local, '--lx-danger'))).toBeGreaterThanOrEqual(TEXT);
  });

  test('board surfaces (.lx-on-board): every redefined pair stays legible', () => {
    const local = new Map([...vars, ...ON_BOARD]);
    const board = hex(vars, '--lx-board');
    for (const v of ['--lx-text', '--lx-text-muted', '--lx-text-faint', '--lx-accent-ink'])
      expect(contrast(hex(local, v), board), v).toBeGreaterThanOrEqual(TEXT);
    for (const v of ['--lx-focus', '--lx-border-state', '--lx-accent'])
      expect(contrast(hex(local, v), board), v).toBeGreaterThanOrEqual(UI);
    expect(contrast(hex(local, '--lx-accent-fg'), hex(local, '--lx-accent'))).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(hex(local, '--lx-accent-fg'), hex(local, '--lx-accent-hover'))).toBeGreaterThanOrEqual(
      TEXT,
    );
    expect(contrast(hex(local, '--lx-text'), hex(local, '--lx-selection'))).toBeGreaterThanOrEqual(TEXT);
  });

  test('the brand orange as a fill reaches 3:1 against the page (tabs, switch, progress)', () => {
    pair('--lx-accent', '--lx-bg', UI);
    pair('--lx-accent', '--lx-surface', UI);
  });

  test.each(TEAM_COLORS)('team colour %s: label on its chip and colour as text', (c) => {
    pair(`--lx-team-${c}-on`, `--lx-team-${c}`, TEXT);
    for (const bg of SURFACES) pair(`--lx-team-${c}-ink`, bg, TEXT);
  });

  test('strike red is clearly not the brand orange', () => {
    expect(deltaE(hex(vars, '--lx-danger'), hex(vars, '--lx-accent-ink'))).toBeGreaterThanOrEqual(0.08);
    expect(deltaE(hex(vars, '--lx-danger'), hex(vars, '--lx-accent'))).toBeGreaterThanOrEqual(0.08);
    // … und nicht mit den rötlichen Teamfarben zu verwechseln.
    for (const t of ['--lx-team-coral', '--lx-team-rose', '--lx-team-coral-ink', '--lx-team-rose-ink'])
      expect(deltaE(hex(vars, '--lx-danger'), hex(vars, t)), t).toBeGreaterThanOrEqual(0.07);
  });

  test('coral stays apart from the brand orange and from strike red', () => {
    for (const [coral, others] of [
      ['--lx-team-coral', ['--lx-accent', '--lx-board', '--lx-danger']],
      ['--lx-team-coral-ink', ['--lx-accent-ink', '--lx-danger']],
    ] as const)
      for (const o of others)
        expect(deltaE(hex(vars, coral), hex(vars, o)), `${coral} vs ${o}`).toBeGreaterThanOrEqual(0.07);
  });

  test('team chips are distinguishable from each other', () => {
    for (const a of TEAM_COLORS)
      for (const b of TEAM_COLORS)
        if (a < b)
          expect(
            deltaE(hex(vars, `--lx-team-${a}`), hex(vars, `--lx-team-${b}`)),
            `${a} vs ${b}`,
          ).toBeGreaterThanOrEqual(0.08);
  });
});

describe('brand values', () => {
  test('roles use the BRAND.md colours', () => {
    expect(hex(THEMES.light, '--lx-bg').toLowerCase()).toBe('#fbf7f2');
    expect(hex(THEMES.light, '--lx-text').toLowerCase()).toBe('#14110f');
    expect(hex(THEMES.light, '--lx-accent').toLowerCase()).toBe('#f04e12');
    expect(hex(THEMES.light, '--lx-accent-ink').toLowerCase()).toBe('#b93a0a');
    expect(hex(THEMES.dark, '--lx-accent').toLowerCase()).toBe('#ff6a33');
    expect(hex(THEMES.dark, '--lx-surface').toLowerCase()).toBe('#1e1a17');
  });

  test('the board is brand orange with ink, so logo-on-brand.svg has its contrast', () => {
    for (const vars of Object.values(THEMES)) {
      expect(hex(vars, '--lx-board').toLowerCase()).toBe('#f04e12');
      expect(hex(vars, '--lx-board-ink').toLowerCase()).toBe('#14110f');
    }
  });

  test('no Listrix blue is left in the tokens', () => {
    expect(tokensCss).not.toMatch(/#0055ff|#0a3fbf|#6e9bff/iu);
  });
});

test('avatar fields carry white initials at 4.5:1', () => {
  for (const f of AVATAR_FIELDS) expect(contrast('#ffffff', f), f).toBeGreaterThanOrEqual(TEXT);
});

describe('type and fonts', () => {
  test('fonts are local fontsource packages, no remote URLs', () => {
    const imports = [...appCss.matchAll(/@import\s+'([^']+)'/gu)].map((m) => m[1]);
    expect(imports).toContain('@fontsource-variable/instrument-sans/wdth.css');
    expect(imports).toContain('@fontsource-variable/bricolage-grotesque/opsz.css');
    expect(appCss + tokensCss).not.toMatch(/https?:\/\//u);
    expect(appCss + tokensCss).not.toMatch(/Unbounded|Inter Variable/u);
  });

  test('font roles name the families', () => {
    expect(ROOT.get('--lx-font-ui')).toMatch(/^'Instrument Sans Variable'/u);
    expect(ROOT.get('--lx-font-display')).toMatch(/^'Bricolage Grotesque Variable'/u);
  });

  test('figures are tabular', () => {
    const figure = /\.lx-figure \{([^}]+)\}/u.exec(appCss)?.[1] ?? '';
    expect(figure).toMatch(/tabular-nums/u);
    expect(/\.lx-num \{([^}]+)\}/u.exec(appCss)?.[1]).toMatch(/tabular-nums/u);
  });
});

describe('motion tokens', () => {
  const ms = (v: string | undefined) => Number(/^(\d+)ms$/u.exec(v ?? '')?.[1] ?? NaN);

  test('durations follow frequency: UI under 300 ms, only toast and stage longer', () => {
    expect(ms(ROOT.get('--lx-dur-press'))).toBeLessThanOrEqual(160);
    expect(ms(ROOT.get('--lx-dur-fast'))).toBeLessThanOrEqual(200);
    expect(ms(ROOT.get('--lx-dur-base'))).toBeLessThan(300);
    expect(ms(ROOT.get('--lx-dur-slow'))).toBeLessThanOrEqual(400);
    expect(ms(ROOT.get('--lx-dur-stage'))).toBeLessThanOrEqual(600);
  });

  test('JS motion constants mirror the CSS tokens', () => {
    for (const [k, v] of Object.entries(DURATION)) expect(ms(ROOT.get(`--lx-dur-${k}`)) / 1000, k).toBe(v);
    for (const [k, v] of Object.entries(EASE))
      expect(ROOT.get(`--lx-ease-${k}`), k).toBe(`cubic-bezier(${v.join(', ')})`);
  });

  test('reduced motion zeroes movement durations and limits transitions to colour/opacity', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]+?)\n\}/u.exec(tokensCss)?.[1] ?? '';
    expect(reduced).toMatch(/--lx-dur-press:\s*0ms/u);
    expect(reduced).toMatch(/--lx-dur-stage:\s*0ms/u);
    const global = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]+?)\n\}/u.exec(appCss)?.[1] ?? '';
    expect(global).toMatch(
      /transition-property:\s*opacity, color, background-color, border-color !important/u,
    );
    expect(global).toMatch(/animation-duration:\s*1ms !important/u);
  });
});
