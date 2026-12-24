import type { CrossSection } from 'manifold-3d';
import { CubicBezierCurve, EllipseCurve, LineCurve, QuadraticBezierCurve, Vector2, type Curve, type Path, type ShapePath } from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { CrossingBudget, type Edge } from './crossings';
import { kernel, scoped } from './kernel';
import { bounds, grow, toRegion } from './region';
import type { Decoration, Polygons, Vec2 } from './types';

export type SvgParser = Pick<DOMParser, 'parseFromString'>;

const MAX_POINTS = 200_000;
const STROKE_WEIGHT = 6;
const MAX_KEPT_POINTS = 100_000;
const PRINT_TOLERANCE = 0.02;
export const MAX_SIZE = 500;
const MAX_EXPANDED_CHARACTERS = 20_000_000;
const UNSUPPORTED = ['text', 'image', 'mask', 'clipPath'];
const TURN = 2 * Math.PI;

const isInvisible = (paint: string | undefined, opacity: number) =>
  !paint || paint === 'none' || paint === 'transparent' || opacity === 0;

function defaultParser(): SvgParser {
  const Parser = (globalThis as { DOMParser?: new () => SvgParser }).DOMParser;
  if (!Parser) throw new Error('parseSvg needs a DOMParser: pass one as the second argument');
  return new Parser();
}

const useTarget = (use: Element): string =>
  (use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '').slice(1);

function expandedLength(root: Element, targets: Map<string, Element>): number {
  const known = new Map<Element, number>();
  const measure = (element: Element): number => {
    const seen = known.get(element);
    if (seen !== undefined) return seen;
    known.set(element, Infinity);
    let length = 20 + (element.getAttribute('d') ?? element.getAttribute('points') ?? '').length;
    for (const child of element.children) length += measure(child);
    if (element.nodeName === 'use') {
      const target = targets.get(useTarget(element));
      if (target) length += measure(target);
    }
    known.set(element, length);
    return length;
  };
  return measure(root);
}

function removeUnreadable(root: Element, skipped: Set<string>): void {
  const remove = (elements: Element[]) => {
    for (const element of elements) {
      skipped.add(element.nodeName);
      element.remove();
    }
  };
  remove([...root.querySelectorAll('path')].filter((path) => !/^\s*m/i.test(path.getAttribute('d') ?? '')));
  remove([...root.querySelectorAll('polygon, polyline')].filter((shape) => !/\d/.test(shape.getAttribute('points') ?? '')));
  const targets = new Map([...root.querySelectorAll('[id]')].reverse().map((element) => [element.id, element]));
  remove([...root.querySelectorAll('use')].filter((use) => !targets.has(useTarget(use))));
  if (expandedLength(root, targets) > MAX_EXPANDED_CHARACTERS) remove([...root.querySelectorAll('use')]);
}

// SVGLoader only reads the global DOMParser, so hand it the document through a stand-in for the length of the call.
function loadPaths(document: Document): ShapePath[] {
  const scope = globalThis as { DOMParser?: unknown };
  const original = Object.getOwnPropertyDescriptor(scope, 'DOMParser');
  Object.defineProperty(scope, 'DOMParser', {
    configurable: true,
    value: class { parseFromString() { return document; } },
  });
  try {
    return new SVGLoader().parse('').paths;
  } finally {
    if (original) Object.defineProperty(scope, 'DOMParser', original);
    else delete scope.DOMParser;
  }
}

function controlPoints(curve: Curve<Vector2>): Vector2[] {
  if (curve instanceof LineCurve) return [curve.v1, curve.v2];
  if (curve instanceof QuadraticBezierCurve) return [curve.v0, curve.v1, curve.v2];
  if (curve instanceof CubicBezierCurve) return [curve.v0, curve.v1, curve.v2, curve.v3];
  if (curve instanceof EllipseCurve) {
    const radius = Math.max(curve.xRadius, curve.yRadius);
    return [new Vector2(curve.aX - radius, curve.aY - radius), new Vector2(curve.aX + radius, curve.aY + radius)];
  }
  return [curve.getPoint(0), curve.getPoint(1)];
}

