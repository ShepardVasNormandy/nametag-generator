import { beforeAll, expect, test } from 'bun:test';
import { buildModel } from '../src/geometry/build';
import { initKernel } from '../src/geometry/kernel';
import { textToPolygons } from '../src/geometry/outline';
import { bounds, countPieces, grow, prepareText, toRegion } from '../src/geometry/region';
import { fitToHeight, fitToWidth, parseSvg as parseSvgWith, silhouette, toPrintRegion, toPrintSilhouette } from '../src/geometry/svg';
import { DEFAULTS, type Assets, type Decoration, type LettersParams, type PlateParams, type Polygons, type StandaloneParams } from '../src/geometry/types';
import { loadTestFont, svgParser, volumeInside } from './helpers';

let roboto: Assets['font'];
let pacifico: Assets['font'];

beforeAll(async () => {
  await initKernel();
  roboto = await loadTestFont('roboto');
  pacifico = await loadTestFont('pacifico');
});

const svg = (body: string, vb = '0 0 100 100') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;
const parseSvg = (text: string) => parseSvgWith(text, svgParser);
const shape = (body: string): Polygons => parseSvg(svg(body)).polygons;
const areaOf = (body: string) => toRegion(shape(body)).area();
const codes = (r: { warnings: { code: string }[] }) => r.warnings.map((w) => w.code);

const plate = (over: Partial<PlateParams>): PlateParams => ({ ...DEFAULTS.plate, ...over });
const letters = (over: Partial<LettersParams>): LettersParams => ({ ...DEFAULTS.letters, ...over });
const standalone = (over: Partial<StandaloneParams>): StandaloneParams => ({ ...DEFAULTS.standalone, ...over });
const decoration = (over: Partial<Decoration>): Decoration => ({ place: 'right', size: 10, dx: 0, dy: 0, ...over });

const CIRCLE = '<circle cx="50" cy="50" r="40"/>';
const DONUT = '<path fill-rule="evenodd" d="M10 50a40 40 0 1 0 80 0a40 40 0 1 0 -80 0zM30 50a20 20 0 1 0 40 0a20 20 0 1 0 -40 0z"/>';
const STAR = '<polygon points="50,0 65,35 100,38 73,61 82,96 50,77 18,96 27,61 0,38 35,35"/>';
const HEART = '<path d="M50 90 L5 45 A25 25 0 0 1 50 25 A25 25 0 0 1 95 45 Z"/>';
const POINTED_STAR = '<polygon points="50,5 61,39 98,39 68,61 79,95 50,74 21,95 32,61 2,39 39,39"/>';
const TREE = '<path d="M50 0L70 30H60L80 60H65L90 90H55V100H45V90H10L35 60H20L40 30H30Z"/>';
const CORNER = '<path d="M0 0H4V96H100V100H0Z"/>';

function inkOffPlate(p: PlateParams, body: string, width: number): number {
  const ink = prepareText(textToPolygons(roboto!, p.text.text, p.text.capHeight).polygons, p.text);
  const padded = grow(ink, p.padding);
  const outline = toPrintSilhouette(fitToWidth(shape(body), width))!;
  const [text, plateBounds] = [bounds(ink), bounds(outline)];
  const centred = outline.translate(
    (text.min[0] + text.max[0] - plateBounds.max[0]) / 2,
    (text.min[1] + text.max[1] - plateBounds.max[1]) / 2,
  );
  return padded.subtract(centred).area();
}

test('filled rect', () => {
  expect(areaOf('<rect x="10" y="10" width="20" height="30"/>')).toBeCloseTo(600, 0);
});

test('stroke-only line becomes a band', () => {
  const area = areaOf('<path d="M0 50 H100" fill="none" stroke="#000" stroke-width="4"/>');
  expect(area).toBeGreaterThan(380);
  expect(area).toBeLessThan(420);
});

test('a shape with a fill and a stroke gives both', () => {
  expect(areaOf('<rect x="10" y="10" width="20" height="20" stroke="#000" stroke-width="2"/>')).toBeCloseTo(22 * 22, 0);
});

test('a closed stroke stays hollow', () => {
  const region = toRegion(shape('<circle cx="50" cy="50" r="40" fill="none" stroke="#000" stroke-width="4"/>'));
  expect(region.area()).toBeCloseTo(Math.PI * (42 ** 2 - 38 ** 2), 0);
  expect(countPieces(region)).toBe(1);
});

test('invisible shapes give nothing', () => {
  expect(shape('<rect width="5" height="5" fill="none"/><rect width="5" height="5" visibility="hidden"/>')).toEqual([]);
  expect(shape('<g display="none"><rect width="5" height="5"/></g><rect width="5" height="5" style="fill:none"/>')).toEqual([]);
});

