export type Vec2 = [number, number];
export type Polygons = Vec2[][];
export interface MeshData { positions: Float32Array; indices: Uint32Array }
export type WarningCode = 'empty' | 'loose-pieces' | 'thin-features' | 'missing-glyph' | 'no-accent' | 'svg-skipped' | 'svg-empty' | 'text-off-plate' | 'no-room-for-hole' | 'backing-too-thick';
export interface Warning { code: WarningCode; message: string }
export type Anchor = 'none' | 'left' | 'top';
export interface TextParams { text: string; capHeight: number; fillGaps: number; thicken: number; nozzle: number }
export interface Decoration { place: 'left' | 'right' | 'above'; size: number; dx: number; dy: number }
export interface PlateParams {
  mode: 'plate'; text: TextParams; thickness: number; raise: number; padding: number; radius: number;
  frame: boolean; frameWidth: number; hole: Anchor; holeDiameter: number;
  outline: 'rect' | 'svg'; outlineWidth: number | null; textDx: number; textDy: number; decoration: Decoration | null;
}
export interface LettersParams {
  mode: 'letters'; text: TextParams; thickness: number; ring: Anchor; holeDiameter: number; ringWall: number; ringDy: number;
  backing: boolean; backingGrow: number; backingThickness: number; decoration: Decoration | null;
}
export interface StandaloneParams { mode: 'standalone'; width: number; thickness: number; ring: Anchor; holeDiameter: number; ringWall: number }
export type Params = PlateParams | LettersParams | StandaloneParams;
export interface Assets { font: import('opentype.js').Font | null; svg: Polygons | null }
export interface BuildResult { solid: MeshData | null; loose: MeshData | null; pieces: number; size: { x: number; y: number; z: number }; warnings: Warning[] }

export const DEFAULT_DECORATION: Decoration = { place: 'left', size: 10, dx: 0, dy: 0 };

const text: TextParams = { text: 'Noel', capHeight: 12, fillGaps: 0.3, thicken: 0, nozzle: 0.4 };

export const DEFAULTS: { text: TextParams; plate: PlateParams; letters: LettersParams; standalone: StandaloneParams } = {
  text,
  plate: {
    mode: 'plate', text, thickness: 2, raise: 1, padding: 4, radius: 3,
    frame: false, frameWidth: 1.2, hole: 'left', holeDiameter: 4,
    outline: 'rect', outlineWidth: null, textDx: 0, textDy: 0, decoration: null,
  },
  letters: {
    mode: 'letters', text, thickness: 3, ring: 'left', holeDiameter: 4, ringWall: 1.6, ringDy: 0,
    backing: false, backingGrow: 1.5, backingThickness: 1, decoration: null,
  },
  standalone: { mode: 'standalone', width: 40, thickness: 3, ring: 'top', holeDiameter: 4, ringWall: 1.6 },
};
