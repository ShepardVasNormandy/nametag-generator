import { beforeAll, expect, test } from 'bun:test';
import { buildModel, clampParams } from '../src/geometry/build';
import { initKernel } from '../src/geometry/kernel';
import { DEFAULTS, type Assets, type MeshData, type PlateParams } from '../src/geometry/types';
import { loadTestFont, volume, volumeInside } from './helpers';

let assets: Assets;

beforeAll(async () => {
  await initKernel();
  assets = { font: await loadTestFont('roboto'), svg: null };
});

const plate = (over: Partial<PlateParams>): PlateParams => ({ ...DEFAULTS.plate, ...over });
const withText = (text: string): PlateParams => plate({ text: { ...DEFAULTS.text, text } });

function range({ positions }: MeshData, axis: 0 | 1 | 2): [number, number] {
  const values = positions.filter((_, i) => i % 3 === axis);
  return [Math.min(...values), Math.max(...values)];
}

test('default plate is one solid of the right height', () => {
  const r = buildModel(plate({}), assets);
  expect(r.pieces).toBe(1);
  expect(r.loose).toBeNull();
  expect(r.size.z).toBeCloseTo(3, 2);
  expect(r.warnings).toEqual([]);
});

test('plate height tracks capital height and padding', () => {
  const r = buildModel(plate({ hole: 'none', padding: 4 }), assets);
  expect(r.size.y).toBeGreaterThan(12 + 8 - 0.1);
});

test('frame adds its width on each side', () => {
  const a = buildModel(plate({ hole: 'none' }), assets);
  const b = buildModel(plate({ hole: 'none', frame: true, frameWidth: 1.2 }), assets);
  expect(b.size.x - a.size.x).toBeCloseTo(2.4, 1);
  expect(b.size.y - a.size.y).toBeCloseTo(2.4, 1);
});

test('frame is raised to the height of the text', () => {
  const flat = buildModel(plate({ hole: 'none', radius: 0 }), assets);
  const framed = buildModel(plate({ hole: 'none', radius: 0, frame: true, frameWidth: 1.2 }), assets);
  const { thickness, raise } = DEFAULTS.plate;
  const outer = framed.size.x * framed.size.y;
  const inner = flat.size.x * flat.size.y;
  const added = volume(framed.solid!) - volume(flat.solid!);
  expect(Math.abs(added - (outer - inner) * (thickness + raise))).toBeLessThan(1);
  expect(framed.size.z).toBeCloseTo(3, 3);
});

test('hole removes material', () => {
  const { thickness, holeDiameter, padding } = DEFAULTS.plate;
  const closed = buildModel(plate({ hole: 'none' }), assets);
  const holed = buildModel(plate({ hole: 'left' }), assets);
  expect(holed.size.x - closed.size.x).toBeCloseTo(holeDiameter + padding, 2);
  expect(holed.size.y).toBeCloseTo(closed.size.y, 2);

  const solidPlateOfSameSize = volume(closed.solid!) + (holed.size.x - closed.size.x) * closed.size.y * thickness;
  const removed = solidPlateOfSameSize - volume(holed.solid!);
  const cylinder = Math.PI * (holeDiameter / 2) ** 2 * thickness;
  expect(removed).toBeGreaterThan(cylinder * 0.95);
  expect(removed).toBeLessThan(cylinder * 1.01);
});

test('a top hole grows the plate in height only', () => {
  const closed = buildModel(plate({ hole: 'none' }), assets);
  const holed = buildModel(plate({ hole: 'top' }), assets);
  expect(holed.size.y - closed.size.y).toBeCloseTo(8, 2);
  expect(holed.size.x).toBeCloseTo(closed.size.x, 2);
  expect(holed.pieces).toBe(1);
});

test.each(['', '  '])('empty text %p', (text) => {
  const r = buildModel(withText(text), assets);
  expect(r.solid).toBeNull();
  expect(r.loose).toBeNull();
  expect(r.pieces).toBe(0);
  expect(r.size).toEqual({ x: 0, y: 0, z: 0 });
  expect(r.warnings.map((w) => w.code)).toEqual(['empty']);
});

test('no font builds nothing', () => {
  const r = buildModel(plate({}), { font: null, svg: null });
  expect(r.solid).toBeNull();
  expect(r.warnings.map((w) => w.code)).toEqual(['empty']);
});

test('strokes thinner than the nozzle are flagged', () => {
  const r = buildModel(plate({ text: { ...DEFAULTS.text, nozzle: 3 } }), assets);
  expect(r.warnings.map((w) => w.code)).toEqual(['thin-features']);
});

const smallText = (capHeight: number) => ({ ...DEFAULTS.text, text: 'Jo', capHeight });
const oversizedHoles: [string, Partial<PlateParams>][] = [
  ['top 40 mm', { text: smallText(8), padding: 2, hole: 'top', holeDiameter: 40 }],
  ['left 10 mm without padding', { text: smallText(5), padding: 0, hole: 'left', holeDiameter: 10 }],
];

