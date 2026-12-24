import { beforeAll, expect, test } from 'bun:test';
import { buildModel } from '../src/geometry/build';
import { initKernel, scoped } from '../src/geometry/kernel';
import { textToPolygons } from '../src/geometry/outline';
import { bounds, prepareText } from '../src/geometry/region';
import { DEFAULTS, type Assets, type LettersParams, type TextParams } from '../src/geometry/types';
import { largestPieceTop, loadTestFont, volume, volumeInside } from './helpers';

let pacifico: Assets;
let roboto: Assets;

beforeAll(async () => {
  await initKernel();
  pacifico = { font: await loadTestFont('pacifico'), svg: null };
  roboto = { font: await loadTestFont('roboto'), svg: null };
});

const letters = (over: Partial<LettersParams>): LettersParams => ({ ...DEFAULTS.letters, ...over });
const txt = (text: string): TextParams => ({ ...DEFAULTS.text, text });

test('joined script word is one piece', () => {
  const r = buildModel(letters({ text: txt('Noel'), ring: 'none' }), pacifico);
  expect(r.pieces).toBe(1);
  expect(r.size.z).toBeCloseTo(3, 2);
  expect(r.warnings).toEqual([]);
});

test('i-dot is a loose piece without backing', () => {
  const r = buildModel(letters({ text: txt('Mimi') }), pacifico);
  expect(r.pieces).toBe(3);
  expect(r.loose).not.toBeNull();
  expect(r.warnings.map((w) => w.code)).toEqual(['loose-pieces']);
  expect(r.warnings[0].message).toMatch(/backing/i);
  expect(r.warnings[0].message).toMatch(/thicken/i);
});

test('backing makes it one piece', () => {
  const r = buildModel(letters({ text: txt('Mimi'), backing: true }), pacifico);
  expect(r.pieces).toBe(1);
  expect(r.loose).toBeNull();
  expect(r.warnings).toEqual([]);
});

test('backing is a thin layer grown around the letters', () => {
  const base = letters({ text: txt('Noel'), ring: 'none' });
  const bare = buildModel(base, pacifico);
  const thin = buildModel({ ...base, backing: true }, pacifico);
  const thick = buildModel({ ...base, backing: true, backingThickness: 2 }, pacifico);
  expect(thin.size.x - bare.size.x).toBeCloseTo(3, 1);
  expect(thin.size.y - bare.size.y).toBeCloseTo(3, 1);
  expect(thin.size.z).toBeCloseTo(3, 2);
  const oneMillimetre = volume(thin.solid!) - volume(bare.solid!);
  expect(oneMillimetre).toBeGreaterThan(0);
  expect(volume(thick.solid!) - volume(bare.solid!)).toBeCloseTo(2 * oneMillimetre, 1);
});

test.each([3, 4])('a backing of %p mm that buries 3 mm letters is reported', (backingThickness) => {
  const p = letters({ text: txt('Noel'), backing: true, backingThickness });
  const r = buildModel(p, pacifico);
  expect(r.warnings.map((w) => w.code)).toEqual(['backing-too-thick']);
  expect(r.warnings[0].message).toMatch(/thinner backing or thicker letters/i);
  expect(buildModel({ ...p, backing: false }, pacifico).warnings).toEqual([]);
  expect(buildModel({ ...p, backingThickness: 2.9 }, pacifico).warnings).toEqual([]);
});

test('loose pieces with the backing on suggest a wider backing', () => {
  const r = buildModel(letters({ text: txt('Tante Lou'), backing: true }), roboto);
  expect(r.warnings.map((w) => w.code)).toEqual(['loose-pieces']);
  expect(r.warnings[0].message).not.toMatch(/turn on/i);
  expect(r.warnings[0].message).toMatch(/wider backing/i);
  expect(r.warnings[0].message).toMatch(/thicken/i);
});

test('two words: loose without backing, one piece with backing', () => {
  const bare = buildModel(letters({ text: txt('Tante Lou') }), pacifico);
  expect(bare.pieces).toBeGreaterThan(1);
  expect(bare.warnings.map((w) => w.code)).toContain('loose-pieces');
  expect(buildModel(letters({ text: txt('Tante Lou'), backing: true }), pacifico).pieces).toBe(1);
  expect(buildModel(letters({ text: txt('Tante Lou'), backing: true, backingGrow: 3 }), pacifico).pieces).toBe(1);
});

test('ring adds width on the left and keeps one piece', () => {
  const a = buildModel(letters({ text: txt('Noel'), ring: 'none' }), pacifico);
  const b = buildModel(letters({ text: txt('Noel'), ring: 'left' }), pacifico);
  expect(b.size.x).toBeGreaterThan(a.size.x + 3);
  expect(b.pieces).toBe(1);
});

test('ring on top adds height only and keeps one piece', () => {
  const a = buildModel(letters({ text: txt('anna'), ring: 'none' }), pacifico);
  const b = buildModel(letters({ text: txt('anna'), ring: 'top' }), pacifico);
  expect(b.size.x).toBeCloseTo(a.size.x, 2);
  expect(b.size.y).toBeGreaterThan(a.size.y + 3);
  expect(b.pieces).toBe(1);
});

