import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import type { MeshData } from './types';

export function toGeometry(m: MeshData): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(m.positions, 3));
  geometry.setIndex(new BufferAttribute(m.indices, 1));
  return geometry;
}

export function toBinaryStl(m: MeshData): ArrayBuffer {
  return new STLExporter().parse(new Mesh(toGeometry(m)), { binary: true }).buffer;
}