interface Box { min: Vec2; max: Vec2 }

function boxOf(points: Iterable<Vec2>): Box {
  const min: Vec2 = [Infinity, Infinity];
  const max: Vec2 = [-Infinity, -Infinity];
  for (const [x, y] of points) {
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], y);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
  }
  return { min, max };
}

function drawingBox(paths: ShapePath[]): Box {
  const points = paths.flatMap((path) => path.subPaths).flatMap((sub) => sub.curves).flatMap(controlPoints);
  return boxOf(points.map(flipped).filter((p) => p.every(Number.isFinite)));
}

// The final size is unknown here. At 500 mm, flattening and simplifying each err by 0.0125 mm, so PRINT_TOLERANCE still fits in 0.05 mm.
function toleranceFor({ min, max }: Box): number {
  const [width, height] = [max[0] - min[0], max[1] - min[1]];
  return Math.max(Math.min(width, height) / 40_000, Math.max(width, height) / 400_000);
}

function segmentsPerTurn(radius: number, tolerance: number): number {
  return Math.max(8, Math.ceil(Math.PI / Math.acos(1 - Math.min(1, tolerance / radius))));
}

function segmentsFor(curve: Curve<Vector2>, tolerance: number): number {
  if (curve instanceof LineCurve) return 1;
  if (curve instanceof EllipseCurve) {
    const swept = (((curve.aEndAngle - curve.aStartAngle) % TURN) + TURN) % TURN;
    const sweep = (curve.aClockwise ? TURN - swept : swept) || TURN;
    return Math.ceil((segmentsPerTurn(Math.max(curve.xRadius, curve.yRadius), tolerance) * sweep) / TURN);
  }
  const points = controlPoints(curve);
  const bend = Math.max(...points.slice(2).map((c, i) =>
    Math.hypot(points[i].x - 2 * points[i + 1].x + c.x, points[i].y - 2 * points[i + 1].y + c.y)));
  return Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance)));
}

function flatten(path: Path, tolerance: number): Vector2[] {
  const points = path.curves.flatMap((curve, i) => {
    const segments = segmentsFor(curve, tolerance);
    const samples = Array.from({ length: segments + 1 }, (_, k) => curve.getPoint(k / segments));
    return i === 0 ? samples : samples.slice(1);
  });
  if (points.length < 2) return points;
  const [first, last] = [points[0], points[points.length - 1]];
  if (first.distanceTo(last) < tolerance) last.copy(first);
  else if (path.autoClose) points.push(first.clone());
  return points;
}

const flipped = (p: Vector2): Vec2 => [p.x, -p.y];

function roundJoins(points: Vector2[], radius: number, tolerance: number): Polygons {
  const isClosed = points[0].equals(points[points.length - 1]);
  const corners = points.slice(1).map((corner, i) => [points[i], corner, points[i + 2] ?? (isClosed ? points[1] : corner)]);
  return corners.flatMap(([before, corner, after]) => {
    if (after.equals(corner)) return [];
    const heading = Math.atan2(corner.y - before.y, corner.x - before.x);
    const turn = Math.atan2(after.y - corner.y, after.x - corner.x) - heading;
    const bend = turn - TURN * Math.round(turn / TURN);
    if (radius * (1 - Math.cos(bend / 2)) <= tolerance) return [];
    const start = heading - Math.sign(bend) * (TURN / 4);
    const steps = Math.ceil((segmentsPerTurn(radius, tolerance) * Math.abs(bend)) / TURN);
    const arc = Array.from({ length: steps + 1 }, (_, k) => start + (bend * k) / steps)
      .map((angle): Vec2 => [corner.x + radius * Math.cos(angle), -(corner.y + radius * Math.sin(angle))]);
    // Every contour of a stroke must wind the same way, or overlaps cancel out.
    return [[flipped(corner), ...(bend > 0 ? arc : arc.reverse())]];
  });
}

