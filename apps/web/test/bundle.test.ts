import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, type Rollup } from 'vite';

/** Größenbudget je JS-Chunk (minifiziert) – entspricht der Vite-Warnschwelle. */
const CHUNK_BUDGET = 500 * 1024;
/** Budget für den Einstiegs-Chunk, den jede Seite lädt. */
const ENTRY_BUDGET = 450 * 1024;

const root = resolve(import.meta.dirname, '..');
let outDir = '';
let chunks: Rollup.OutputChunk[] = [];
let warnings: string[] = [];

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'bidrix-web-bundle-'));
  warnings = [];
  const result = await build({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
    customLogger: {
      info: () => undefined,
      warn: (msg: string) => warnings.push(msg),
      warnOnce: (msg: string) => warnings.push(msg),
      error: () => undefined,
      clearScreen: () => undefined,
      hasErrorLogged: () => false,
      hasWarned: false,
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Rollup.RolldownOutput[];
  chunks = outputs.flatMap((o) => o.output.filter((x): x is Rollup.OutputChunk => x.type === 'chunk'));
}, 120_000);

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

describe('production bundle', () => {
  it('contains no runtime code from @bidrix/game-engine', () => {
    const engine = chunks.flatMap((c) => c.moduleIds).filter((id) => /packages[\\/]game-engine/u.test(id));
    expect(engine).toEqual([]);
  });

  it('splits routes into lazily loaded chunks', () => {
    expect(chunks.filter((c) => c.isDynamicEntry).length).toBeGreaterThanOrEqual(5);
  });

  it('keeps every chunk within budget and the entry chunk small', () => {
    for (const c of chunks) expect(c.code.length, c.fileName).toBeLessThanOrEqual(CHUNK_BUDGET);
    const entry = chunks.find((c) => c.isEntry);
    expect(entry?.code.length).toBeLessThanOrEqual(ENTRY_BUDGET);
    expect(warnings.join('\n')).not.toMatch(/larger than/u);
  });

  it('ships no source maps', () => {
    const files = readdirSync(join(outDir, 'assets'));
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([]);
    for (const c of chunks) expect(c.code).not.toMatch(/sourceMappingURL/u);
  });
});
