import type { Manifold } from 'manifold-3d';
import { kernel, scoped } from './kernel';
import { bounds, removePointContacts } from './region';
import { drill, placeRing } from './ring';
import { fitToWidth, toPrintRegion } from './svg';
import type { Assets, StandaloneParams, Warning } from './types';
import { contactWarnings, SVG_EMPTY } from './warnings';

export function buildStandalone(p: StandaloneParams, a: Assets): { solid: Manifold; warnings: Warning[] } {
  return scoped((own) => {
    const drawing = toPrintRegion(fitToWidth(a.svg ?? [], p.width));
    if (!drawing) return { solid: kernel().Manifold.union([]), warnings: [SVG_EMPTY] };
    own(drawing);

    const ring = placeRing(p, drawing, bounds(drawing).max[1] / 2);
    const drawn = ring ? own(drawing.add(own(ring.outline))) : drawing;
    const shape = own(removePointContacts(drawn));
    const solid = shape.extrude(p.thickness);
    return { solid: ring ? drill(own(solid), ring.centre, p.holeDiameter, p.thickness) : solid, warnings: contactWarnings(drawn, shape) };
  });
}
