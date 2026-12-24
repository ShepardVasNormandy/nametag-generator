import { beforeAll, expect, test } from 'bun:test';
import { initKernel } from '../src/geometry/kernel';
import { bounds, closeGaps, countPieces, disc, grow, hasThinFeatures, prepareText, roundedRect, toRegion } from '../src/geometry/region';
import { textToPolygons } from '../src/geometry/outline';
import { DEFAULTS, type Vec2 } from '../src/geometry/types';
import { loadTestFont } from './helpers';

beforeAll(initKernel);

const sq = (x: number, y: number, s: number): Vec2[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

test('opposite winding still fills', () => {
  expect(toRegion([sq(0, 0, 10).reverse()]).area()).toBeCloseTo(100, 3);
});

test('closeGaps bridges a 0.2 gap but not a 1.0 gap', () => {
  expect(countPieces(closeGaps(toRegion([sq(0, 0, 5), sq(5.2, 0, 5)]), 0.3))).toBe(1);
  expect(countPieces(closeGaps(toRegion([sq(0, 0, 5), sq(6, 0, 5)]), 0.3))).toBe(2);
});

test('closeGaps keeps the outer size', () => {
  const b = bounds(closeGaps(toRegion([sq(0, 0, 5), sq(5.2, 0, 5)]), 0.3));
  expect(b.max[0] - b.min[0]).toBeCloseTo(10.2, 3);
  expect(b.max[1] - b.min[1]).toBeCloseTo(5, 3);
});

test('grow expands every side and rounds the corners', () => {
  const grown = grow(toRegion([sq(0, 0, 10)]), 1);
  const b = bounds(grown);
  expect(b.min[0]).toBeCloseTo(-1, 3);
  expect(b.max[1]).toBeCloseTo(11, 3);
  expect(grown.area()).toBeCloseTo(140 + Math.PI, 0);
  expect(grown.area()).toBeLessThan(144);
});

test('growing thousands of small shapes merges them fast', () => {
  const dots = toRegion(Array.from({ length: 10_000 }, (_, i) => sq((i % 100) * 0.05, Math.floor(i / 100) * 0.05, 0.04)));
  const start = performance.now();
  const grown = grow(dots, 3);
  expect(performance.now() - start).toBeLessThan(2_000);
  const { min, max } = bounds(grown);
  expect(min[0]).toBeCloseTo(-3, 1);
  expect(max[1]).toBeCloseTo(7.99, 1);
  expect(grown.numContour()).toBe(1);
});

test('identity operations return a region independent of the input', () => {
  for (const identity of [grow, closeGaps]) {
    const input = toRegion([sq(0, 0, 10)]);
    const output = identity(input, 0);
    input.delete();
    expect(output.area()).toBeCloseTo(100, 3);
  }
});

test('prepareText closes gaps then thickens', () => {
  const region = prepareText([sq(0, 0, 5), sq(5.2, 0, 5)], { text: '', capHeight: 12, fillGaps: 0.3, thicken: 0.5, nozzle: 0.4 });
  const b = bounds(region);
  expect(countPieces(region)).toBe(1);
  expect(b.min[0]).toBeCloseTo(-0.5, 3);
  expect(b.max[0]).toBeCloseTo(10.7, 3);
});

test('thin bridge is flagged', () => {
  const bridge: Vec2[] = [[5, 2.4], [8, 2.4], [8, 2.6], [5, 2.6]];
  expect(hasThinFeatures(toRegion([sq(0, 0, 5), bridge, sq(8, 0, 5)]), 0.4)).toBe(true);
  expect(hasThinFeatures(toRegion([sq(0, 0, 5)]), 0.4)).toBe(false);
});

test('a region that vanishes when shrunk is thin', () => {
  expect(hasThinFeatures(toRegion([sq(0, 0, 0.3)]), 0.4)).toBe(true);
});

test('a thin stroke that vanishes without splitting the region is thin', () => {
  const stroke: Vec2[] = [[5, 2.4], [12, 2.4], [12, 2.6], [5, 2.6]];
  expect(hasThinFeatures(toRegion([sq(0, 0, 5), stroke]), 0.4)).toBe(true);
});

test('a split is not hidden by another piece vanishing', () => {
  const bridge: Vec2[] = [[5, 2.4], [8, 2.4], [8, 2.6], [5, 2.6]];
  expect(hasThinFeatures(toRegion([sq(0, 0, 5), bridge, sq(8, 0, 5), sq(20, 0, 0.3)]), 0.4)).toBe(true);
});

test('an empty region is not thin', () => {
  expect(hasThinFeatures(toRegion([]), 0.4)).toBe(false);
});

test.each(['Noel', 'William', 'Anna', 'Max', 'Kevin'])('ordinary 12 mm sans text is not thin: %s', async (name) => {
  const { polygons } = textToPolygons(await loadTestFont('roboto'), name, 12);
  expect(hasThinFeatures(prepareText(polygons, DEFAULTS.text), 0.4)).toBe(false);
});

test('roundedRect size and clamped radius', () => {
  const b = bounds(roundedRect(40, 10, 99));
  expect(b.max[0] - b.min[0]).toBeCloseTo(40, 2);
  expect(b.max[1] - b.min[1]).toBeCloseTo(10, 2);
});

test('roundedRect is centred and square-cornered at radius 0', () => {
  const rect = roundedRect(40, 10, 0);
  expect(bounds(rect).min[0]).toBeCloseTo(-20, 3);
  expect(bounds(rect).min[1]).toBeCloseTo(-5, 3);
  expect(rect.area()).toBeCloseTo(400, 3);
});

test('disc stays within 0.05 mm of a true circle', () => {
  for (const d of [0.5, 4, 40, 200]) {
    const [points] = disc(d).toPolygons();
    const sagittas = points.map((p, i) => {
      const q = points[(i + 1) % points.length];
      return d / 2 - Math.hypot((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    });
    expect(Math.max(...sagittas)).toBeLessThanOrEqual(0.05);
  }
});