function strokeContours(centreline: Vector2[], style: Record<string, any>, tolerance: number): Polygons {
  const radius = style.strokeWidth / 2;
  const isRound = style.strokeLineJoin === 'round';
  const points = centreline.filter((p, i) => i === 0 || i === centreline.length - 1 || p.distanceTo(centreline[i - 1]) >= tolerance / 10);
  // SVGLoader draws a full fan at every flattened point of a round join, so use bevels and round only the real corners.
  const geometry = SVGLoader.pointsToStroke(
    points,
    (isRound ? { ...style, strokeLineJoin: 'bevel' } : style) as never,
    Math.ceil(segmentsPerTurn(radius, tolerance) / 2),
    tolerance / 10,
  );
  if (!geometry) return [];
  const { array } = geometry.getAttribute('position');
  const vertex = (at: number): Vec2 => [array[at], -array[at + 1]];
  const triangles = Array.from({ length: array.length / 9 }, (_, t) => [vertex(t * 9), vertex(t * 9 + 3), vertex(t * 9 + 6)]);
  return isRound ? triangles.concat(roundJoins(points, radius, tolerance)) : triangles;
}

function fillEdges(contours: Vector2[][]): Edge[] {
  return contours.flatMap((contour) =>
    contour.map((from, i): Edge => [flipped(from), flipped(contour[(i + 1) % contour.length])]));
}

// The centreline with a bar as wide as the stroke at each point: bars cross where the stroke folds over itself.
function strokeEdges(centrelines: Vector2[][], width: number): Edge[] {
  return centrelines.flatMap((line) => line.slice(1).flatMap((to, i): Edge[] => {
    const from = line[i];
    const length = from.distanceTo(to);
    if (length === 0) return [];
    const across = new Vector2(from.y - to.y, to.x - from.x).multiplyScalar(width / 2 / length);
    return [
      [flipped(from), flipped(to)],
      [flipped(from.clone().sub(across)), flipped(from.clone().add(across))],
    ];
  }));
}

interface Painted { path: ShapePath; name: string; style: Record<string, any>; filled: boolean; stroked: boolean }

function paintedPaths(paths: ShapePath[]): Painted[] {
  return paths.flatMap((path) => {
    const { node, style } = path.userData as { node: Element; style: Record<string, any> };
    if (style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === 0) return [];
    const filled = !isInvisible(style.fill, style.fillOpacity);
    const stroked = !isInvisible(style.stroke, style.strokeOpacity) && style.strokeWidth > 0;
    return filled || stroked ? [{ path, name: node.nodeName, style, filled, stroked }] : [];
  });
}