test('transform is applied', () => {
  const b = bounds(toRegion(shape('<g transform="translate(50 0)"><rect width="10" height="10"/></g>')));
  expect(b.min[0]).toBeCloseTo(50, 2);
});

test('y points up', () => {
  const b = bounds(toRegion(shape('<rect y="10" width="5" height="20"/>')));
  expect(b.min[1]).toBeCloseTo(-30, 3);
  expect(b.max[1]).toBeCloseTo(-10, 3);
});

test('both fill rules are honoured', () => {
  const nested = 'd="M0 0H30V30H0ZM10 10H20V20H10Z"';
  expect(areaOf(`<path ${nested}/>`)).toBeCloseTo(900, 0);
  expect(areaOf(`<path fill-rule="evenodd" ${nested}/>`)).toBeCloseTo(800, 0);
});

test('a shape drawn over the hole of another one is kept', () => {
  const holed = '<path fill-rule="evenodd" d="M0 0H30V30H0ZM10 10H20V20H10Z"/>';
  expect(areaOf(`${holed}<rect x="10" y="10" width="10" height="10"/>`)).toBeCloseTo(900, 0);
});

test('curves stay within 0.05 mm at the largest width', () => {
  const [circle] = toPrintRegion(fitToWidth(shape(CIRCLE), 500))!.toPolygons();
  const { min, max } = bounds(toRegion([circle]));
  const errors = circle.map((p, i) => {
    const q = circle[(i + 1) % circle.length];
    return Math.abs(250 - Math.hypot((p[0] + q[0] - min[0] - max[0]) / 2, (p[1] + q[1] - min[1] - max[1]) / 2));
  });
  expect(Math.max(...errors)).toBeLessThan(0.05);
});

test('unsupported elements are listed', () => {
  const r = parseSvg(svg(`<text x="0" y="10">hi</text><image href="a.png"/><mask id="m"><rect width="9" height="9"/></mask>
    <clipPath id="c"><rect width="9" height="9"/></clipPath><rect width="5" height="5"/>`));
  expect(r.skipped.sort()).toEqual(['clipPath', 'image', 'mask', 'text']);
  expect(toRegion(r.polygons).area()).toBeCloseTo(25, 1);
});

test('a gradient fill is reported and filled solid', () => {
  const r = parseSvg(svg('<defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><rect width="5" height="5" fill="url(#g)"/>'));
  expect(r.skipped).toEqual(['linearGradient']);
  expect(toRegion(r.polygons).area()).toBeCloseTo(25, 1);
});

