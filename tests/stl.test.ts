import { beforeAll, expect, test } from 'bun:test';
import { buildModel } from '../src/geometry/build';
import { initKernel } from '../src/geometry/kernel';
import { toBinaryStl, toGeometry } from '../src/geometry/stl';
import { DEFAULTS, type MeshData } from '../src/geometry/types';
import { loadTestFont } from './helpers';

let solid: MeshData;

beforeAll(async () => {
  await initKernel();
  const params = { ...DEFAULTS.plate, frame: true };
  solid = buildModel(params, { font: await loadTestFont('roboto'), svg: null }).solid!;
});

test('binary STL length matches triangle count', () => {
  const buf = toBinaryStl(solid);
  expect(buf).toBeInstanceOf(ArrayBuffer);
  const tris = new DataView(buf).getUint32(80, true);
  expect(tris).toBe(solid.indices.length / 3);
  expect(buf.byteLength).toBe(84 + 50 * tris);
});

test('STL surface is watertight', () => {
  const view = new DataView(toBinaryStl(solid));
  const edges = new Map<string, number>();
  for (let offset = 84; offset < view.byteLength; offset += 50) {
    const corners = [12, 24, 36].map((at) => [0, 4, 8].map((k) => view.getFloat32(offset + at + k, true)).join());
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 3];
      const [key, direction]: [string, number] = from < to ? [from + '|' + to, 1] : [to + '|' + from, -1];
      edges.set(key, (edges.get(key) ?? 0) + direction);
    });
  }
  expect(edges.size).toBeGreaterThan(0);
  expect([...edges.values()].filter((balance) => balance !== 0)).toEqual([]);
});

test('geometry carries the mesh unchanged', () => {
  const geometry = toGeometry(solid);
  expect(geometry.getAttribute('position').array).toEqual(solid.positions);
  expect(geometry.getIndex()!.array).toEqual(solid.indices);
});
