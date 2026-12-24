import type { CrossSection, Manifold } from 'manifold-3d';
import { kernel, scoped } from './kernel';
import { textToPolygons } from './outline';
import { bounds, grow, prepareText, removePointContacts, roundedRect, toRegion } from './region';
import { drill } from './ring';
import { decorate, fitToWidth, MAX_SIZE, toPrintSilhouette } from './svg';
import type { Assets, PlateParams, Polygons, Vec2, Warning } from './types';
import { contactWarnings, EMPTY_TEXT, NO_ROOM_FOR_HOLE, SVG_EMPTY, TEXT_OFF_PLATE, thinFeatureWarnings } from './warnings';

const MIN_HOLE_WALL = 1.2;
const DECORATION_GAP = 1;
const GROWTH_STEP = 1.2;
const WIDTH_PRECISION = 0.01;
const MAX_CLIPPED_AREA = 0.01;
const MAX_INK_OFF_PLATE = 0.5;

interface Layout { outline: CrossSection; holeCentre: Vec2 | null; warnings: Warning[] }

const holeWall = (p: PlateParams) => Math.max(p.padding, MIN_HOLE_WALL);

function layoutRect(p: PlateParams, ink: CrossSection): Layout {
  const { min, max } = bounds(ink);
  const wall = holeWall(p);
  const holeRoom = p.holeDiameter + 2 * wall;
  const holeOffset = wall + p.holeDiameter / 2;

  const left = min[0] - (p.hole === 'left' ? holeRoom : p.padding);
  const right = max[0] + p.padding;
  const bottom = min[1] - p.padding;
  const top = max[1] + (p.hole === 'top' ? holeRoom : p.padding);
  const centre: Vec2 = [(left + right) / 2, (bottom + top) / 2];
  const holeCentres: Record<PlateParams['hole'], Vec2 | null> = {
    none: null,
    left: [min[0] - holeOffset, centre[1]],
    top: [centre[0], max[1] + holeOffset],
  };

  const border = p.frame ? 2 * p.frameWidth : 0;
  const minimum = p.hole === 'none' ? 0 : holeRoom;
  const width = Math.max(right - left, minimum) + border;
  const height = Math.max(top - bottom, minimum) + border;
  return scoped((own) => ({
    outline: own(roundedRect(width, height, p.radius)).translate(centre),
    holeCentre: holeCentres[p.hole],
    warnings: [],
  }));
}

function closestPoint(region: CrossSection, [x, y]: Vec2): Vec2 {
  if (region.windingNumber([[x, y]])[0] !== 0) return [x, y];
  const candidates = region.toPolygons().flatMap((contour) => contour.map(([ax, ay], i): Vec2 => {
    const [bx, by] = contour[(i + 1) % contour.length];
    const [dx, dy] = [bx - ax, by - ay];
    const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    return [ax + t * dx, ay + t * dy];
  }));
  const distance = (p: Vec2) => Math.hypot(p[0] - x, p[1] - y);
  return candidates.reduce((best, p) => (distance(p) < distance(best) ? p : best));
}

function placeHole(p: PlateParams, outline: CrossSection, ink: CrossSection): Pick<Layout, 'holeCentre' | 'warnings'> {
  if (p.hole === 'none') return { holeCentre: null, warnings: [] };
  const { min, max } = bounds(outline);
  const radius = p.holeDiameter / 2;
  const border = p.frame ? p.frameWidth : 0;
  const inset = border + holeWall(p) + radius;
  const wanted: Vec2 = p.hole === 'left'
    ? [min[0] + inset, (min[1] + max[1]) / 2]
    : [(min[0] + max[0]) / 2, max[1] - inset];

  return scoped((own) => {
    const walled = own(grow(outline, -inset));
    const clearOfInk = own(walled.subtract(own(grow(ink, radius))));
    if (!clearOfInk.isEmpty()) return { holeCentre: closestPoint(clearOfInk, wanted), warnings: [] };
    return { holeCentre: walled.isEmpty() ? wanted : closestPoint(walled, wanted), warnings: [NO_ROOM_FOR_HOLE] };
  });
}

function areaOutside(region: CrossSection, outline: CrossSection): number {
  return scoped((own) => own(region.subtract(outline)).area());
}