test.each(['Noel', 'Bo Al', 'Jo Li', 'Tante Lou', 'lil'])('a top ring sits entirely above the word: %s', (word) => {
  const p = letters({ text: txt(word), ring: 'top' });
  const bare = buildModel({ ...p, ring: 'none' }, pacifico);
  const ringed = buildModel(p, pacifico);
  expect(ringed.size.y - bare.size.y).toBeGreaterThanOrEqual(p.holeDiameter + p.ringWall - 0.1);
});

test('a top ring is joined to a short middle letter', () => {
  const r = buildModel(letters({ text: txt('Noel'), ring: 'top' }), pacifico);
  expect(r.pieces).toBe(1);
  expect(r.warnings).toEqual([]);
});

test.each(['Lina', 'Nils', 'mim'])('a top ring over an i-dot is joined to the name, not only to the dot: %s', (word) => {
  const r = buildModel(letters({ text: txt(word), ring: 'top' }), pacifico);
  expect(largestPieceTop(r.solid!)).toBeCloseTo(r.size.y / 2, 3);
});

test('a top ring over a gap between words is reported loose', () => {
  const r = buildModel(letters({ text: txt('H H'), ring: 'top' }), roboto);
  expect(r.pieces).toBe(3);
  expect(r.warnings.map((w) => w.code)).toEqual(['loose-pieces']);
});

test.each(['Noel', 'Lou', 'Anna', 'sam', 'jo'].flatMap((word) => (['left', 'top'] as const).map((ring) => [word, ring] as const)))(
  'the ring touches the letters whatever their shape: %s, %s',
  (word, ring) => {
    const bare = buildModel(letters({ text: txt(word), ring: 'none' }), pacifico);
    const ringed = buildModel(letters({ text: txt(word), ring }), pacifico);
    expect(bare.pieces).toBeGreaterThan(0);
    expect(ringed.pieces).toBeGreaterThan(0);
    expect(ringed.pieces).toBeLessThanOrEqual(bare.pieces);
  },
);

test.each([false, true])('the left ring hole goes through everything, backing %p', (backing) => {
  const p = letters({ text: txt('Noel'), backing });
  const r = buildModel(p, pacifico);
  const middle = scoped((own) => {
    const { polygons } = textToPolygons(pacifico.font!, 'Noel', p.text.capHeight);
    const { min, max } = bounds(own(prepareText(polygons, p.text)));
    return (min[1] + max[1]) / 2;
  });
  const x = -r.size.x / 2 + (backing ? p.backingGrow : 0) + p.ringWall + p.holeDiameter / 2;
  const y = p.text.capHeight / 2 - middle;
  expect(volumeInside(r.solid!, x, y, p.holeDiameter * 0.95, 100)).toBeCloseTo(0, 6);

  const wallMiddle = volumeInside(r.solid!, x - (p.holeDiameter + p.ringWall) / 2, y, 0.6, 100);
  expect(wallMiddle).toBeGreaterThan(Math.PI * 0.3 ** 2 * p.thickness * 0.9);
});

test.each([false, true])('the top ring hole goes through everything, backing %p', (backing) => {
  const p = letters({ text: txt('Noel'), ring: 'top', backing });
  const r = buildModel(p, pacifico);
  const y = r.size.y / 2 - (backing ? p.backingGrow : 0) - p.ringWall - p.holeDiameter / 2;
  expect(volumeInside(r.solid!, 0, y, p.holeDiameter * 0.95, 100)).toBeCloseTo(0, 6);

  const wallMiddle = volumeInside(r.solid!, 0, y + (p.holeDiameter + p.ringWall) / 2, 0.6, 100);
  expect(wallMiddle).toBeGreaterThan(Math.PI * 0.3 ** 2 * p.thickness * 0.9);
});

test('a ring nudged away from the letters is reported loose', () => {
  const r = buildModel(letters({ text: txt('Noel'), ringDy: 40 }), pacifico);
  expect(r.pieces).toBe(2);
  expect(r.warnings.map((w) => w.code)).toEqual(['loose-pieces']);
});

test('unjoined sans letters are reported loose', () => {
  expect(buildModel(letters({ text: txt('Noel'), ring: 'none' }), roboto).pieces).toBe(4);
  expect(buildModel(letters({ text: txt('Noel') }), roboto).pieces).toBe(4);
});

test('strokes thinner than the nozzle are flagged', () => {
  const r = buildModel(letters({ text: { ...txt('Noel'), nozzle: 3 } }), pacifico);
  expect(r.warnings.map((w) => w.code)).toEqual(['thin-features']);
});

test.each(['', '  '])('empty text %p', (text) => {
  const r = buildModel(letters({ text: txt(text), backing: true }), pacifico);
  expect(r.solid).toBeNull();
  expect(r.warnings.map((w) => w.code)).toEqual(['empty']);
});

test.each([0, -5, NaN, Infinity, 1e6])('nonsense number %p never throws', (v) => {
  for (const ring of ['left', 'top'] as const) {
    const p = letters({
      ring, thickness: v, holeDiameter: v, ringWall: v, ringDy: v, backing: true, backingGrow: v, backingThickness: v,
      text: { text: 'Noel', capHeight: v, fillGaps: v, thicken: v, nozzle: v },
    });
    expect(() => buildModel(p, pacifico)).not.toThrow();
  }
});
