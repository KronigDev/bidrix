import { readFileSync } from 'node:fs';
import opentype, { type Path } from 'opentype.js';

/**
 * Bildmarke „Gebotspaddel“ im 64er-Raster: eine hochgehaltene Bieterkarte, deren Oberkante nach rechts ansteigt
 * (das Gebot steigt). Ein ausgesparter Winkel nach oben sitzt genau über dem Griff: Griff und Winkel lesen sich
 * zusammen als Pfeil – das Gebot wird hochgehalten und erhöht. Reine Flächen, keine Striche – skaliert vom Favicon
 * bis zur Bühne. Alle Maße in Rastereinheiten.
 */
export const MARK = {
  size: 64,
  /** Kopf der Karte: links unten / rechts oben. */
  headLeft: 8,
  headRight: 56,
  /** Oberkante links (niedriger) und rechts (höher): Anstieg 10 auf 48 Einheiten. */
  headTopLeft: 16,
  headTopRight: 6,
  headBottom: 42,
  headRadius: 8,
  /** Griff, mittig. */
  gripLeft: 27,
  gripRight: 37,
  gripBottom: 59,
  gripRadius: 3,
  /** Winkel (45°-Schenkel), ausgespart: Spitze, halbe Breite, Schenkelstärke. */
  caretCx: 32,
  caretTop: 17,
  caretHalf: 13,
  caretBar: 7.5,
} as const;

/** Maße einer Markenvariante (normal oder klein). */
export type MarkGeometry = { readonly [K in keyof typeof MARK]: number };

type Pt = readonly [number, number];

const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * Polygon (im Uhrzeigersinn, SVG-Koordinaten) mit gerundeten Ecken. `radii[i]` gilt für Ecke i; 0 = scharf.
 * Gerundet wird mit Kreisbögen, die tangential an beide Kanten anschließen.
 */
export function roundedPolygon(points: readonly Pt[], radii: readonly number[]): string {
  const n = points.length;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i] as Pt;
    const prev = points[(i - 1 + n) % n] as Pt;
    const next = points[(i + 1) % n] as Pt;
    const r = radii[i] ?? 0;
    if (r === 0) {
      parts.push(`${i === 0 ? 'M' : 'L'}${fmt(p[0])} ${fmt(p[1])}`);
      continue;
    }
    const v1 = [prev[0] - p[0], prev[1] - p[1]];
    const v2 = [next[0] - p[0], next[1] - p[1]];
    const l1 = Math.hypot(v1[0] ?? 0, v1[1] ?? 0);
    const l2 = Math.hypot(v2[0] ?? 0, v2[1] ?? 0);
    const u1 = [(v1[0] ?? 0) / l1, (v1[1] ?? 0) / l1];
    const u2 = [(v2[0] ?? 0) / l2, (v2[1] ?? 0) / l2];
    const angle = Math.acos(
      Math.max(-1, Math.min(1, (u1[0] ?? 0) * (u2[0] ?? 0) + (u1[1] ?? 0) * (u2[1] ?? 0))),
    );
    const t = r / Math.tan(angle / 2);
    const a = [p[0] + (u1[0] ?? 0) * t, p[1] + (u1[1] ?? 0) * t];
    const b = [p[0] + (u2[0] ?? 0) * t, p[1] + (u2[1] ?? 0) * t];
    // Kreuzprodukt > 0: Rechtskurve im Bildschirm-Koordinatensystem → konvexe Ecke, Bogen im Uhrzeigersinn.
    const cross = (u1[0] ?? 0) * (u2[1] ?? 0) - (u1[1] ?? 0) * (u2[0] ?? 0);
    const sweep = cross < 0 ? 1 : 0;
    parts.push(`${i === 0 ? 'M' : 'L'}${fmt(a[0] ?? 0)} ${fmt(a[1] ?? 0)}`);
    parts.push(`A${fmt(r)} ${fmt(r)} 0 0 ${String(sweep)} ${fmt(b[0] ?? 0)} ${fmt(b[1] ?? 0)}`);
  }
  return `${parts.join('')}Z`;
}

/** Umriss des Paddels (Kopf + Griff) als ein Pfad. */
export function paddleOutline(m: MarkGeometry = MARK): string {
  const pts: Pt[] = [
    [m.headLeft, m.headTopLeft],
    [m.headRight, m.headTopRight],
    [m.headRight, m.headBottom],
    [m.gripRight, m.headBottom],
    [m.gripRight, m.gripBottom],
    [m.gripLeft, m.gripBottom],
    [m.gripLeft, m.headBottom],
    [m.headLeft, m.headBottom],
  ];
  const R = m.headRadius;
  return roundedPolygon(pts, [R, R, R, 0, m.gripRadius, m.gripRadius, 0, R]);
}

