import type { Manifold } from 'manifold-3d';
import { kernel, scoped } from './kernel';
import { buildLetters } from './letters';
import { buildPlate } from './plate';
import { buildStandalone } from './standalone';
import { DEFAULT_DECORATION, DEFAULTS, type Assets, type BuildResult, type MeshData, type Params, type Warning } from './types';

const LIMITS: Record<string, [min: number, max: number]> = {
  capHeight: [3, 200],
  fillGaps: [0, 10],
  thicken: [0, 10],
  nozzle: [0.1, 5],
  thickness: [0.4, 100],
  raise: [0.2, 100],
  padding: [0, 100],
  radius: [0, 500],
  frameWidth: [0.4, 50],
  holeDiameter: [1, 100],
  ringWall: [0.8, 50],
  ringDy: [-500, 500],
  backingGrow: [0.2, 50],
  backingThickness: [0.2, 100],
  width: [5, 500],
  outlineWidth: [5, 500],
  textDx: [-500, 500],
  textDy: [-500, 500],
  size: [1, 500],
  dx: [-500, 500],
  dy: [-500, 500],
};

function clampNumbers<T extends object>(values: T, defaults: object): T {
  const clamped = Object.entries(values).map(([key, value]) => {
    if (typeof value !== 'number') return [key, value];
    if (!Number.isFinite(value)) return [key, defaults[key as keyof typeof defaults]];
    const [min, max] = LIMITS[key];
    return [key, Math.min(max, Math.max(min, value))];
  });
  return Object.fromEntries(clamped);
}

export function clampParams<P extends Params>(p: P): P {
  const clamped = clampNumbers(p, DEFAULTS[p.mode]);
  if ('text' in clamped) clamped.text = clampNumbers(clamped.text, DEFAULTS.text);
  if ('decoration' in clamped && clamped.decoration) {
    clamped.decoration = clampNumbers(clamped.decoration, DEFAULT_DECORATION);
  }
  return clamped;
}

function buildMode(p: Params, a: Assets): { solid: Manifold; warnings: Warning[] } {
  if (p.mode === 'plate') return buildPlate(p, a);
  if (p.mode === 'letters') return buildLetters(p, a);
  return buildStandalone(p, a);
}

function loosePieces(p: Params, pieces: number): Warning {
  const sentences = [`The model is in ${pieces} separate pieces.`];
  if (p.mode === 'letters') {
    sentences.push(`${p.backing ? 'Use a wider backing' : 'Turn on the backing'} or thicken the strokes to join them.`);
  }
  if (p.mode === 'plate') {
    sentences.push(`Use ${p.outline === 'svg' ? 'a wider plate' : 'more padding or a smaller corner radius'} to join them.`);
  }
  if (p.mode !== 'standalone' && p.decoration) {
    sentences.push(`Move the decoration ${p.mode === 'plate' ? 'onto the plate' : 'so it touches the letters'}.`);
  }
  return { code: 'loose-pieces', message: sentences.join(' ') };
}

function toMeshData(solid: Manifold): MeshData {
  const { vertProperties, triVerts } = solid.getMesh();
  return { positions: new Float32Array(vertProperties), indices: new Uint32Array(triVerts) };
}

export function buildModel(params: Params, assets: Assets): BuildResult {
  return scoped((own) => {
    const { solid: raw, warnings } = buildMode(clampParams(params), assets);
    own(raw);
    if (raw.isEmpty()) return { solid: null, loose: null, pieces: 0, size: { x: 0, y: 0, z: 0 }, warnings };

    const { min, max } = raw.boundingBox();
    const solid = own(raw.translate(-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]));
    const pieces = solid.decompose().map(own);
    const [, ...rest] = pieces
      .map((piece) => ({ piece, volume: piece.volume() }))
      .sort((a, b) => b.volume - a.volume)
      .map(({ piece }) => piece);
    const loose = rest.length > 0 ? toMeshData(own(kernel().Manifold.union(rest))) : null;

    return {
      solid: toMeshData(solid),
      loose,
      pieces: pieces.length,
      size: { x: max[0] - min[0], y: max[1] - min[1], z: max[2] - min[2] },
      warnings: loose ? [...warnings, loosePieces(params, pieces.length)] : warnings,
    };
  });
}
