import {
  BufferGeometry, DirectionalLight, EdgesGeometry, Group, HemisphereLight, LineBasicMaterial, LineSegments,
  Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { toGeometry } from '../geometry/stl';
import type { BuildResult, Params } from '../geometry/types';

export interface Preview { show(result: BuildResult | null, mode: Params['mode']): void }

const GRID_SIZE = 400;
const GRID_SQUARE = 10;
const EDGE_ANGLE = 30;
const VIEW_DIRECTION = new Vector3(0, -0.6, 0.8);
const VIEW_MARGIN = 1.25;
const REFIT_CHANGE = 0.3;

interface Fit { mode: Params['mode']; extent: number }

const extentOf = ({ x, y, z }: BuildResult['size']) => Math.max(x, y, z);

export function needsFit(fitted: Fit | null, mode: Params['mode'], size: BuildResult['size']): boolean {
  if (fitted?.mode !== mode) return true;
  return Math.abs(extentOf(size) - fitted.extent) > REFIT_CHANGE * fitted.extent;
}

// One segment per square: some drivers drop a line whose far end lies behind the camera.
function gridGeometry(): BufferGeometry {
  const steps = Array.from({ length: GRID_SIZE / GRID_SQUARE + 1 }, (_, i) => i * GRID_SQUARE - GRID_SIZE / 2);
  const points = steps.flatMap((fixed) => steps.slice(1).flatMap((end) => [
    new Vector3(end - GRID_SQUARE, fixed), new Vector3(end, fixed),
    new Vector3(fixed, end - GRID_SQUARE), new Vector3(fixed, end),
  ]));
  return new BufferGeometry().setFromPoints(points);
}

export function createPreview(container: HTMLElement): Preview {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const camera = new PerspectiveCamera(35, 1, 1, 10_000);
  camera.up.set(0, 0, 1);
  camera.position.copy(VIEW_DIRECTION).multiplyScalar(150);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 5;
  controls.maxDistance = 5000;

  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(-1, -1.5, 3);
  const model = new Group();
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x8a8f94, 1.6), sun, model);

  // Pushed back a little so the edges and the red loose pieces win over the solid they coincide with.
  const solidMaterial = new MeshStandardMaterial({ flatShading: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  const looseMaterial = new MeshStandardMaterial({ flatShading: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const edgeMaterial = new LineBasicMaterial();
  const gridMaterial = new LineBasicMaterial();
  const grid = new LineSegments(gridGeometry(), gridMaterial);
  grid.position.z = -0.05;
  scene.add(grid);

  let frame = 0;
  const redraw = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
    });
  };
  controls.addEventListener('change', redraw);

  const applyColours = () => {
    const styles = getComputedStyle(container);
    const colour = (name: string) => styles.getPropertyValue(name).trim();
    solidMaterial.color.set(colour('--filament'));
    edgeMaterial.color.set(colour('--filament-edge'));
    looseMaterial.color.set(colour('--loose'));
    gridMaterial.color.set(colour('--grid-line'));
    redraw();
  };
  applyColours();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyColours);

  const resize = () => {
    const { clientWidth, clientHeight } = container;
    if (clientWidth === 0 || clientHeight === 0) return;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    redraw();
  };
  resize();
  new ResizeObserver(resize).observe(container);

  const fitCamera = (size: BuildResult['size']) => {
    const half = new Vector3(size.x / 2, size.y / 2, size.z / 2);
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new Vector3(x, y, z).multiply(half))));
    const right = new Vector3(1, 0, 0);
    const up = new Vector3().crossVectors(VIEW_DIRECTION, right);
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    const distance = Math.max(...corners.map((corner) => corner.dot(VIEW_DIRECTION)
      + Math.max(Math.abs(corner.dot(right)) / (tanV * camera.aspect), Math.abs(corner.dot(up)) / tanV)));
    controls.target.set(0, 0, half.z);
    camera.position.copy(VIEW_DIRECTION).multiplyScalar(distance * VIEW_MARGIN).add(controls.target);
    controls.update();
  };

  let fitted: Fit | null = null;
  return {
    show(result, mode) {
      for (const child of [...model.children] as (Mesh | LineSegments)[]) child.geometry.dispose();
      model.clear();
      if (result?.solid) {
        const solid = toGeometry(result.solid);
        model.add(new Mesh(solid, solidMaterial), new LineSegments(new EdgesGeometry(solid, EDGE_ANGLE), edgeMaterial));
        if (result.loose) model.add(new Mesh(toGeometry(result.loose), looseMaterial));
        if (needsFit(fitted, mode, result.size)) {
          fitCamera(result.size);
          fitted = { mode, extent: extentOf(result.size) };
        }
      }
      redraw();
    },
  };
}
