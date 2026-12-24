import { beforeAll, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseFontFile } from '../src/fonts/catalog';
import { buildModel } from '../src/geometry/build';
import { initKernel } from '../src/geometry/kernel';
import { bounds, countPieces, removePointContacts, toRegion } from '../src/geometry/region';
import { parseSvg } from '../src/geometry/svg';
import { DEFAULTS, type Assets, type Params, type TextParams, type Vec2 } from '../src/geometry/types';
import { badEdges, loadTestFont, svgParser } from './helpers';

const AWESOME = fileURLToPath(new URL('../fonts/Awesome.ttf', import.meta.url));
const hasAwesome = existsSync(AWESOME);
const NAMES = ['Noel', 'Anna', 'Max', 'Kevin'];
const { plate, letters, standalone } = DEFAULTS;

const fonts: Record<string, Assets['font']> = {};

beforeAll(async () => {
  await initKernel();
  fonts.roboto = await loadTestFont('roboto');
  fonts.pacifico = await loadTestFont('pacifico');
  if (hasAwesome) fonts.awesome = parseFontFile(await Bun.file(AWESOME).arrayBuffer());
});

const txt = (text: string, over: Partial<TextParams> = {}): TextParams => ({ ...DEFAULTS.text, text, ...over });
const shape = (body: string) => parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`, svgParser).polygons;
const build = (params: Params, font: string, body?: string) =>
  buildModel(params, { font: fonts[font], svg: body ? shape(body) : null });

const samples: [string, Params][] = [
  ['framed plate', { ...plate, text: txt('Noel'), frame: true }],
  ['letters with a ring', { ...letters, text: txt('Noel'), ring: 'left' }],
  ['letters with a backing', { ...letters, text: txt('Mamie'), backing: true }],
];

test.each(samples)('every edge joins two triangles: %s', (_, params) => {
  for (const font of ['roboto', 'pacifico']) expect(badEdges(build(params, font).solid!)).toBe(0);
});

test.each(['roboto', 'pacifico'].flatMap((font) => (['none', 'left'] as const).flatMap((hole) =>
  NAMES.map((name) => [font, hole, name] as const))))(
  'a frame that touches the text shares no edge with it: %s, hole %s, %s',
  (font, hole, name) => {
    const r = build({ ...plate, text: txt(name), frame: true, padding: 0, hole }, font);
    expect(badEdges(r.solid!)).toBe(0);
    expect(r.warnings).toEqual([]);
  },
);

test.each(NAMES)('raw letter outlines share no edge: %s', (name) => {
  expect(badEdges(build({ ...letters, text: txt(name, { fillGaps: 0, thicken: 0 }) }, 'pacifico').solid!)).toBe(0);
});

test.skipIf(!hasAwesome).each(NAMES)('raw brush letter outlines share no edge: %s', (name) => {
  for (const ring of ['none', 'left', 'top'] as const) {
    const text = txt(name, { fillGaps: 0, thicken: 0 });
    expect(badEdges(build({ ...letters, text, ring }, 'awesome').solid!)).toBe(0);
  }
});

const SQUARES = '<rect width="50" height="50"/><rect x="50" y="50" width="50" height="50"/>';
const BOW_TIE = '<path d="M0 0L100 100V0L0 100Z"/>';

test.each([['corner-touching squares', SQUARES], ['bow tie', BOW_TIE]])('%s share no edge and are reported', (_, body) => {
  const alone = build({ ...standalone, ring: 'none' }, 'pacifico', body);
  expect(badEdges(alone.solid!)).toBe(0);
  expect(alone.warnings.map((w) => w.code)).toEqual(['thin-features']);

  const decoration = { place: 'right', size: 10, dx: -1, dy: 0 } as const;
  const decorated = build({ ...letters, text: txt('Noel'), decoration }, 'pacifico', body);
  expect(badEdges(decorated.solid!)).toBe(0);
  expect(decorated.warnings.map((w) => w.code)).toContain('thin-features');
  expect(badEdges(build({ ...plate, text: txt('Noel'), decoration }, 'pacifico', body).solid!)).toBe(0);
});

test('removing point contacts joins the shapes and keeps their size', () => {
  const square = (at: number): Vec2[] => [[at, at], [at + 5, at], [at + 5, at + 5], [at, at + 5]];
  const touching = toRegion([square(0), square(5)]);
  const joined = removePointContacts(touching);
  expect(countPieces(touching)).toBe(2);
  expect(countPieces(joined)).toBe(1);
  const { min, max } = bounds(joined);
  expect(max[0] - min[0] - 10).toBeLessThan(0.03);
  expect(max[0] - min[0]).toBeGreaterThanOrEqual(10);
});
