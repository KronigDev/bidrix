import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { COLORS, WEB_FILES, renderPng, tile } from './generate.ts';
import { MARK, markPath, smallMarkPath } from './geometry.ts';

const dir = fileURLToPath(new URL('../../assets/brand/', import.meta.url));
const web = fileURLToPath(new URL('../../apps/web/public/brand/', import.meta.url));

const LOGOS = ['logo.svg', 'logo-light.svg', 'logo-dark.svg', 'logo-mono.svg', 'logo-on-brand.svg'];
const MARKS = ['icon.svg', 'favicon.svg'];
const SVGS = [...LOGOS, ...MARKS];
const PNGS: Record<string, [number, number]> = {
  'apple-touch-icon.png': [180, 180],
  'icon-192.png': [192, 192],
  'icon-512.png': [512, 512],
  'og-image.png': [1200, 630],
  'social-preview.png': [1280, 640],
};
const FILES = [...SVGS, 'favicon.ico', ...Object.keys(PNGS)];

/** Erlaubte SVG-Elemente laut Brief: path/rect/circle/g, dazu die Wurzel und <title> für Screenreader. */
const ALLOWED = new Set(['svg', 'title', 'path', 'rect', 'circle', 'g']);

const read = (f: string) => readFileSync(dir + f, 'utf8');

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
}

/** Liest einen 32-Bit-BMP-Eintrag aus einer ICO-Datei als RGBA (von oben nach unten). */
function icoEntryRgba(ico: Buffer, index: number): { size: number; rgba: Buffer } {
  const entry = 6 + index * 16;
  const size = ico.readUInt8(entry) || 256;
  const offset = ico.readUInt32LE(entry + 12);
  const headerSize = ico.readUInt32LE(offset);
  expect(ico.readUInt16LE(offset + 14)).toBe(32);
  const pixels = offset + headerSize;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = pixels + ((size - 1 - y) * size + x) * 4;
      const dst = (y * size + x) * 4;
      rgba[dst] = ico.readUInt8(src + 2);
      rgba[dst + 1] = ico.readUInt8(src + 1);
      rgba[dst + 2] = ico.readUInt8(src);
      rgba[dst + 3] = ico.readUInt8(src + 3);
    }
  }
  return { size, rgba };
}

async function meanDiff(rgba: Buffer, png: Buffer): Promise<number> {
  const raw = await sharp(png).ensureAlpha().raw().toBuffer();
  let sum = 0;
  for (let i = 0; i < raw.length; i++) sum += Math.abs((raw[i] ?? 0) - (rgba[i] ?? 0));
  return sum / raw.length;
}

describe('brand assets', () => {
  test('every brand file exists', () => {
    for (const f of FILES) expect(existsSync(dir + f), f).toBe(true);
  });

  test('svgs are pure vectors with only path/rect/circle/g', () => {
    for (const f of SVGS) {
      const svg = read(f);
      const tags = new Set([...svg.matchAll(/<([a-zA-Z][\w:-]*)/gu)].map((m) => m[1] ?? ''));
      for (const t of tags) expect(ALLOWED.has(t), `${f}: <${t}>`).toBe(true);
      expect(svg, f).not.toMatch(/<image|<text|<script|<style|<use|base64|href=|url\(|@import/u);
      expect(svg, f).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/u);
      expect(statSync(dir + f).size, f).toBeLessThan(12 * 1024);
    }
  });

  test('marks and logos sit on the 64-unit grid', () => {
    for (const f of [...LOGOS, ...MARKS]) {
      const [, , , h] = /viewBox="([\d ]+)"/u.exec(read(f))?.[1]?.split(' ').map(Number) ?? [];
      expect(h, f).toBe(MARK.size);
    }
    for (const f of MARKS) expect(read(f), f).toContain(`viewBox="0 0 64 64"`);
  });

  test('icon uses the full mark, favicon.svg the small variant', () => {
    expect(read('icon.svg')).toContain(markPath());
    expect(read('favicon.svg')).toContain(smallMarkPath());
    expect(read('favicon.svg')).not.toContain(markPath());
    expect(smallMarkPath()).not.toBe(markPath());
  });

  test('logo colours meet the contrast rules from BRAND.md', () => {
    const fills = (f: string) => [...read(f).matchAll(/fill="(#[0-9A-F]{6})"/giu)].map((m) => m[1]);
    expect(fills('logo-light.svg')).toEqual([COLORS.orange, COLORS.ink]);
    expect(fills('logo-dark.svg')).toEqual([COLORS.orangeOnDark, COLORS.paper]);
    expect(new Set(fills('logo-mono.svg'))).toEqual(new Set([COLORS.black]));
    // Bildmarke (Grafik) ≥ 3:1, Wortmarke (Text) ≥ 4,5:1 auf dem vorgesehenen Grund.
    expect(contrast(COLORS.orange, COLORS.paper)).toBeGreaterThanOrEqual(3);
    expect(contrast(COLORS.orange, COLORS.white)).toBeGreaterThanOrEqual(3);
    expect(contrast(COLORS.ink, COLORS.paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(COLORS.orangeOnDark, COLORS.ink)).toBeGreaterThanOrEqual(3);
    expect(contrast(COLORS.orangeOnDark, COLORS.inkSurface)).toBeGreaterThanOrEqual(3);
    expect(contrast(COLORS.paper, COLORS.ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(COLORS.orangeText, COLORS.paper)).toBeGreaterThanOrEqual(4.5);
    // Kachel: weiße Marke auf Orange, Tinte auf Orange (logo-on-brand).
    expect(contrast(COLORS.white, COLORS.orange)).toBeGreaterThanOrEqual(3);
    expect(contrast(COLORS.ink, COLORS.orange)).toBeGreaterThanOrEqual(4.5);
  });

  test('png sizes', async () => {
    for (const [f, size] of Object.entries(PNGS)) {
      const m = await sharp(dir + f).metadata();
      expect([m.width, m.height], f).toEqual(size);
    }
  });

  test('ico contains 16, 32 and 48; the 16 px entry is the small variant', async () => {
    const ico = readFileSync(dir + 'favicon.ico');
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => ico.readUInt8(6 + i * 16) || 256);
    expect([...sizes].sort((a, b) => a - b)).toEqual([16, 32, 48]);
    const { rgba } = icoEntryRgba(ico, sizes.indexOf(16));
    const small = await meanDiff(rgba, await renderPng(tile(12, { small: true }), 16));
    const full = await meanDiff(rgba, await renderPng(tile(12), 16));
    expect(small).toBeLessThan(2);
    expect(small).toBeLessThan(full);
  });

  test('the web app ships identical copies of the brand files it references', () => {
    for (const f of WEB_FILES) {
      expect(existsSync(web + f), f).toBe(true);
      expect(readFileSync(web + f).equals(readFileSync(dir + f)), f).toBe(true);
    }
  });
});
