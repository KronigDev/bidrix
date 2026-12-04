import { readFileSync } from 'node:fs';
import opentype from 'opentype.js';

/**
 * Bildmarke im 64er-Raster: drei Strahlen über drei Listenbalken; der lange Arm des Häkchens geht in den unteren
 * Balken über. Alles als Strich mit runden Enden – skaliert vom Favicon bis zur Bühne.
 */
export const MARK = {
  size: 64,
  barStroke: 8,
  rayStroke: 4.5,
  /** Oberkante des oberen Balkens bis Unterkante des unteren Balkens (ohne Häkchen-Unterlänge). */
  blockTop: 21 - 4,
  blockBottom: 45 + 4,
} as const;

export interface MarkPaths {
  bars: string[];
  check: string;
  rays: string[];
}

export function markPaths(): MarkPaths {
  return {
    bars: ['M10.5 21H53.5', 'M10.5 33H44.5'],
    // Häkchen: kurzer Abstrich, langer Aufstrich, der als unterer Balken nach rechts weiterläuft.
    check: 'M9.5 44.5L15.5 50.5L25 41.5H53.5',
    rays: ['M32 3.5V10.5', 'M20.6 6.3L23.9 12.4', 'M43.4 6.3L40.1 12.4'],
  };
}

/** Bildmarke als SVG-Fragment (ohne <svg>), Strichfarbe `color`. */
export function markGroup(color: string, rayColor = color, opts: { small?: boolean } = {}): string {
  const p = markPaths();
  if (opts.small) {
    // Kleinstgröße (≤ 16 px): ohne Strahlen, kräftigere Balken – sonst verschwimmt die Marke.
    const d = [...p.bars, p.check].map((x) => `<path d="${x}"/>`).join('');
    return `<g fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -6)">${d}</g>`;
  }
  const bars = [...p.bars, p.check].map((d) => `<path d="${d}"/>`).join('');
  const rays = p.rays.map((d) => `<path d="${d}"/>`).join('');
  return (
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<g stroke="${color}" stroke-width="${String(MARK.barStroke)}">${bars}</g>` +
    `<g stroke="${rayColor}" stroke-width="${String(MARK.rayStroke)}">${rays}</g></g>`
  );
}

/** Wortmarke „Bidrix“ als Pfad, Grundlinie bei y=baseline, Versalhöhe = capHeight. */
export function wordmarkPath(
  fontFile: string,
  opts: { capHeight: number; baseline: number; x: number; tracking?: number; text?: string },
): { d: string; width: number } {
  const buf = readFileSync(fontFile);
  const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const capUnits = font.tables.os2?.sCapHeight ?? font.unitsPerEm * 0.7;
  const fontSize = (opts.capHeight / capUnits) * font.unitsPerEm;
  const text = opts.text ?? 'Bidrix';
  const tracking = (opts.tracking ?? 0) * fontSize;
  let x = opts.x;
  const parts: string[] = [];
  const glyphs = font.stringToGlyphs(text);
  glyphs.forEach((g, i) => {
    parts.push(g.getPath(x, opts.baseline, fontSize).toPathData(2));
    const next = glyphs[i + 1];
    const kern = next ? font.getKerningValue(g, next) : 0;
    x += ((g.advanceWidth ?? 0) + kern) * (fontSize / font.unitsPerEm) + (next ? tracking : 0);
  });
  return { d: parts.join(''), width: x - opts.x };
}
