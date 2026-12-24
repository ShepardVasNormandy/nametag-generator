import type { Manifold } from 'manifold-3d';
import { kernel, scoped } from './kernel';
import { textToPolygons } from './outline';
import { grow, prepareText, removePointContacts } from './region';
import { drill, placeRing } from './ring';
import { decorate } from './svg';
import type { Assets, LettersParams, Warning } from './types';
import { BACKING_TOO_THICK, contactWarnings, EMPTY_TEXT, SVG_EMPTY, thinFeatureWarnings } from './warnings';

const DECORATION_OVERLAP = 0.5;

export function buildLetters(p: LettersParams, a: Assets): { solid: Manifold; warnings: Warning[] } {
  const { CrossSection, Manifold } = kernel();
  return scoped((own) => {
    const polygons = a.font ? textToPolygons(a.font, p.text.text, p.text.capHeight).polygons : [];
    const text = own(prepareText(polygons, p.text));
    const decorated = p.decoration && decorate(text, a.svg, p.decoration, p.text.capHeight, -DECORATION_OVERLAP);
    const ink = decorated ? own(decorated) : text;
    const svgWarnings = p.decoration && !decorated ? [SVG_EMPTY] : [];
    if (text.isEmpty()) return { solid: Manifold.union([]), warnings: [...svgWarnings, EMPTY_TEXT] };

    const ring = placeRing(p, ink, p.text.capHeight / 2 + p.ringDy);
    const outlines = [ink];
    if (ring) outlines.push(own(ring.outline));
    const drawn = own(CrossSection.union(outlines));
    const shape = own(removePointContacts(drawn));
    const drawnBase = p.backing ? own(grow(drawn, p.backingGrow)) : drawn;
    const base = p.backing ? own(removePointContacts(drawnBase)) : shape;

    const parts = [own(shape.extrude(p.thickness))];
    if (p.backing) parts.push(own(base.extrude(p.backingThickness)));
    let solid = Manifold.union(parts);
    if (ring) solid = drill(own(solid), ring.centre, p.holeDiameter, Math.max(p.thickness, p.backingThickness));

    const buried = p.backing && p.backingThickness >= p.thickness ? [BACKING_TOO_THICK] : [];
    return { solid, warnings: [...svgWarnings, ...buried, ...thinFeatureWarnings(ink, p.text.nozzle), ...contactWarnings(drawnBase, base)] };
  });
}
