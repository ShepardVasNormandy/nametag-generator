import type { CrossSection } from 'manifold-3d';
import { kernel } from './kernel';
import type { Polygons, TextParams, Vec2 } from './types';

const MAX_CHORD_ERROR = 0.05;
const MIN_SEGMENTS = 16;
const MANY_CONTOURS = 500;
const CONTACT_GROWTH = 0.006;
const CONTACT_TOLERANCE = 0.002;

function segmentsFor(radius: number): number {
  if (radius <= MAX_CHORD_ERROR) return MIN_SEGMENTS;
  const needed = Math.PI / Math.acos(1 - MAX_CHORD_ERROR / radius);
  return Math.max(MIN_SEGMENTS, Math.ceil(needed / 4) * 4);
}

function consume<T>(regions: CrossSection[], use: () => T): T {
  try {
    return use();
  } finally {
    for (const region of regions) region.delete();
  }
}

const copy = (r: CrossSection): CrossSection => r.translate(0, 0);

export function toRegion(polys: Polygons): CrossSection {
  return kernel().CrossSection.nonZero(polys);
}

export function grow(r: CrossSection, d: number): CrossSection {
  if (d === 0) return copy(r);
  const offset = (region: CrossSection, by: number) => region.offset(by, 'Round', 2, segmentsFor(Math.abs(by)));
  if (d < 0 || r.numContour() <= MANY_CONTOURS) return offset(r, d);
  // In one large offset, many small shapes each overlap thousands of others and exhaust the memory. Small steps merge them first.
  let grown = offset(r, d / 256);
  for (const reached of [d / 256, d / 64, d / 16, d / 4]) {
    const previous = grown;
    grown = consume([previous], () => offset(previous, 3 * reached));
  }
  return grown;
}

export function closeGaps(r: CrossSection, gap: number): CrossSection {
  if (gap <= 0) return copy(r);
  const grown = grow(r, gap / 2);
  return consume([grown], () => grow(grown, -gap / 2));
}

// Where two shapes meet at a single point, their extrusion has an edge shared by four triangles, which slicers reject.
export function removePointContacts(r: CrossSection): CrossSection {
  const grown = r.offset(CONTACT_GROWTH, 'Round', 2, MIN_SEGMENTS);
  return consume([grown], () => grown.simplify(CONTACT_TOLERANCE));
}

export function prepareText(polys: Polygons, t: TextParams): CrossSection {
  const raw = toRegion(polys);
  const closed = consume([raw], () => closeGaps(raw, t.fillGaps));
  return consume([closed], () => grow(closed, t.thicken));
}

export function countPieces(r: CrossSection): number {
  const pieces = r.decompose();
  return consume(pieces, () => pieces.length);
}

function staysWhole(piece: CrossSection, inset: number): boolean {
  const shrunk = grow(piece, -inset);
  const parts = consume([shrunk], () => shrunk.decompose());
  // Offsetting can leave stray slivers of about 0.0001 mm² in concave corners.
  return consume(parts, () => parts.filter((part) => part.area() > inset ** 2 / 10).length === 1);
}

function losesMoreThanCorners(r: CrossSection, nozzle: number): boolean {
  const shrunk = grow(r, -nozzle / 2);
  const opened = consume([shrunk], () => grow(shrunk, nozzle / 2));
  const lost = consume([opened], () => r.subtract(opened));
  const lostPieces = consume([lost], () => lost.decompose());
  return consume(lostPieces, () => lostPieces.some((piece) => piece.area() > 2 * nozzle * nozzle));
}

export function hasThinFeatures(r: CrossSection, nozzle: number): boolean {
  const pieces = r.decompose();
  return consume(
    pieces,
    () => pieces.some((piece) => !staysWhole(piece, nozzle / 2)) || losesMoreThanCorners(r, nozzle),
  );
}

export function roundedRect(w: number, h: number, radius: number): CrossSection {
  const { CrossSection } = kernel();
  const corner = Math.min(radius, w / 2, h / 2);
  if (corner <= 0) return CrossSection.square([w, h], true);
  const x = w / 2 - corner;
  const y = h / 2 - corner;
  const circle = disc(corner * 2);
  const corners = consume([circle], () => [
    circle.translate(x, y),
    circle.translate(-x, y),
    circle.translate(-x, -y),
    circle.translate(x, -y),
  ]);
  return consume(corners, () => CrossSection.hull(corners));
}

export function disc(d: number): CrossSection {
  return kernel().CrossSection.circle(d / 2, segmentsFor(d / 2));
}

export function bounds(r: CrossSection): { min: Vec2; max: Vec2 } {
  return r.bounds();
}