test.each(oversizedHoles.flatMap(([name, over]) => [false, true].map((frame) => [name, frame, over] as const)))(
  'the plate makes room for an oversized hole: %s, frame %p',
  (_, frame, over) => {
    const p = plate({ ...over, frame });
    const r = buildModel(p, assets);
    expect(r.pieces).toBe(1);
    expect(r.warnings.map((w) => w.code)).not.toContain('loose-pieces');

    const wall = Math.max(p.padding, 1.2);
    const inset = (frame ? p.frameWidth : 0) + wall + p.holeDiameter / 2;
    const [x, y] = p.hole === 'left' ? [inset - r.size.x / 2, 0] : [0, r.size.y / 2 - inset];
    expect(volumeInside(r.solid!, x, y, p.holeDiameter * 0.95, 100)).toBeCloseTo(0, 6);

    const reach = p.holeDiameter / 2 + wall / 2;
    for (const [dx, dy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
      const probe = volumeInside(r.solid!, x + dx, y + dy, 0.6, p.thickness);
      expect(probe).toBeGreaterThan(Math.PI * 0.3 ** 2 * p.thickness * 0.9);
    }
  },
);

test('text left outside a rounded corner is reported as loose pieces', () => {
  const r = buildModel({ ...withText('.A'), hole: 'none', padding: 0, radius: 50 }, assets);
  expect(r.pieces).toBe(2);
  expect(r.warnings.map((w) => w.code)).toEqual(['loose-pieces']);
  expect(r.warnings[0].message).toMatch(/more padding or a smaller corner radius/i);
  expect(r.warnings[0].message).not.toMatch(/decoration/i);
  expect(volume(r.loose!)).toBeGreaterThan(0);
  expect(volume(r.loose!)).toBeLessThan(volume(r.solid!) / 2);
});

test.each([0, -5, NaN, Infinity, 1e6])('nonsense number %p never throws', (v) => {
  expect(() => buildModel(plate({ thickness: v, holeDiameter: v, radius: v, padding: v }), assets)).not.toThrow();
  const everywhere = plate({
    thickness: v, raise: v, holeDiameter: v, radius: v, padding: v, frame: true, frameWidth: v,
    text: { text: 'Noel', capHeight: v, fillGaps: v, thicken: v, nozzle: v },
  });
  expect(() => buildModel(everywhere, assets)).not.toThrow();
});

const hebrew = '\u{5E9}\u{5DC}\u{5D5}\u{5DD}';
const arabic = '\u{645}\u{631}\u{62D}\u{628}\u{627}';

test.each(['\u{1F384}', 'a\nb', hebrew, arabic, '\u{1F384}'.slice(0, 1), '...', '-'])('odd text %j never throws', (text) => {
  expect(() => buildModel(withText(text), assets)).not.toThrow();
});

test('model sits on Z = 0 and is centred', () => {
  const { solid, size } = buildModel(plate({}), assets);
  const [x, y, z] = ([0, 1, 2] as const).map((axis) => range(solid!, axis));
  expect(Math.abs(z[0])).toBeLessThan(1e-6);
  expect(Math.abs(x[0] + x[1])).toBeLessThan(0.01);
  expect(Math.abs(y[0] + y[1])).toBeLessThan(0.01);
  expect(x[1] - x[0]).toBeCloseTo(size.x, 3);
  expect(y[1] - y[0]).toBeCloseTo(size.y, 3);
  expect(z[1]).toBeCloseTo(size.z, 3);
});

test('clampParams applies minimums', () => {
  const low = -1;
  expect(clampParams(plate({
    thickness: low, raise: low, padding: low, radius: low, frameWidth: low, holeDiameter: low,
    text: { text: 'Noel', capHeight: low, fillGaps: low, thicken: low, nozzle: low },
  }))).toEqual(plate({
    thickness: 0.4, raise: 0.2, padding: 0, radius: 0, frameWidth: 0.4, holeDiameter: 1,
    text: { text: 'Noel', capHeight: 3, fillGaps: 0, thicken: 0, nozzle: 0.1 },
  }));
  expect(clampParams({ ...DEFAULTS.letters, ringWall: low, backingGrow: low, backingThickness: low }))
    .toEqual({ ...DEFAULTS.letters, ringWall: 0.8, backingGrow: 0.2, backingThickness: 0.2 });
  expect(clampParams({ ...DEFAULTS.standalone, width: low }).width).toBe(5);
});

test('clampParams replaces non-finite numbers with the default of the mode', () => {
  for (const v of [NaN, Infinity, -Infinity]) {
    expect(clampParams(plate({ thickness: v, textDx: v, outlineWidth: v, text: { ...DEFAULTS.text, capHeight: v } }))).toEqual(DEFAULTS.plate);
    expect(clampParams({ ...DEFAULTS.letters, thickness: v })).toEqual(DEFAULTS.letters);
    expect(clampParams({ ...DEFAULTS.standalone, width: v })).toEqual(DEFAULTS.standalone);
  }
});

test('clampParams keeps valid values and does not modify its input', () => {
  const input = plate({ thickness: NaN, padding: 7.5, textDx: -12, decoration: { place: 'left', size: 15, dx: -3, dy: 4 } });
  const output = clampParams(input);
  expect(output).toEqual({ ...input, thickness: 2 });
  expect(input.thickness).toBeNaN();
});