test('no shapes, no viewBox, garbage', () => {
  expect(parseSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>').polygons).toEqual([]);
  expect(parseSvg('not svg at all').polygons).toEqual([]);
  const r = buildModel({ ...DEFAULTS.standalone }, { font: null, svg: [] });
  expect(r.solid).toBeNull();
  expect(codes(r)).toEqual(['svg-empty']);
});

test('shapes without a viewBox are read', () => {
  expect(toRegion(parseSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>').polygons).area()).toBeCloseTo(25, 2);
});

test.each([
  '', '<', '<svg', '<html><body>hi</body></html>',
  svg('<path d="garbage"/>'), svg('<path/>'), svg('<path d="M"/>'), svg('<path d="M0 0 L1,,2"/>'), svg('<path d="M0 0L1e999 5L3 3Z"/>'),
  svg('<polygon/>'), svg('<polyline points="a b"/>'), svg('<rect width="abc" height="5"/>'), svg('<circle r="-5"/>'),
  svg('<rect width="5" height="5" transform="scale(0)"/>'), svg('<rect width="5" height="5" transform="nonsense("/>'),
  svg('<use href="#nowhere"/>'), svg('<line x2="50" stroke="red" stroke-width="abc"/>'),
])('malformed input never throws: %s', (text) => {
  const { polygons } = parseSvg(text);
  for (const [x, y] of polygons.flat()) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  for (const p of [standalone({}), plate({ outline: 'svg', decoration: decoration({}) }), letters({ decoration: decoration({}) })]) {
    expect(() => buildModel(p, { font: roboto, svg: polygons })).not.toThrow();
  }
});

test('an unreadable path does not lose the other shapes', () => {
  const r = parseSvg(svg('<path d="garbage"/><rect width="5" height="5"/>'));
  expect(r.skipped).toEqual(['path']);
  expect(toRegion(r.polygons).area()).toBeCloseTo(25, 1);
});

test('use elements are followed', () => {
  const b = bounds(toRegion(shape('<defs><rect id="r" width="5" height="5"/></defs><use href="#r" x="20"/>')));
  expect(b.min[0]).toBeCloseTo(20, 2);
  expect(b.max[0]).toBeCloseTo(25, 2);
});

test('a use element without a target is reported', () => {
  const r = parseSvg(svg('<use href="#nowhere"/><rect width="5" height="5"/>'));
  expect(r.skipped).toEqual(['use']);
  expect(toRegion(r.polygons).area()).toBeCloseTo(25, 1);
});

test('use elements that repeat without end are dropped', () => {
  const levels = Array.from({ length: 30 }, (_, i) => `<g id="g${i + 1}">${`<use href="#g${i}"/>`.repeat(10)}</g>`).join('');
  const bomb = parseSvg(svg(`<rect id="g0" width="5" height="5"/>${levels}`));
  expect(bomb.skipped).toEqual(['use']);
  expect(toRegion(bomb.polygons).area()).toBeCloseTo(25, 1);
  expect(parseSvg(svg('<g id="a"><rect width="5" height="5"/><use href="#a"/></g>')).skipped).toEqual(['use']);
});

test('shapes past the point limit are dropped and reported', () => {
  const zigzag = Array.from({ length: 250_000 }, (_, i) => `L${i} ${i % 2}`).join('');
  const r = parseSvg(svg(`<rect width="5" height="5"/><path d="M0 50${zigzag}"/>`));
  expect(r.skipped).toEqual(['path']);
  expect(toRegion(r.polygons).area()).toBeCloseTo(25, 1);
});

function scatter(count: number): string {
  let seed = 1;
  const next = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed % 100_000) / 1000;
  };
  return Array.from({ length: count }, (_, i) => `${i === 0 ? 'M' : 'L'}${next()} ${next()}`).join('');
}

test.each(['', 'fill="none" stroke="#000"'])('a path that crosses itself too often is dropped fast: %s', (paint) => {
  const text = svg(`<rect width="5" height="5"/><path ${paint} d="${scatter(8_000)}"/>`);
  const start = performance.now();
  const r = parseSvg(text);
  expect(performance.now() - start).toBeLessThan(2_000);
  expect(r.skipped).toEqual(['path']);
  expect(toRegion(r.polygons).area()).toBeCloseTo(25, 1);
});

test('separate shapes that cross each other too often are dropped fast', () => {
  const lines = Array.from({ length: 4_000 }, (_, i) =>
    i % 2 ? `<line x1="0" x2="100" y1="${i / 40}" y2="${i / 40}"/>` : `<line y1="0" y2="100" x1="${i / 40}" x2="${i / 40}"/>`).join('');
  const start = performance.now();
  const r = parseSvg(svg(`<g stroke="#000" stroke-width="0.01">${lines}</g>`));
  expect(performance.now() - start).toBeLessThan(2_000);
  expect(r.skipped).toEqual(['line']);
  expect(r.polygons.length).toBeGreaterThan(0);
});

test('drawings with ordinary crossings are kept', () => {
  const trace = Array.from({ length: 20_000 }, (_, i) => {
    const angle = (i * 2 * Math.PI) / 20_000;
    const radius = 30 + 6 * Math.sin(5 * angle) + 0.03 * ((i * 7919) % 101) / 101;
    return `${i === 0 ? 'M' : 'L'}${50 + radius * Math.cos(angle)} ${50 + radius * Math.sin(angle)}`;
  }).join('');
  const crosshatch = Array.from({ length: 60 }, (_, i) => `M${i} 0V60M0 ${i}H60`).join('');
  for (const body of [`<path d="${trace}Z"/>`, `<path d="${scatter(200)}"/>`, `<path fill="none" stroke="#000" stroke-width="0.3" d="${crosshatch}"/>`]) {
    const r = parseSvg(svg(body));
    expect(r.skipped).toEqual([]);
    expect(r.polygons.length).toBeGreaterThan(0);
  }
});

const icon = (body: string) =>
  svg(`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</g>`, '0 0 24 24');
const HEART_ICON = '<path d="M12 20.5 4.2 12.6a5 5 0 0 1 7.1-7.1l.7.8.7-.8a5 5 0 0 1 7.1 7.1Z"/>';
const RING_ICON = '<circle cx="12" cy="12" r="10"/>';
const icons: [string, string][] = [
  ['heart', HEART_ICON],
  ['house', '<path d="M4 10.5 12 3l8 7.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><polyline points="9.5 21 9.5 13 14.5 13 14.5 21"/>'],
  ['smile', `${RING_ICON}<path d="M8 14.5s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>`],
  ['heart and circle', HEART_ICON + RING_ICON],
];

test.each(icons)('an ordinary stroked icon is kept whole: %s', (_, body) => {
  const start = performance.now();
  const r = parseSvg(icon(body));
  expect(performance.now() - start).toBeLessThan(1_000);
  expect(r.skipped).toEqual([]);
  expect(toRegion(r.polygons).area()).toBeGreaterThan(0);
  for (const element of body.match(/<[^>]+>/g)!) {
    const alone = toRegion(parseSvg(icon(element)).polygons);
    expect(alone.area()).toBeGreaterThan(0);
    expect(alone.subtract(toRegion(r.polygons)).area()).toBeLessThan(0.01);
  }
});

test.each([8, 12])('a smooth curve with a %p wide stroke is kept', (width) => {
  const r = parseSvg(svg(`<path fill="none" stroke="#000" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="M10 50C25 5 40 5 50 50S75 95 90 50"/>`));
  expect(r.skipped).toEqual([]);
  expect(countPieces(toRegion(r.polygons))).toBe(1);
});

test.each([1, 3])('a hand-jittered pen line is kept: width %p', (width) => {
  const line = Array.from({ length: 2_000 }, (_, i) =>
    `${i === 0 ? 'M' : 'L'}${(5 + i * 0.045 + 0.05 * Math.sin(i * 12.9898)).toFixed(3)} ${(50 + 30 * Math.sin(i / 150) + 0.05 * Math.sin(i * 78.233)).toFixed(3)}`).join('');
  const r = parseSvg(svg(`<path fill="none" stroke="#000" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${line}"/>`));
  expect(r.skipped).toEqual([]);
  expect(countPieces(toRegion(r.polygons))).toBe(1);
});

test('hidden shapes far away do not affect the drawing', () => {
  const trace = Array.from({ length: 10_000 }, (_, i) => {
    const angle = (i * 2 * Math.PI) / 10_000;
    const radius = 30 + 6 * Math.sin(5 * angle) + 0.03 * ((i * 7919) % 101) / 101;
    return `${i === 0 ? 'M' : 'L'}${50 + radius * Math.cos(angle)} ${50 + radius * Math.sin(angle)}`;
  }).join('');
  const alone = parseSvg(svg(`<path d="${trace}Z"/>`));
  const withHidden = parseSvg(svg(`<path d="${trace}Z"/><rect x="1000000" y="1000000" width="1" height="1" opacity="0"/>`));
  expect(withHidden.skipped).toEqual([]);
  expect(withHidden.polygons).toEqual(alone.polygons);
});

test('a dense line far narrower than its stroke is dropped fast', () => {
  const line = Array.from({ length: 15_000 }, (_, i) =>
    `${i === 0 ? 'M' : 'L'}${(i * 0.006 + 0.05 * Math.sin(i * 12.9898)).toFixed(3)} ${(50 + 0.05 * Math.sin(i * 78.233)).toFixed(3)}`).join('');
  const start = performance.now();
  const r = parseSvg(svg(`<path fill="none" stroke="#000" stroke-width="30" stroke-linejoin="round" d="${line}"/>`));
  expect(performance.now() - start).toBeLessThan(2_000);
  expect(r.skipped).toEqual(['path']);
});

test('round joins and caps have their exact shape', () => {
  const round = 'fill="none" stroke="#000" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"';
  const corner = toRegion(shape(`<path ${round} d="M20 20H60V60"/>`));
  expect(corner.area()).toBeCloseTo(2 * 40 * 10 - 25 + (25 * Math.PI) / 4 + 25 * Math.PI, 0);
  const square = toRegion(shape(`<path ${round} d="M20 20H60V60H20Z"/>`));
  expect(square.area()).toBeCloseTo(50 * 50 - (100 - 25 * Math.PI) - 30 * 30, 0);
  const cusp = bounds(toRegion(shape(`<path ${round} d="M20 20H60H30"/>`)));
  expect(cusp.max[0]).toBeCloseTo(65, 1);
});

test('detail past the output limit is dropped and reported', () => {
  const dots = Array.from({ length: 30_000 }, (_, i) => `<rect x="${(i % 100) * 5}" y="${Math.floor(i / 100) * 5}" width="4" height="4"/>`).join('');
  const r = parseSvg(svg(dots));
  expect(r.skipped).toEqual(['rect']);
  expect(r.polygons.flat().length).toBeLessThanOrEqual(100_000);
  expect(r.polygons.length).toBeGreaterThan(20_000);
});

test('the global DOMParser is left as it was', () => {
  const scope = globalThis as { DOMParser?: unknown };
  expect('DOMParser' in scope).toBe(false);
  shape(CIRCLE);
  parseSvg('garbage');
  expect('DOMParser' in scope).toBe(false);
});

test('fitting scales evenly and puts the corner at the origin', () => {
  const rect = shape('<rect x="10" y="10" width="20" height="40"/>');
  const wide = bounds(toRegion(fitToWidth(rect, 10)));
  expect([...wide.min, ...wide.max].map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([0, 0, 10, 20]);
  const high = bounds(toRegion(fitToHeight(rect, 10)));
  expect([...high.min, ...high.max].map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([0, 0, 5, 10]);
});

test('donut outline is filled', () => {
  const donut = toRegion(shape(DONUT));
  expect(donut.area()).toBeCloseTo(Math.PI * (40 ** 2 - 20 ** 2), -1);
  const filled = silhouette(donut);
  expect(filled.area() / (Math.PI * 40 ** 2)).toBeCloseTo(1, 2);
  expect(filled.numContour()).toBe(1);
});

test('standalone width and thickness', () => {
  const r = buildModel(standalone({ width: 40, thickness: 3, ring: 'none' }), { font: null, svg: shape(CIRCLE) });
  expect(r.size.x).toBeCloseTo(40, 1);
  expect(r.size.z).toBeCloseTo(3, 2);
  expect(r.pieces).toBe(1);
  expect(r.warnings).toEqual([]);
});

test.each([['circle', CIRCLE], ['donut', DONUT], ['star', STAR], ['heart', HEART]])('standalone rings are attached and open: %s', (_, body) => {
  const assets = { font: null, svg: shape(body) };
  const bare = buildModel(standalone({ ring: 'none' }), assets);
  const { holeDiameter, ringWall, thickness } = DEFAULTS.standalone;

  const top = buildModel(standalone({ ring: 'top' }), assets);
  expect(top.pieces).toBe(1);
  expect(top.size.y - bare.size.y).toBeCloseTo(holeDiameter + ringWall, 1);
  const y = top.size.y / 2 - ringWall - holeDiameter / 2;
  expect(volumeInside(top.solid!, 0, y, holeDiameter * 0.95, 100)).toBeCloseTo(0, 6);
  expect(volumeInside(top.solid!, 0, top.size.y / 2 - ringWall / 2, 0.6, 100)).toBeGreaterThan(Math.PI * 0.3 ** 2 * thickness * 0.9);

  const left = buildModel(standalone({ ring: 'left' }), assets);
  expect(left.pieces).toBe(1);
  expect(left.warnings).toEqual([]);
});

test('a left ring overlaps the bounding box edge by its wall', () => {
  const r = buildModel(standalone({ ring: 'left' }), { font: null, svg: shape(CIRCLE) });
  const { width, holeDiameter, ringWall } = DEFAULTS.standalone;
  expect(r.size.x).toBeCloseTo(width + holeDiameter + ringWall, 1);
  const x = -r.size.x / 2 + ringWall + holeDiameter / 2;
  expect(volumeInside(r.solid!, x, 0, holeDiameter * 0.95, 100)).toBeCloseTo(0, 6);
});

test('separate shapes are reported loose', () => {
  const r = buildModel(standalone({ ring: 'none' }), { font: null, svg: shape('<rect width="5" height="5"/><rect x="20" width="5" height="5"/>') });
  expect(r.pieces).toBe(2);
  expect(codes(r)).toEqual(['loose-pieces']);
});

test('svg outline plate honours outlineWidth and stays one piece', () => {
  const r = buildModel(plate({ outline: 'svg', outlineWidth: 60 }), { font: roboto, svg: shape(STAR) });
  expect(r.size.x).toBeCloseTo(60, 1);
  expect(r.size.z).toBeCloseTo(3, 2);
  expect(r.pieces).toBe(1);
});

test('an automatic svg outline contains the text and its padding', () => {
  const svgAssets = { font: roboto, svg: shape(CIRCLE) };
  const rect = buildModel(plate({ hole: 'none' }), svgAssets);
  const round = buildModel(plate({ hole: 'none', outline: 'svg' }), svgAssets);
  expect(round.size.x).toBeGreaterThan(Math.max(rect.size.x, rect.size.y));
  expect(inkOffPlate(plate({ hole: 'none' }), CIRCLE, round.size.x)).toBeLessThan(0.05);
  const framed = buildModel(plate({ hole: 'none', outline: 'svg', frame: true }), svgAssets);
  expect(framed.size.x - round.size.x).toBeCloseTo(2 * DEFAULTS.plate.frameWidth, 1);
  expect(framed.pieces).toBe(1);
});

test.each([['star', STAR], ['pointed star', POINTED_STAR], ['tree', TREE], ['heart', HEART]].flatMap(([name, body]) =>
  (['none', 'left', 'top'] as const).map((hole) => [name, hole, body] as const)))(
  'an automatic outline grows until the text is on the plate: %s, hole %s',
  (_, hole, body) => {
    const p = plate({ hole, outline: 'svg' });
    const r = buildModel(p, { font: roboto, svg: shape(body) });
    expect(r.warnings).toEqual([]);
    expect(r.pieces).toBe(1);
    expect(inkOffPlate(p, body, r.size.x)).toBeLessThan(0.05);
  },
);

test('a frame stays clear of the text and its padding on an automatic outline', () => {
  const p = plate({ hole: 'none', outline: 'svg', frame: true });
  const r = buildModel(p, { font: roboto, svg: shape(STAR) });
  expect(inkOffPlate({ ...p, padding: p.padding + p.frameWidth }, STAR, r.size.x)).toBeLessThan(0.05);
});

test('text that does not fit on an outline of a fixed width is reported', () => {
  const r = buildModel(plate({ hole: 'none', outline: 'svg', outlineWidth: 30 }), { font: roboto, svg: shape(STAR) });
  expect(codes(r)).toContain('text-off-plate');
  expect(r.warnings.find((w) => w.code === 'text-off-plate')!.message).toMatch(/wider plate.*move the text/i);
});

test('text moved off an outline of a fixed width is reported', () => {
  const p = plate({ hole: 'none', outline: 'svg', outlineWidth: 80 });
  const assets = { font: roboto, svg: shape(CIRCLE) };
  expect(codes(buildModel(p, assets))).toEqual([]);
  expect(codes(buildModel({ ...p, textDx: 35 }, assets))).toContain('text-off-plate');
});

test('an outline that cannot hold the text below 500 mm keeps the first fit and is reported', () => {
  const r = buildModel(plate({ hole: 'none', outline: 'svg' }), { font: roboto, svg: shape(CORNER) });
  expect(codes(r)).toContain('text-off-plate');
  expect(r.size.x).toBeLessThan(100);
});

test.each([[40, 8], [30, 12]])('a hole without room on a star is reported: %p mm wide, %p mm text', (outlineWidth, capHeight) => {
  const p = plate({ hole: 'left', outline: 'svg', outlineWidth, text: { ...DEFAULTS.text, text: 'Lou', capHeight } });
  const assets = { font: roboto, svg: shape(POINTED_STAR) };
  const r = buildModel(p, assets);
  const warning = r.warnings.find((w) => w.code === 'no-room-for-hole');
  expect(warning?.message).toMatch(/widen the plate.*move the text.*turn the hole off/i);
  expect(codes(buildModel({ ...p, hole: 'none' }, assets))).not.toContain('no-room-for-hole');
});

test('textDx moves the text and not the outline', () => {
  const svgAssets = { font: roboto, svg: shape('<rect width="100" height="60"/>') };
  const p = plate({ hole: 'none', outline: 'svg', outlineWidth: 80 });
  const raisedAt = (over: Partial<PlateParams>, x: number, y: number) => {
    const { solid } = buildModel({ ...p, ...over }, svgAssets);
    return volumeInside(solid!, x, y, 40, 100) - Math.PI * 20 ** 2 * p.thickness;
  };
  expect(buildModel({ ...p, textDx: 20, textDy: 10 }, svgAssets).size.x).toBeCloseTo(80, 1);
  expect(raisedAt({}, 20, 10)).toBeLessThan(raisedAt({ textDx: 20, textDy: 10 }, 20, 10) * 0.8);
});

const outlines: [string, string][] = [['circle', CIRCLE], ['star', STAR], ['heart', HEART], ['donut', DONUT]];

test.each(outlines.flatMap(([name, body]) => (['left', 'top'] as const).flatMap((hole) =>
  [false, true].flatMap((frame) => [null, 90].map((width) => [name, hole, frame, width, body] as const)))))(
  'the hole of an svg outline is open and walled: %s, %s, frame %p, width %p',
  (_, hole, frame, outlineWidth, body) => {
    const p = plate({ outline: 'svg', hole, frame, outlineWidth });
    const svgAssets = { font: roboto, svg: shape(body) };
    const { solid, pieces, size } = buildModel(p, svgAssets);
    expect(pieces).toBe(1);
    const closed = buildModel({ ...p, hole: 'none', outlineWidth: size.x }, svgAssets);
    expect(closed.size.x).toBeCloseTo(size.x, 1);

    const centre = holeCentre(solid!.positions, p);
    expect(volumeInside(solid!, ...centre, p.holeDiameter * 0.95, 100)).toBeCloseTo(0, 6);
    const reach = p.holeDiameter / 2 + p.padding / 2;
    for (const [dx, dy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
      const probe = volumeInside(solid!, centre[0] + dx, centre[1] + dy, 0.6, p.thickness);
      expect(probe).toBeGreaterThan(Math.PI * 0.3 ** 2 * p.thickness * 0.9);
    }
    const drilled = volumeInside(closed.solid!, ...centre, p.holeDiameter, 100);
    expect(drilled).toBeLessThan(Math.PI * (p.holeDiameter / 2) ** 2 * p.thickness * 1.001);
  },
);

function holeCentre(positions: Float32Array, p: PlateParams): [number, number] {
  const radius = p.holeDiameter / 2;
  const bottom = Array.from({ length: positions.length / 3 }, (_, i) => positions.subarray(i * 3, i * 3 + 3)).filter((v) => v[2] === 0);
  const edge = bottom.filter(([x, y]) => bottom.filter((v) => Math.abs(Math.hypot(v[0] - x, v[1] - y) - 2 * radius) < 1e-3).length > 0);
  for (const [x, y] of edge) {
    const [ox, oy] = edge.find((v) => Math.abs(Math.hypot(v[0] - x, v[1] - y) - 2 * radius) < 1e-3)!;
    const [cx, cy] = [(x + ox) / 2, (y + oy) / 2];
    const onCircle = bottom.filter((v) => Math.abs(Math.hypot(v[0] - cx, v[1] - cy) - radius) < 1e-3).length;
    if (onCircle >= 16) return [cx, cy];
  }
  throw new Error('no hole found');
}

test('an svg outline without text builds a blank plate', () => {
  const p = plate({ outline: 'svg', outlineWidth: 50, text: { ...DEFAULTS.text, text: '' } });
  const r = buildModel(p, { font: roboto, svg: shape(CIRCLE) });
  expect(r.size.x).toBeCloseTo(50, 1);
  expect(r.size.z).toBeCloseTo(p.thickness, 2);
  expect(r.warnings).toEqual([]);
  expect(buildModel({ ...p, outlineWidth: null }, { font: roboto, svg: shape(CIRCLE) }).pieces).toBe(1);
});

test('decoration widens a plate', () => {
  const assets = { font: roboto, svg: shape(CIRCLE) };
  const plain = buildModel(plate({}), assets);
  const decorated = buildModel(plate({ decoration: decoration({}) }), assets);
  expect(decorated.size.x - plain.size.x).toBeGreaterThanOrEqual(10);
  expect(decorated.size.x - plain.size.x).toBeCloseTo(11, 1);
  expect(decorated.size.z).toBeCloseTo(3, 2);
  expect(decorated.pieces).toBe(1);
  expect(decorated.warnings).toEqual([]);
});

test('decoration above a plate adds height, and dx dy move it', () => {
  const assets = { font: roboto, svg: shape(CIRCLE) };
  const plain = buildModel(plate({ hole: 'none' }), assets);
  const above = buildModel(plate({ hole: 'none', decoration: decoration({ place: 'above' }) }), assets);
  expect(above.size.y - plain.size.y).toBeCloseTo(11, 1);
  expect(above.size.x).toBeCloseTo(plain.size.x, 2);
  const moved = buildModel(plate({ hole: 'none', decoration: decoration({ place: 'above', dy: 5 }) }), assets);
  expect(moved.size.y - above.size.y).toBeCloseTo(5, 2);
});

test.each([-1, -1.5, -2])('decoration in letters mode joins when overlapping: dx %p', (dx) => {
  const r = buildModel(letters({ decoration: decoration({ dx }) }), { font: pacifico, svg: shape(CIRCLE) });
  expect(r.pieces).toBe(1);
  expect(r.warnings).toEqual([]);
});

test('backing and ring include the decoration in letters mode', () => {
  const assets = { font: pacifico, svg: shape(CIRCLE) };
  const p = letters({ decoration: decoration({ place: 'left', dx: -3 }) });
  expect(codes(buildModel(p, assets))).toEqual(['loose-pieces']);
  const backed = buildModel({ ...p, backing: true, backingGrow: 2 }, assets);
  expect(backed.pieces).toBe(1);
  const bare = buildModel({ ...p, ring: 'none' }, assets);
  expect(buildModel(p, assets).size.x - bare.size.x).toBeCloseTo(p.holeDiameter + p.ringWall, 1);
});

const HAIRLINE = '<rect width="100" height="0.01"/>';
const HAIRLINE_CIRCLE = '<circle cx="50" cy="50" r="40" fill="none" stroke="#000" stroke-width="0.02"/>';

test.each([['line', HAIRLINE], ['circle', HAIRLINE_CIRCLE]])('a hairline %s is reported empty when printed or used as decoration', (_, body) => {
  const assets = { font: pacifico, svg: shape(body) };
  const alone = buildModel(standalone({}), assets);
  expect(alone.solid).toBeNull();
  expect(codes(alone)).toEqual(['svg-empty']);
  for (const p of [plate({ decoration: decoration({ size: 1 }) }), letters({ decoration: decoration({ size: 1 }) })]) {
    const r = buildModel(p, assets);
    expect(r.pieces).toBe(1);
    expect(codes(r)).toEqual(['svg-empty']);
  }
});

test('a hairline line as an outline falls back to the rectangle', () => {
  const assets = { font: roboto, svg: shape(HAIRLINE) };
  const r = buildModel(plate({ outline: 'svg', outlineWidth: 60 }), assets);
  expect(codes(r)).toEqual(['svg-empty']);
  expect(r.pieces).toBe(1);
  expect(r.size).toEqual(buildModel(plate({}), assets).size);
});

test('a closed hairline as an outline gives a full plate', () => {
  const r = buildModel(plate({ outline: 'svg', outlineWidth: 60 }), { font: roboto, svg: shape(HAIRLINE_CIRCLE) });
  expect(r.pieces).toBe(1);
  expect(r.warnings).toEqual([]);
  expect(r.size.x).toBeCloseTo(60, 1);
  expect(r.size.y).toBeCloseTo(60, 1);
});

test.each([['tall', '<rect width="1" height="100"/>'], ['wide', '<rect width="100" height="1"/>']])('an svg that would pass 500 mm is unusable: %s', (name, body) => {
  const assets = { font: pacifico, svg: shape(body) };
  const tall = name === 'tall';
  if (tall) {
    expect(fitToWidth(assets.svg, 6)).toEqual([]);
    expect(codes(buildModel(standalone({ width: 6 }), assets))).toEqual(['svg-empty']);
    expect(codes(buildModel(standalone({ width: 5, ring: 'none' }), assets))).toEqual([]);
  } else {
    expect(fitToHeight(assets.svg, 6)).toEqual([]);
    const r = buildModel(letters({ decoration: decoration({ size: 6 }) }), assets);
    expect(codes(r)).toEqual(['svg-empty']);
    expect(r.pieces).toBe(1);
  }
  const fitted = buildModel(plate({ outline: 'svg' }), assets);
  expect(codes(fitted)).toEqual(['svg-empty']);
  expect(fitted.size).toEqual(buildModel(plate({}), assets).size);
});

test('a usable decoration stays when the outline is unusable', () => {
  const assets = { font: roboto, svg: shape('<rect width="100" height="1"/>') };
  const p = plate({ decoration: decoration({ size: 2 }) });
  const r = buildModel({ ...p, outline: 'svg' }, assets);
  expect(codes(r)).toEqual(['svg-empty']);
  expect(r.size).toEqual(buildModel(p, assets).size);
});

test('loose pieces with a decoration suggest moving it', () => {
  const assets = { font: pacifico, svg: shape(CIRCLE) };
  const away = decoration({ dx: 20 });
  const [warning] = buildModel(letters({ decoration: away }), assets).warnings;
  expect(warning.message).toMatch(/move the decoration/i);
  expect(warning.message).toMatch(/backing/i);
  const onPlate = buildModel(plate({ outline: 'svg', outlineWidth: 40, decoration: away }), assets).warnings;
  expect(onPlate.find((w) => w.code === 'loose-pieces')!.message).toMatch(/wider plate.*move the decoration onto the plate/i);
  const [undecorated] = buildModel(letters({ text: { ...DEFAULTS.text, text: 'Mimi' } }), assets).warnings;
  expect(undecorated.message).not.toMatch(/decoration/i);
});

const unusableSvgs: [string, Polygons | null][] = [['missing', null], ['empty', []], ['flat', [[[0, 0], [5, 0], [10, 0]]]]];

test.each(unusableSvgs)('a name still builds when the svg is unusable: %s', (_, unusable) => {
  const assets = { font: pacifico, svg: unusable };
  for (const p of [plate({ outline: 'svg' }), plate({ decoration: decoration({}) }), letters({ decoration: decoration({}) })]) {
    const r = buildModel(p, assets);
    expect(r.pieces).toBe(1);
    expect(codes(r)).toEqual(['svg-empty']);
  }
  expect(buildModel(plate({}), assets).warnings).toEqual([]);
  expect(buildModel(standalone({}), assets).solid).toBeNull();
});

test.each([0, -5, NaN, Infinity, 1e6])('nonsense number %p never throws', (v) => {
  const assets = { font: roboto, svg: shape(STAR) };
  const nudged = decoration({ size: v, dx: v, dy: v });
  for (const p of [
    standalone({ width: v, thickness: v, holeDiameter: v, ringWall: v }),
    standalone({ width: v, ring: 'left', holeDiameter: v, ringWall: v }),
    plate({ outline: 'svg', outlineWidth: v, padding: v, textDx: v, textDy: v, holeDiameter: v, frame: true, frameWidth: v, decoration: nudged }),
    letters({ decoration: nudged }),
  ]) expect(() => buildModel(p, assets)).not.toThrow();
});
