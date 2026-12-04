/**
 * Erzeugt alle Markenassets deterministisch: `node scripts/brand/generate.ts` (bzw. `pnpm brand`).
 * Quelle der Wortmarke: Unbounded Bold (SIL OFL 1.1), als Pfade eingebettet – keine Schrift nötig zur Anzeige.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pngToIco from 'png-to-ico';
import sharp from 'sharp';
import { optimize } from 'svgo';
import { MARK, markGroup, wordmarkPath } from './geometry.ts';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const OUT = root('assets/brand/');
const WEB = root('apps/web/public/brand/');
const FONT = root('node_modules/@fontsource/unbounded/files/unbounded-latin-700-normal.woff');

export const COLORS = {
  blue: '#0055FF',
  blueOnDark: '#3D7BFF',
  ink: '#0B0D10',
  inkLight: '#111827',
  paper: '#F8FAFC',
  white: '#FFFFFF',
} as const;

const GAP = 12;
const CAP = MARK.blockBottom - MARK.blockTop;
const word = wordmarkPath(FONT, {
  capHeight: CAP,
  baseline: MARK.blockBottom,
  x: MARK.size + GAP,
  tracking: -0.02,
});
const LOGO_W = Math.ceil(MARK.size + GAP + word.width + 2);

function svg(width: number, height: number, body: string, title = 'Bidrix'): string {
  const raw = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(width)} ${String(height)}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>`;
  return optimize(raw, {
    multipass: true,
    plugins: ['preset-default', 'removeDimensions'],
  }).data;
}

function logo(mark: string, ray: string, text: string): string {
  return svg(LOGO_W, MARK.size, `${markGroup(mark, ray)}<path fill="${text}" d="${word.d}"/>`);
}

/** Bildmarke weiß auf blauer Fläche; `radius` 0 für Apple-Touch (iOS rundet selbst). */
function tile(radius: number, inset = 0.72, small = false): string {
  const s = MARK.size;
  const scale = inset;
  const offset = (s - s * scale) / 2;
  return svg(
    s,
    s,
    `<rect width="${String(s)}" height="${String(s)}" rx="${String(radius)}" fill="${COLORS.blue}"/>` +
      `<g transform="translate(${offset.toFixed(2)} ${(offset + 1).toFixed(2)}) scale(${String(scale)})">${markGroup(COLORS.white, COLORS.white, { small })}</g>`,
    'Bidrix',
  );
}

function socialPreview(): string {
  const W = 1200;
  const H = 630;
  const scale = 2.6;
  const logoW = LOGO_W * scale;
  const x = (W - logoW) / 2;
  const y = 210;
  const claim = wordmarkPath(FONT, {
    capHeight: 34,
    baseline: 0,
    x: 0,
    text: 'Wer bietet mehr?',
    tracking: 0.02,
  });
  const cx = (W - claim.width) / 2;
  return svg(
    W,
    H,
    `<rect width="${String(W)}" height="${String(H)}" fill="${COLORS.blue}"/>` +
      `<g transform="translate(${x.toFixed(1)} ${String(y)}) scale(${String(scale)})">${markGroup(COLORS.white)}<path fill="${COLORS.white}" d="${word.d}"/></g>` +
      `<g transform="translate(${cx.toFixed(1)} 470)"><path fill="${COLORS.white}" fill-opacity=".78" d="${claim.d}"/></g>`,
    'Bidrix – Wer bietet mehr?',
  );
}

async function png(svgText: string, size: number | [number, number], file: string): Promise<Buffer> {
  const [w, h] = typeof size === 'number' ? [size, size] : size;
  const buf = await sharp(Buffer.from(svgText), { density: 384 })
    .resize(w, h)
    .png({ compressionLevel: 9 })
    .toBuffer();
  if (file) writeFileSync(OUT + file, buf);
  return buf;
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(WEB, { recursive: true });
  const files: Record<string, string> = {
    'logo.svg': logo(COLORS.blue, COLORS.blue, COLORS.ink),
    'logo-light.svg': logo(COLORS.blue, COLORS.blue, COLORS.inkLight),
    'logo-dark.svg': logo(COLORS.blueOnDark, COLORS.blueOnDark, COLORS.paper),
    'logo-on-blue.svg': logo(COLORS.white, COLORS.white, COLORS.white),
    'logo-monochrome.svg': logo('#000000', '#000000', '#000000'),
    'icon.svg': tile(14),
    'favicon.svg': tile(14, 0.8),
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(OUT + name, content);
  await png(tile(0), 180, 'apple-touch-icon.png');
  await png(tile(14), 192, 'icon-192.png');
  await png(tile(14), 512, 'icon-512.png');
  await png(socialPreview(), [1200, 630], 'social-preview.png');
  const icoPngs = await Promise.all(
    [16, 32, 48].map((s) => png(tile(s <= 16 ? 10 : 12, 0.84, s <= 16), s, '')),
  );
  writeFileSync(OUT + 'favicon.ico', await pngToIco(icoPngs));
  for (const f of [
    'logo-light.svg',
    'logo-dark.svg',
    'logo-on-blue.svg',
    'icon.svg',
    'favicon.svg',
    'favicon.ico',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'social-preview.png',
  ]) {
    copyFileSync(OUT + f, WEB + f);
  }
  process.stdout.write(`brand assets written (logo ${String(LOGO_W)}×${String(MARK.size)})\n`);
}

await main();
