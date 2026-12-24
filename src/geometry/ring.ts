import type { CrossSection, Manifold } from 'manifold-3d';
import { kernel, scoped } from './kernel';
import { bounds, disc, grow } from './region';
import type { Anchor, Vec2 } from './types';

const SLICE = 0.01;

export interface Ring { centre: Vec2; outline: CrossSection }

function boundsWithin(region: CrossSection, min: Vec2, max: Vec2): { min: Vec2; max: Vec2 } | null {
  return scoped((own) => {
    const window = own(own(kernel().CrossSection.square([max[0] - min[0], max[1] - min[1]])).translate(min));
    const hit = own(region.intersect(window));
    return hit.isEmpty() ? null : bounds(hit);
  });
}

interface RingParams { ring: Anchor; holeDiameter: number; ringWall: number }

export function placeRing(p: RingParams, shape: CrossSection, leftY: number): Ring | null {
  if (p.ring === 'none') return null;
  const { CrossSection } = kernel();
  const { min, max } = bounds(shape);
  const holeRadius = p.holeDiameter / 2;

  return scoped((own) => {
    // Centres inside the result put at least half the ring wall over the ink.
    const joinedTo = (ink: CrossSection) => own(grow(ink, holeRadius + p.ringWall / 2));
    const outer = own(disc(p.holeDiameter + 2 * p.ringWall));

    if (p.ring === 'left') {
      const joined = joinedTo(shape);
      const reach = bounds(joined);
      const hit = boundsWithin(joined, [reach.min[0], leftY - SLICE / 2], [reach.max[0], leftY + SLICE / 2]);
      const outermost = min[0] - holeRadius;
      const centre: Vec2 = [hit ? Math.max(outermost, hit.min[0]) : outermost, leftY];
      return { centre, outline: outer.translate(centre) };
    }

    const [x, y]: Vec2 = [(min[0] + max[0]) / 2, max[1] + holeRadius];
    const centre: Vec2 = [x, y];
    const placed = outer.translate(centre);
    const [lowest] = shape.decompose().map(own)
      .flatMap((piece) => {
        const ink = boundsWithin(piece, [x - p.ringWall, min[1]], [x + p.ringWall, max[1]]);
        return ink ? [{ piece, top: ink.max[1] }] : [];
      })
      .sort((a, b) => a.top - b.top);
    if (lowest && boundsWithin(joinedTo(lowest.piece), [x - SLICE / 2, y - SLICE / 2], [x + SLICE / 2, y + SLICE / 2])) {
      return { centre, outline: placed };
    }
    own(placed);
    const foot = lowest ? lowest.top - p.ringWall / 2 : min[1];
    const neck = own(own(CrossSection.square([2 * p.ringWall, y - foot])).translate(x - p.ringWall, foot));
    return { centre, outline: placed.add(neck) };
  });
}

export function drill(solid: Manifold, centre: Vec2, diameter: number, height: number): Manifold {
  return scoped((own) => {
    const hole = own(own(disc(diameter)).translate(centre));
    return solid.subtract(own(own(hole.extrude(height + 2)).translate(0, 0, -1)));
  });
}
