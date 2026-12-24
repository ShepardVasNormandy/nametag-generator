import { expect, test } from 'bun:test';
import { textToPolygons } from '../src/geometry/outline';
import { loadTestFont } from './helpers';

test('capital height matches request', async () => {
  const { polygons } = textToPolygons(await loadTestFont('roboto'), 'H', 12);
  const ys = polygons.flat().map(p => p[1]);
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(12, 1);
  expect(Math.min(...ys)).toBeCloseTo(0, 1);
});

test('empty text gives no polygons', async () => {
  expect(textToPolygons(await loadTestFont('roboto'), '   ', 12).polygons).toEqual([]);
});

test('missing glyphs are reported and skipped', async () => {
  const r = textToPolygons(await loadTestFont('roboto'), 'A\u{1F384}B', 12);
  expect(r.missing).toEqual(['\u{1F384}']);
  expect(r.polygons.length).toBeGreaterThan(0);
});

test('curves are flattened within tolerance', async () => {
  const fine = textToPolygons(await loadTestFont('roboto'), 'O', 12, 0.01).polygons.flat().length;
  const coarse = textToPolygons(await loadTestFont('roboto'), 'O', 12, 0.5).polygons.flat().length;
  expect(fine).toBeGreaterThan(coarse);
});

test('y points up from the baseline', async () => {
  const ys = textToPolygons(await loadTestFont('roboto'), 'p', 12).polygons.flat().map(p => p[1]);
  expect(Math.min(...ys)).toBeLessThan(-1);
  expect(Math.max(...ys)).toBeGreaterThan(5);
});

test('capital height falls back to the H glyph when OS/2 has none', async () => {
  const font = await loadTestFont('roboto');
  font.tables.os2.sCapHeight = 0;
  const ys = textToPolygons(font, 'H', 12).polygons.flat().map(p => p[1]);
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(12, 1);
});

test('a decomposed accent draws the precomposed letter', async () => {
  const font = await loadTestFont('roboto');
  expect(textToPolygons(font, 'He\u{301}le\u{300}ne', 12)).toEqual(textToPolygons(font, 'Hélène', 12));
});