/** Ausgesparter Winkel nach oben: 45°-Schenkel mit rechtwinklig abgeschnittenen Enden. */
export function caretCut(cx: number, top: number, half: number, bar: number): string {
  const k = bar / Math.SQRT2;
  const pts: Pt[] = [
    [cx, top],
    [cx + half, top + half],
    [cx + half - k, top + half + k],
    [cx, top + 2 * k],
    [cx - half + k, top + half + k],
    [cx - half, top + half],
  ];
  return `M${pts.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}Z`;
}

const markD = (m: MarkGeometry): string =>
  paddleOutline(m) + caretCut(m.caretCx, m.caretTop, m.caretHalf, m.caretBar);

/** Vollständige Bildmarke als ein Pfad-`d` (Paddel mit ausgespartem Winkel). */
export function markPath(): string {
  return markD(MARK);
}

/**
 * Kleinvariante (≤ 16 px): breiterer Kopf, kräftigerer Winkel und breiterer Griff; die Marke füllt die Fläche fast
 * ganz aus, damit Paddel und Winkel auf wenigen Pixeln stehen bleiben.
 */
export const SMALL_MARK = {
  ...MARK,
  headLeft: 4,
  headRight: 60,
  headTopLeft: 14,
  headTopRight: 4,
  headBottom: 46,
  headRadius: 8,
  gripLeft: 25,
  gripRight: 39,
  gripBottom: 61,
  gripRadius: 2,
  caretCx: 32,
  caretTop: 16,
  caretHalf: 15,
  caretBar: 9.5,
} as const;

export function smallMarkPath(): string {
  return markD(SMALL_MARK);
}

/** Bildmarke als SVG-Fragment (ohne <svg>) in Farbe `color`. */
export function markGroup(color: string, opts: { small?: boolean } = {}): string {
  return `<path fill="${color}" fill-rule="evenodd" d="${opts.small ? smallMarkPath() : markPath()}"/>`;
}

/**
 * Eigene Serialisierung der Glyphenpfade (2 Nachkommastellen): `Path.toPathData` von opentype.js erzeugt bei
 * manchen Koordinaten `NaN`, was den Rest des Pfades unsichtbar macht.
 */
function pathData(path: Path, box: { right: number }): string {
  const n = (v: number | undefined): string => {
    if (v === undefined || !Number.isFinite(v)) throw new Error('Glyphenpfad mit ungültiger Koordinate');
    return fmt(v);
  };
  const x = (v: number | undefined): string => {
    box.right = Math.max(box.right, v ?? 0);
    return n(v);
  };
  return path.commands
    .map((c) => {
      switch (c.type) {
        case 'M':
        case 'L':
          return `${c.type}${x(c.x)} ${n(c.y)}`;
        case 'Q':
          return `Q${x(c.x1)} ${n(c.y1)} ${x(c.x)} ${n(c.y)}`;
        case 'C':
          return `C${x(c.x1)} ${n(c.y1)} ${x(c.x2)} ${n(c.y2)} ${x(c.x)} ${n(c.y)}`;
        default:
          return 'Z';
      }
    })
    .join('');
}

/**
 * Wortmarke als Pfad, Grundlinie bei y=baseline, Versalhöhe = capHeight. `width` = Vorschubbreite,
 * `right` = tatsächlich gezeichnete rechte Kante. Zeichen einzeln (ohne GSUB-Ersetzungen). */
export function wordmarkPath(
  fontFile: string,
  opts: { capHeight: number; baseline: number; x: number; tracking?: number; text?: string },
): { d: string; width: number; right: number } {
  const buf = readFileSync(fontFile);
  const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const capUnits = font.tables.os2?.sCapHeight ?? font.unitsPerEm * 0.7;
  const fontSize = (opts.capHeight / capUnits) * font.unitsPerEm;
  const text = opts.text ?? 'Bidrix';
  const tracking = (opts.tracking ?? 0) * fontSize;
  let x = opts.x;
  const parts: string[] = [];
  const box = { right: opts.x };
  const glyphs = Array.from(text, (ch) => font.charToGlyph(ch));
  glyphs.forEach((g, i) => {
    parts.push(pathData(g.getPath(x, opts.baseline, fontSize), box));
    const next = glyphs[i + 1];
    const kern = next ? font.getKerningValue(g, next) : 0;
    x += ((g.advanceWidth ?? 0) + kern) * (fontSize / font.unitsPerEm) + (next ? tracking : 0);
  });
  return { d: parts.join(''), width: x - opts.x, right: box.right };
}
