import type { Font } from 'opentype.js';
import type { Polygons, Vec2 } from './types';

const DEFAULT_TOLERANCE = 0.05;

function unitsPerCapHeight(font: Font): number {
  const declared = font.tables.os2?.sCapHeight;
  if (declared > 0) return declared;
  const box = font.charToGlyph('H').getBoundingBox();
  return box.y2 - box.y1 || font.unitsPerEm * 0.7;
}

const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const bend = (a: Vec2, b: Vec2, c: Vec2) => Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]);

function flattenCubic(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, tolerance: number, out: Vec2[]): void {
  const maxChordError = 0.75 * Math.max(bend(p0, p1, p2), bend(p1, p2, p3));
  if (maxChordError > tolerance) {
    const a = mid(p0, p1);
    const b = mid(p1, p2);
    const c = mid(p2, p3);
    const ab = mid(a, b);
    const bc = mid(b, c);
    const split = mid(ab, bc);
    flattenCubic(p0, a, ab, split, tolerance, out);
    flattenCubic(split, bc, c, p3, tolerance, out);
  } else {
    out.push(p3);
  }
}

function cleanContour(points: Vec2[]): Vec2[] {
  const distinct = points.filter((p, i) => {
    const previous = points[(i || points.length) - 1];
    return p[0] !== previous[0] || p[1] !== previous[1];
  });
  return distinct.length >= 3 ? distinct : [];
}

export function missingCharacters(font: Font, text: string): string[] {
  return [...new Set(text)].filter((ch) => font.charToGlyph(ch).index === 0);
}

export function textToPolygons(
  font: Font,
  text: string,
  capHeight: number,
  tolerance = DEFAULT_TOLERANCE,
): { polygons: Polygons; missing: string[] } {
  const composed = text.normalize('NFC');
  const missing = missingCharacters(font, composed);
  const printable = [...composed].filter((ch) => !missing.includes(ch)).join('');

  const fontSize = (capHeight / unitsPerCapHeight(font)) * font.unitsPerEm;
  const contours: Polygons = [];
  let contour: Vec2[] = [];
  let from: Vec2 = [0, 0];

  for (const command of font.getPath(printable, 0, 0, fontSize, { kerning: true }).commands) {
    if (command.type === 'Z') continue;
    const to: Vec2 = [command.x, -command.y];
    if (command.type === 'M') {
      contour = [to];
      contours.push(contour);
    } else if (command.type === 'L') {
      contour.push(to);
    } else if (command.type === 'Q') {
      const control: Vec2 = [command.x1, -command.y1];
      flattenCubic(from, lerp(from, control, 2 / 3), lerp(to, control, 2 / 3), to, tolerance, contour);
    } else {
      flattenCubic(from, [command.x1, -command.y1], [command.x2, -command.y2], to, tolerance, contour);
    }
    from = to;
  }

  return { polygons: contours.map(cleanContour).filter((c) => c.length > 0), missing };
}