function toPolygons(paths: ShapePath[], skipped: Set<string>): Polygons {
  const { CrossSection } = kernel();
  const painted = paintedPaths(paths);
  const box = drawingBox(painted.map(({ path }) => path));
  const tolerance = toleranceFor(box);
  const roughly = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]) / 1_000;
  const crossings = new CrossingBudget(box.min, box.max);
  let remaining = MAX_POINTS;
  let keepable = MAX_KEPT_POINTS;

  return scoped((own) => {
    const regions: CrossSection[] = [];
    const keep = (contours: Polygons, fill: (contours: Polygons) => CrossSection, name: string) => {
      const count = contours.reduce((total, contour) => total + contour.length, 0);
      if (count > remaining) {
        skipped.add(name);
        return;
      }
      remaining -= count;
      const region = own(fill(contours));
      const kept = own(region.simplify(tolerance)).numVert();
      if (kept > keepable) {
        skipped.add(name);
        return;
      }
      keepable -= kept;
      regions.push(region);
    };
    for (const { path, name, style, filled, stroked } of painted) {
      const points = path.subPaths.flatMap((sub) => sub.curves)
        .reduce((total, curve) => total + segmentsFor(curve, tolerance), 0);
      if (!(points <= remaining)) {
        skipped.add(name);
        continue;
      }
      const { gradients } = path.userData as { gradients: Record<string, { type: string }> };

      for (const paint of [filled && style.fill, stroked && style.stroke]) {
        const reference = /^url\(\s*["']?#([^"')]+)/.exec(paint || '');
        if (reference) skipped.add(gradients[reference[1]]?.type ?? 'pattern');
      }

      const linesWithin = (error: number) => path.subPaths.map((sub) => flatten(sub, error)).filter((line) => line.length > 1);
      const rough = linesWithin(roughly);
      const contours = linesWithin(tolerance);
      if (filled && !crossings.accepts(fillEdges(rough), 1)) skipped.add(name);
      else if (filled) {
        const outlines = contours.map((contour) => contour.map(flipped));
        keep(outlines, style.fillRule === 'evenodd' ? CrossSection.evenOdd : CrossSection.nonZero, name);
      }
      if (stroked && !crossings.accepts(strokeEdges(rough, style.strokeWidth), STROKE_WEIGHT)) skipped.add(name);
      else if (stroked) keep(contours.flatMap((line) => strokeContours(line, style, tolerance)), CrossSection.nonZero, name);
    }
    return regions.length > 0 ? own(own(CrossSection.union(regions)).simplify(tolerance)).toPolygons() : [];
  });
}

export function parseSvg(svgText: string, parser: SvgParser = defaultParser()): { polygons: Polygons; skipped: string[] } {
  kernel();
  const skipped = new Set<string>();
  try {
    const document = parser.parseFromString(svgText, 'image/svg+xml');
    const root = document.documentElement;
    if (!root) return { polygons: [], skipped: [] };
    for (const name of UNSUPPORTED) if (root.querySelector(name)) skipped.add(name);
    removeUnreadable(root, skipped);
    return { polygons: toPolygons(loadPaths(document), skipped), skipped: [...skipped] };
  } catch {
    return { polygons: [], skipped: [...skipped] };
  }
}

function fit(polys: Polygons, scaleFor: (width: number, height: number) => number): Polygons {
  const { min, max } = boxOf(polys.flat());
  const [width, height] = [max[0] - min[0], max[1] - min[1]];
  const scale = scaleFor(width, height);
  if (!(Math.max(width, height) * scale <= MAX_SIZE + PRINT_TOLERANCE)) return [];
  return polys.map((poly) => poly.map(([x, y]): Vec2 => [(x - min[0]) * scale, (y - min[1]) * scale]));
}

export function fitToWidth(polys: Polygons, width: number): Polygons {
  return fit(polys, (current) => width / current);
}

export function fitToHeight(polys: Polygons, height: number): Polygons {
  return fit(polys, (_, current) => height / current);
}

function simplifyForPrint(region: CrossSection): CrossSection | null {
  return scoped((own) => {
    const simplified = region.simplify(PRINT_TOLERANCE);
    if (!own(grow(simplified, -PRINT_TOLERANCE)).isEmpty()) return simplified;
    own(simplified);
    return null;
  });
}

export function toPrintRegion(polys: Polygons): CrossSection | null {
  return scoped((own) => simplifyForPrint(own(toRegion(polys))));
}

export function toPrintSilhouette(polys: Polygons): CrossSection | null {
  return scoped((own) => simplifyForPrint(own(silhouette(own(toRegion(polys))))));
}

const signedArea = (poly: Vec2[]) =>
  poly.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = poly[(i + 1) % poly.length];
    return sum + x * nextY - nextX * y;
  }, 0) / 2;

export function silhouette(r: CrossSection): CrossSection {
  return toRegion(r.toPolygons().filter((contour) => signedArea(contour) > 0));
}

export function decorate(text: CrossSection, svg: Polygons | null, d: Decoration, capHeight: number, gap: number): CrossSection | null {
  return scoped((own) => {
    const shape = toPrintRegion(fitToHeight(svg ?? [], d.size));
    if (!shape) return null;
    own(shape);
    const width = bounds(shape).max[0];
    const { min, max } = text.isEmpty() ? { min: [0, 0], max: [0, 0] } : bounds(text);
    const middle = (capHeight - d.size) / 2;
    const corners: Record<Decoration['place'], Vec2> = {
      left: [min[0] - gap - width, middle],
      right: [max[0] + gap, middle],
      above: [(min[0] + max[0] - width) / 2, max[1] + gap],
    };
    const [x, y] = corners[d.place];
    return text.add(own(shape.translate(x + d.dx, y + d.dy)));
  });
}