function containingScale(outline: CrossSection, middle: Vec2, content: CrossSection): number | null {
  const [width, height] = bounds(outline).max;
  const contains = (scale: number) => scoped((own) => {
    const scaled = own(outline.scale(scale));
    const placed = own(scaled.translate(middle[0] - (width * scale) / 2, middle[1] - (height * scale) / 2));
    return areaOutside(content, placed) <= MAX_CLIPPED_AREA;
  });
  if (contains(1)) return 1;

  const largest = MAX_SIZE / Math.max(width, height);
  let tooSmall = 1;
  let fits = Math.min(GROWTH_STEP, largest);
  while (!contains(fits)) {
    if (fits >= largest) return null;
    tooSmall = fits;
    fits = Math.min(fits * GROWTH_STEP, largest);
  }
  while ((fits - tooSmall) * width > WIDTH_PRECISION) {
    const between = (fits + tooSmall) / 2;
    if (contains(between)) fits = between;
    else tooSmall = between;
  }
  return fits;
}

function layoutSvg(p: PlateParams, ink: CrossSection, svg: Polygons): Layout | null {
  const { min, max } = ink.isEmpty()
    ? { min: [0, 0], max: [p.text.capHeight, p.text.capHeight] }
    : bounds(ink);
  const border = p.frame ? p.frameWidth : 0;
  const holeRoom = p.holeDiameter + 2 * holeWall(p);
  const margin = (side: PlateParams['hole']) => border + (p.hole === side ? holeRoom : p.padding);

  return scoped((own) => {
    const shape = bounds(own(toRegion(svg)));
    const aspect = (shape.max[0] - shape.min[0]) / (shape.max[1] - shape.min[1]);
    const fitted = Math.max(
      max[0] - min[0] + 2 * margin('left'),
      (max[1] - min[1] + 2 * margin('top')) * aspect,
    );
    const middle: Vec2 = [(min[0] + max[0]) / 2 - p.textDx, (min[1] + max[1]) / 2 - p.textDy];
    let raw = toPrintSilhouette(fitToWidth(svg, p.outlineWidth ?? fitted));
    if (!raw) return null;
    own(raw);
    if (p.outlineWidth === null) {
      const scale = containingScale(raw, middle, own(grow(ink, p.padding + border))) ?? 1;
      if (scale > 1) raw = own(toPrintSilhouette(fitToWidth(svg, fitted * scale)) ?? raw.scale(scale));
    }
    const size = bounds(raw).max;
    const outline = raw.translate(middle[0] - size[0] / 2, middle[1] - size[1] / 2);
    const { holeCentre, warnings } = placeHole(p, outline, ink);
    const isTextOff = areaOutside(ink, outline) > MAX_INK_OFF_PLATE;
    return { outline, holeCentre, warnings: isTextOff ? [TEXT_OFF_PLATE, ...warnings] : warnings };
  });
}

export function buildPlate(p: PlateParams, a: Assets): { solid: Manifold; warnings: Warning[] } {
  const { Manifold } = kernel();
  return scoped((own) => {
    const polygons = a.font ? textToPolygons(a.font, p.text.text, p.text.capHeight).polygons : [];
    const text = own(prepareText(polygons, p.text));
    const decorated = p.decoration && decorate(text, a.svg, p.decoration, p.text.capHeight, DECORATION_GAP);
    const ink = decorated ? own(decorated) : text;
    const svgLayout = p.outline === 'svg' ? layoutSvg(p, ink, a.svg ?? []) : null;
    const svgWarnings = (p.decoration && !decorated) || (p.outline === 'svg' && !svgLayout) ? [SVG_EMPTY] : [];
    if (text.isEmpty() && !svgLayout) return { solid: Manifold.union([]), warnings: [...svgWarnings, EMPTY_TEXT] };

    const layout = svgLayout ?? layoutRect(p, ink);
    const outline = own(layout.outline);
    const fullHeight = p.thickness + p.raise;
    const frame = p.frame ? own(outline.subtract(own(grow(outline, -p.frameWidth)))) : null;
    const raised = own(removePointContacts(frame ? own(ink.add(frame)) : ink));
    const drawnBase = own(outline.add(raised));
    const base = own(removePointContacts(drawnBase));
    let solid = Manifold.union([own(base.extrude(p.thickness)), own(raised.extrude(fullHeight))]);
    if (layout.holeCentre) solid = drill(own(solid), layout.holeCentre, p.holeDiameter, fullHeight);

    return { solid, warnings: [...svgWarnings, ...layout.warnings, ...thinFeatureWarnings(ink, p.text.nozzle), ...contactWarnings(drawnBase, base)] };
  });
}
