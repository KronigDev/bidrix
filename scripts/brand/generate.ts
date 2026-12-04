/**
 * Erzeugt alle Markenassets deterministisch: `node scripts/brand/generate.ts` (bzw. `pnpm brand`).
 * Wortmarke: Bricolage Grotesque ExtraBold (SIL OFL 1.1), zur Erzeugungszeit in Pfade umgewandelt –
 * die SVGs brauchen keine Schrift.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pngToIco from 'png-to-ico';
import sharp from 'sharp';
import { MARK, markGroup, wordmarkPath } from './geometry.ts';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const OUT = root('assets/brand/');
const WEB = root('apps/web/public/brand/');
const FONTS = root('node_modules/@fontsource/bricolage-grotesque/files/');
const FONT = `${FONTS}bricolage-grotesque-latin-800-normal.woff`;
const FONT_CLAIM = `${FONTS}bricolage-grotesque-latin-600-normal.woff`;

export const COLORS = {
  /** Gebotsorange: Bildmarke auf hellem Grund, Fläche von App-Icon und Favicon. */
  orange: '#F04E12',
  /** Gebotsorange auf dunklem Grund (Bildmarke, Akzentlinien). */
  orangeOnDark: '#FF6A33',
  /** Tiefes Orange für Text/Links auf hellem Grund. */
  orangeText: '#B93A0A',
  /** Warmes Schwarz: Wortmarke hell, dunkler Grund. */
  ink: '#14110F',
  /** Dunkle Fläche. */
  inkSurface: '#1E1A17',
  /** Warmes Papier: heller Grund, Wortmarke dunkel. */
  paper: '#FBF7F2',
  white: '#FFFFFF',
  black: '#000000',
} as const;

/** Wortmarke: Versalhöhe = Kopfhöhe des Paddels an der hohen Kante (Oberkante rechts), Grundlinie = Unterkante des Kopfes. */
const GAP = 12;
const CAP = MARK.headBottom - MARK.headTopRight;
const word = wordmarkPath(FONT, {
  capHeight: CAP,
  baseline: MARK.headBottom,
  x: MARK.size + GAP - MARK.headLeft,
  tracking: -0.02,
});
export const LOGO_W = Math.ceil(word.right - MARK.headLeft + 1);

export function svg(width: number, height: number, body: string, title = 'Bidrix'): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(width)} ${String(height)}" ` +
    `role="img" aria-label="${title}"><title>${title}</title>${body}</svg>`
  );
}

/** Logo: Bildmarke links (Raster-Rand links abgeschnitten), Wortmarke rechts. */
export function logo(mark: string, text: string): string {
  return svg(
    LOGO_W,
    MARK.size,
    `<g transform="translate(${String(-MARK.headLeft)} 0)">${markGroup(mark)}</g>` +
      `<path fill="${text}" d="${word.d}" transform="translate(${String(-MARK.headLeft)} 0)"/>`,
  );
}

/**
 * App-Icon: weiße Marke auf orangefarbener Kachel. `radius` 0 für Apple-Touch (iOS rundet selbst).
 * `small` nutzt die Kleinvariante (Favicon ≤ 16 px).
 */
export function tile(radius: number, opts: { small?: boolean; inset?: number } = {}): string {
  const s = MARK.size;
  const scale = opts.inset ?? (opts.small ? 0.84 : 0.7);
  const offset = (s - s * scale) / 2;
  return svg(
    s,
    s,
    `<rect width="${String(s)}" height="${String(s)}" rx="${String(radius)}" fill="${COLORS.orange}"/>` +
      `<g transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)}) scale(${String(scale)})">` +
      `${markGroup(COLORS.white, { small: opts.small })}</g>`,
  );
}

/** Vorschaubild für Links: orangefarbene Fläche, Logo in Tinte, Claim darunter. */
export function preview(W: number, H: number): string {
  const CLAIM_CAP = Math.round(H * 0.06);
  const CLAIM_GAP = Math.round(H * 0.09);
  const scale = (W * 0.52) / LOGO_W;
  const logoW = LOGO_W * scale;
  const x = (W - logoW) / 2;
  const claim = wordmarkPath(FONT_CLAIM, {
    capHeight: CLAIM_CAP,
    baseline: 0,
    x: 0,
    text: 'Wer bietet mehr?',
    tracking: 0,
  });
  const logoH = MARK.size * scale;
  const block = logoH + CLAIM_GAP + CLAIM_CAP;
  const y = (H - block) / 2;
  const cx = (W - claim.right) / 2;
  return svg(
    W,
    H,
    `<rect width="${String(W)}" height="${String(H)}" fill="${COLORS.orange}"/>` +
      `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(4)}) translate(${String(-MARK.headLeft)} 0)">` +
      `${markGroup(COLORS.ink)}<path fill="${COLORS.ink}" d="${word.d}"/></g>` +
      `<g transform="translate(${cx.toFixed(1)} ${(y + logoH + CLAIM_GAP + CLAIM_CAP).toFixed(1)})"><path fill="${COLORS.ink}" d="${claim.d}"/></g>`,
    'Bidrix – Wer bietet mehr?',
  );
}

export async function renderPng(svgText: string, w: number, h = w): Promise<Buffer> {
  return sharp(Buffer.from(svgText), { density: 384 }).resize(w, h).png({ compressionLevel: 9 }).toBuffer();
}

/** Dateien, die die Web-App unter /brand/ ausliefert. */
export const WEB_FILES = [
  'logo-light.svg',
  'logo-dark.svg',
  'logo-mono.svg',
  'logo-on-brand.svg',
  'icon.svg',
  'favicon.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'og-image.png',
  'social-preview.png',
] as const;

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(WEB, { recursive: true });
  const files: Record<string, string> = {
    'logo.svg': logo(COLORS.orange, COLORS.ink),
    'logo-light.svg': logo(COLORS.orange, COLORS.ink),
    'logo-dark.svg': logo(COLORS.orangeOnDark, COLORS.paper),
    'logo-mono.svg': logo(COLORS.black, COLORS.black),
    'logo-on-brand.svg': logo(COLORS.ink, COLORS.ink),
    'icon.svg': tile(14),
    'favicon.svg': tile(12, { small: true }),
  };
  for (const [name, content] of Object.entries(files)) writeFileSync(OUT + name, content);
  const pngs: [string, string, number, number?][] = [
    ['apple-touch-icon.png', tile(0), 180],
    ['icon-192.png', tile(14), 192],
    ['icon-512.png', tile(14), 512],
    ['og-image.png', preview(1200, 630), 1200, 630],
    ['social-preview.png', preview(1280, 640), 1280, 640],
  ];
  for (const [name, content, w, h] of pngs) writeFileSync(OUT + name, await renderPng(content, w, h));
  const ico = await Promise.all([
    renderPng(tile(12, { small: true }), 16),
    renderPng(tile(12), 32),
    renderPng(tile(12), 48),
  ]);
  writeFileSync(OUT + 'favicon.ico', await pngToIco(ico));
  for (const f of WEB_FILES) copyFileSync(OUT + f, WEB + f);
  process.stdout.write(`brand assets written (logo ${String(LOGO_W)}×${String(MARK.size)})\n`);
}

if (import.meta.main) await main();
