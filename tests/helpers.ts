import { DOMParser as HeadlessParser } from 'linkedom';
import { parse, type Font } from 'opentype.js';
import { kernel, scoped } from '../src/geometry/kernel';
import { toBinaryStl } from '../src/geometry/stl';
import type { SvgParser } from '../src/geometry/svg';
import type { MeshData } from '../src/geometry/types';

const FILES = {
  pacifico: '@fontsource/pacifico/files/pacifico-latin-400-normal.woff',
  roboto: '@fontsource/roboto/files/roboto-latin-400-normal.woff',
};

export async function loadTestFont(name: 'pacifico' | 'roboto'): Promise<Font> {
  return parse(await Bun.file(Bun.resolveSync(FILES[name], import.meta.dir)).arrayBuffer());
}

// linkedom has no viewportElement, which SVGLoader needs to resolve <use>.
export const svgParser: SvgParser = {
  parseFromString(text) {
    const document = new HeadlessParser().parseFromString(text, 'image/svg+xml') as unknown as Document;
    for (const use of document.querySelectorAll('use')) Object.assign(use, { viewportElement: document });
    return document;
  },
};

export function volume({ positions, indices }: MeshData): number {
  let sixfold = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3));
    sixfold += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return sixfold / 6;
}

export function volumeInside({ positions, indices }: MeshData, x: number, y: number, diameter: number, height: number): number {
  const { Manifold, Mesh } = kernel();
  return scoped((own) => {
    const solid = own(new Manifold(new Mesh({ numProp: 3, vertProperties: positions, triVerts: indices })));
    const pin = own(own(Manifold.cylinder(height, diameter / 2, diameter / 2, 32)).translate(x, y, 0));
    return own(solid.intersect(pin)).volume();
  });
}

export function badEdges(mesh: MeshData): number {
  const view = new DataView(toBinaryStl(mesh));
  const triangles = new Map<string, number>();
  for (let offset = 84; offset < view.byteLength; offset += 50) {
    const corners = [12, 24, 36].map((at) => [0, 4, 8].map((k) => Math.round(view.getFloat32(offset + at + k, true) * 1e4)).join());
    corners.forEach((from, i) => {
      const edge = [from, corners[(i + 1) % 3]].sort().join('|');
      triangles.set(edge, (triangles.get(edge) ?? 0) + 1);
    });
  }
  return [...triangles.values()].filter((count) => count !== 2).length;
}

export function largestPieceTop({ positions, indices }: MeshData): number {
  const { Manifold, Mesh } = kernel();
  return scoped((own) => {
    const solid = own(new Manifold(new Mesh({ numProp: 3, vertProperties: positions, triVerts: indices })));
    const pieces = solid.decompose().map(own);
    const largest = pieces.reduce((a, b) => (b.volume() > a.volume() ? b : a));
    return largest.boundingBox().max[1];
  });
}
