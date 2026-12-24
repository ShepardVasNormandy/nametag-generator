# Nametag Generator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local browser page that turns a name (and optionally an SVG) into a watertight binary STL name tag, with a live 3D preview.

**Architecture:** A pure geometry module (parameters and parsed assets in, mesh and warnings out) does all 2D work with Manifold `CrossSection`, extrudes, and unions into one `Manifold`. The UI is a thin form that holds state, calls the geometry module, shows the mesh with Three.js and downloads the STL. The geometry module never touches the DOM, so it is tested headless with `bun test`.

**Tech Stack:** Bun, Vite, TypeScript, opentype.js, manifold-3d (WASM), three (preview, `STLExporter`, `SVGLoader`), Fontsource font packages.

**Spec:** `docs/superpowers/specs/2026-12-23-nametag-generator-design.md`

## Global Constraints

- All lengths are millimetres. STL: binary, Z up, bottom face at Z = 0, centred in X/Y.
- Every exported STL is one watertight solid, unless the user was warned about loose pieces.
- Curves are flattened to within 0.05 mm.
- `fonts/` at the project root is gitignored (keep `fonts/.gitkeep`). Never commit, copy into `src/`, or bundle a font from it. The Awesome font is personal-use only, no redistribution.
- Text joins rely on glyph overlap only. No OpenType shaping beyond what opentype.js does by default.
- Glyph contours may wind either way and may self-intersect: always build text regions with the non-zero fill rule.
- No DOM, `window` or `document` access under `src/geometry/`.
- Before using any opentype.js, manifold-3d, three or Vite API, look it up with Context7 (`/opentypejs/opentype.js`, `/elalish/manifold`, `/mrdoob/three.js`). Manifold 4 removed `FillRule` and `CrossSection.ofPolygons`; use `CrossSection.nonZero(polys)` and `new CrossSection(polys)`. Free WASM objects as the docs require.
- No code comments unless a line would otherwise mislead.
- Commit steps run only if the owner has agreed to `git init` for this project. Otherwise skip them.
- No accented names are required. A warning is enough when a font lacks an accent.

## Review Focus

1. Empty or whitespace-only text: no crash, no download of an empty file; result carries an `empty` warning. (Task 3)
2. A character the font has no glyph for (emoji, œ in Awesome): the rest of the name still builds; a `missing-glyph` warning names the character. (Task 6, built on Task 1)
3. Numbers that make no sense (0, negative, NaN, a hole wider than the plate): values are clamped to the minimums in `clampParams`; the build never throws. (Task 3)
4. An SVG with no usable shapes, no `viewBox`, or zero area: `svg-empty` warning, no crash. (Task 5)
5. A name with a space in letters-only mode ("Tante Lou"): builds, reports loose pieces, and one piece with backing on. (Task 4)

---

## File Structure

| File | Responsibility |
|---|---|
| `src/geometry/types.ts` | All shared types and defaults |
| `src/geometry/kernel.ts` | Load Manifold WASM once |
| `src/geometry/outline.ts` | Font text to flattened polygons in mm |
| `src/geometry/region.ts` | 2D operations on `CrossSection` |
| `src/geometry/svg.ts` | SVG text to polygons |
| `src/geometry/build.ts` | `buildModel`: dispatch, clamp, finalise, warnings |
| `src/geometry/plate.ts`, `letters.ts`, `standalone.ts` | One mode each |
| `src/geometry/stl.ts` | `MeshData` to `BufferGeometry` and binary STL |
| `src/fonts/catalog.ts` | Bundled and local font list, loading, glyph warnings |
| `src/ui/state.ts` | Form state, localStorage, file name |
| `src/ui/form.ts`, `src/ui/preview.ts`, `src/main.ts`, `src/style.css`, `index.html` | The page |
| `tests/*.test.ts` | Headless tests, one file per geometry file |

Shared types, defined in Task 1 and used everywhere:

```ts
export type Vec2 = [number, number];
export type Polygons = Vec2[][];
export interface MeshData { positions: Float32Array; indices: Uint32Array }
export type WarningCode = 'empty' | 'loose-pieces' | 'thin-features' | 'missing-glyph' | 'no-accent' | 'svg-skipped' | 'svg-empty';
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
```

Defaults (`DEFAULTS` in `types.ts`), from the spec: capHeight 12, fillGaps 0.3, thicken 0, nozzle 0.4; plate thickness 2, raise 1, padding 4, radius 3, frame false, frameWidth 1.2, hole 'left', holeDiameter 4; letters thickness 3, ring 'left', ringWall 1.6, ringDy 0, backing false, backingGrow 1.5, backingThickness 1; standalone width 40, thickness 3, ring 'top'.

---

### Task 1: Project, kernel, text outlines

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `fonts/.gitkeep`, `index.html` (empty shell), `src/geometry/types.ts`, `src/geometry/kernel.ts`, `src/geometry/outline.ts`, `tests/helpers.ts`
- Test: `tests/outline.test.ts`

**Interfaces:**
- Produces: the types above; `initKernel(): Promise<void>`; `kernel(): ManifoldToplevel` (throws if not initialised); `textToPolygons(font: Font, text: string, capHeight: number, tolerance?: number): { polygons: Polygons; missing: string[] }` with y up, baseline at y = 0, text starting at x = 0; `tests/helpers.ts` exports `loadTestFont(name: 'pacifico' | 'roboto'): Promise<Font>`.

- [ ] **Step 1: Scaffold.** `bun init`-style TypeScript project with Vite. Dependencies: `opentype.js`, `manifold-3d`, `three`, `@fontsource/pacifico`, `@fontsource/roboto`, `@fontsource/merriweather`; dev: `vite`, `typescript`, `@types/three`, `@types/opentype.js`. Scripts: `dev`, `build`, `test` (`bun test`). `.gitignore`: `node_modules`, `dist`, `fonts/*`, `!fonts/.gitkeep`.
- [ ] **Step 2: Check the font format.** Confirm `opentype.parse` loads a Fontsource `.woff` file under Bun. If it does not, download the TTFs for Pacifico, Roboto (400, 700, 400 italic) and Merriweather (400, 700, 400 italic) from the `google/fonts` repository into `src/fonts/bundled/` with their licence files, and use those everywhere instead. Record which path was taken at the top of `src/fonts/catalog.ts` later.
- [ ] **Step 3: Write failing tests** in `tests/outline.test.ts`:

```ts
test('capital height matches request', async () => {
  const { polygons } = textToPolygons(await loadTestFont('roboto'), 'H', 12);
  const ys = polygons.flat().map(p => p[1]);
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(12, 1);
  expect(Math.min(...ys)).toBeCloseTo(0, 1);
});
test('empty text gives no polygons', async () => {
  expect(textToPolygons(await loadTestFont('roboto'), '   ', 12).polygons).toEqual([]);
});
test('missing glyphs are reported and skipped', async () => {
  const r = textToPolygons(await loadTestFont('roboto'), 'A\u{1F384}B', 12);
  expect(r.missing).toEqual(['\u{1F384}']);
  expect(r.polygons.length).toBeGreaterThan(0);
});
test('curves are flattened within tolerance', async () => {
  const fine = textToPolygons(await loadTestFont('roboto'), 'O', 12, 0.01).polygons.flat().length;
  const coarse = textToPolygons(await loadTestFont('roboto'), 'O', 12, 0.5).polygons.flat().length;
  expect(fine).toBeGreaterThan(coarse);
});
```

- [ ] **Step 4: Run** `bun test tests/outline.test.ts`. Expected: FAIL, `textToPolygons` not defined.
- [ ] **Step 5: Implement.** Scale = `capHeight / H`, where H is the font's OS/2 cap height, or the bounding-box height of the "H" glyph when that is absent or 0. Use `font.getPath` with kerning on and flip y. Flatten quadratic and cubic segments by recursive subdivision until the chord error is under `tolerance` (default 0.05). A glyph is missing when `font.charToGlyph(ch).index === 0`. `kernel.ts` loads the manifold-3d module once and calls its setup.
- [ ] **Step 6: Run** the same command. Expected: PASS.
- [ ] **Step 7: Commit** `feat: project scaffold and text outlines`.

### Task 2: 2D region operations

**Files:**
- Create: `src/geometry/region.ts`
- Test: `tests/region.test.ts`

**Interfaces:**
- Consumes: `kernel()`, `Polygons`.
- Produces (all take and return Manifold `CrossSection`):
  - `toRegion(polys: Polygons): CrossSection` (non-zero fill)
  - `closeGaps(r: CrossSection, gap: number): CrossSection` (offset +gap/2 then −gap/2, round joins; identity when gap ≤ 0)
  - `grow(r: CrossSection, d: number): CrossSection` (round joins; identity when d = 0)
  - `prepareText(polys: Polygons, t: TextParams): CrossSection` (toRegion, closeGaps(fillGaps), grow(thicken))
  - `countPieces(r: CrossSection): number`
  - `hasThinFeatures(r: CrossSection, nozzle: number): boolean` (true when shrinking by nozzle/2 changes the piece count or empties the region)
  - `roundedRect(w: number, h: number, radius: number): CrossSection` (centred; radius clamped to min(w, h)/2)
  - `disc(d: number): CrossSection`, `ring(holeD: number, wall: number): CrossSection`
  - `bounds(r: CrossSection): { min: Vec2; max: Vec2 }`

- [ ] **Step 1: Write failing tests** (`beforeAll(initKernel)`):

```ts
const sq = (x: number, y: number, s: number): Vec2[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
test('opposite winding still fills', () => {
  expect(toRegion([sq(0, 0, 10).reverse()]).area()).toBeCloseTo(100, 3);
});
test('closeGaps bridges a 0.2 gap but not a 1.0 gap', () => {
  expect(countPieces(closeGaps(toRegion([sq(0, 0, 5), sq(5.2, 0, 5)]), 0.3))).toBe(1);
  expect(countPieces(closeGaps(toRegion([sq(0, 0, 5), sq(6, 0, 5)]), 0.3))).toBe(2);
});
test('thin bridge is flagged', () => {
  const bridge: Vec2[] = [[5, 2.4], [8, 2.4], [8, 2.6], [5, 2.6]];
  expect(hasThinFeatures(toRegion([sq(0, 0, 5), bridge, sq(8, 0, 5)]), 0.4)).toBe(true);
  expect(hasThinFeatures(toRegion([sq(0, 0, 5)]), 0.4)).toBe(false);
});
test('roundedRect size and clamped radius', () => {
  const b = bounds(roundedRect(40, 10, 99));
  expect(b.max[0] - b.min[0]).toBeCloseTo(40, 2);
  expect(b.max[1] - b.min[1]).toBeCloseTo(10, 2);
});
test('ring has a hole', () => {
  expect(ring(4, 1.6).area()).toBeCloseTo(Math.PI * (3.6 ** 2 - 2 ** 2), 0);
});
```

- [ ] **Step 2: Run** `bun test tests/region.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with `CrossSection` methods (`nonZero`, `offset`, `decompose`, `area`, `bounds`, `circle`). Circular segments fine enough for 0.05 mm chord error.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: 2D region operations`.

### Task 3: Plate mode, buildModel, STL

**Files:**
- Create: `src/geometry/plate.ts`, `src/geometry/build.ts`, `src/geometry/stl.ts`
- Test: `tests/plate.test.ts`, `tests/stl.test.ts`

**Interfaces:**
- Consumes: Task 1 and 2 exports.
- Produces:
  - `clampParams<P extends Params>(p: P): P`. Minimums: capHeight 3, thickness 0.4, raise 0.2, padding 0, radius 0, frameWidth 0.4, holeDiameter 1, ringWall 0.8, backingGrow 0.2, backingThickness 0.2, width 5, nozzle 0.1, fillGaps 0, thicken 0. NaN or non-finite becomes the default.
  - `buildModel(params: Params, assets: Assets): BuildResult` (sync, needs `initKernel`). Never throws on user input. Centres the solid in X/Y, puts its bottom at Z = 0, fills `size` from the bounding box, `pieces` from `decompose()`. `loose` = union of every component except the largest by volume, or null.
  - `buildPlate(p: PlateParams, a: Assets): { solid: Manifold; warnings: Warning[] }` (same shape later for the other modes).
  - `toGeometry(m: MeshData): THREE.BufferGeometry`, `toBinaryStl(m: MeshData): ArrayBuffer` (via `STLExporter`, `{ binary: true }`).
- Plate geometry: text region T from `prepareText`. Rect outline = T's bounding box plus `padding` on each side; when `frame` is on, padding is measured from the inside of the frame. Hole 'left' adds `holeDiameter + padding` to the left of the text; 'top' adds it above, hole centred in X. Plate = outline extruded `thickness` minus the hole. Text and frame (outline minus outline grown by −frameWidth) are extruded from Z = 0 to `thickness + raise` and unioned, so no coincident faces. `thin-features` warning when `hasThinFeatures(T, nozzle)`. `empty` warning and `solid: null` when the text has no polygons and there is no SVG outline.

- [ ] **Step 1: Write failing tests.** `plate(over)` is a test helper returning `DEFAULTS` plate params with overrides, text "Noel", font Roboto.

```ts
test('default plate is one solid of the right height', async () => {
  const r = buildModel(plate({}), { font: await loadTestFont('roboto'), svg: null });
  expect(r.pieces).toBe(1);
  expect(r.size.z).toBeCloseTo(3, 2);
  expect(r.warnings).toEqual([]);
});
test('plate height tracks capital height and padding', async () => {
  const r = buildModel(plate({ hole: 'none', padding: 4 }), { font: await loadTestFont('roboto'), svg: null });
  expect(r.size.y).toBeGreaterThan(12 + 8 - 0.1);
});
test('frame adds its width on each side', async () => {
  const a = buildModel(plate({ hole: 'none' }), assets);
  const b = buildModel(plate({ hole: 'none', frame: true, frameWidth: 1.2 }), assets);
  expect(b.size.x - a.size.x).toBeCloseTo(2.4, 1);
});
test('hole removes material', async () => {
  // volume with hole 'left' at same outer size is smaller than a solid plate of that size
});
test('empty text', async () => {
  const r = buildModel(plate({ text: { ...DEFAULTS.text, text: '  ' } }), assets);
  expect(r.solid).toBeNull();
  expect(r.warnings.map(w => w.code)).toEqual(['empty']);
});
test('nonsense numbers never throw', async () => {
  for (const v of [0, -5, NaN, 1e6]) {
    expect(() => buildModel(plate({ thickness: v, holeDiameter: v, radius: v, padding: v }), assets)).not.toThrow();
  }
});
test('binary STL length matches triangle count', async () => {
  const r = buildModel(plate({}), assets);
  const buf = toBinaryStl(r.solid!);
  const tris = new DataView(buf).getUint32(80, true);
  expect(tris).toBe(r.solid!.indices.length / 3);
  expect(buf.byteLength).toBe(84 + 50 * tris);
});
test('model sits on Z = 0 and is centred', async () => { /* min z ≈ 0, |min x + max x| < 0.01, same for y */ });
```

Write the two commented tests out in full with those assertions.

- [ ] **Step 2: Run** `bun test tests/plate.test.ts tests/stl.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `clampParams`, `buildPlate`, `buildModel` (plate branch; the other modes return an `empty` warning for now), `stl.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: plate mode and STL export`.

### Task 4: Letters-only mode

**Files:**
- Create: `src/geometry/letters.ts`
- Modify: `src/geometry/build.ts` (dispatch)
- Test: `tests/letters.test.ts`

**Interfaces:**
- Consumes: Task 2 and 3 exports.
- Produces: `buildLetters(p: LettersParams, a: Assets): { solid: Manifold; warnings: Warning[] }`.
- Geometry: T extruded `thickness`. Ring (`ring(holeDiameter, ringWall)`) extruded `thickness`; 'left': centre at x = T.min.x − holeDiameter/2, y = mid cap height + ringDy, so the wall overlaps the first letter; 'top': centre above the text's horizontal middle, overlapping by the wall width. The ring hole is cut through everything, backing included. Backing = `grow(T ∪ ring outline, backingGrow)` extruded `backingThickness`, unioned. `loose-pieces` warning when the result has more than one component; its message suggests the backing or stroke thickening. `thin-features` as in plate.

- [ ] **Step 1: Write failing tests** (`letters(over)` helper, font Pacifico unless stated):

```ts
test('joined script word is one piece', async () => {
  const r = buildModel(letters({ text: txt('Noel') }), pacifico);
  expect(r.pieces).toBe(1);
  expect(r.size.z).toBeCloseTo(3, 2);
});
test('i-dot is a loose piece without backing', async () => {
  const r = buildModel(letters({ text: txt('Mimi') }), pacifico);
  expect(r.pieces).toBeGreaterThan(1);
  expect(r.loose).not.toBeNull();
  expect(r.warnings.map(w => w.code)).toContain('loose-pieces');
});
test('backing makes it one piece', async () => {
  const r = buildModel(letters({ text: txt('Mimi'), backing: true }), pacifico);
  expect(r.pieces).toBe(1);
  expect(r.loose).toBeNull();
});
test('two words: loose without backing, one piece with a wide backing', async () => {
  expect(buildModel(letters({ text: txt('Tante Lou') }), pacifico).pieces).toBeGreaterThan(1);
  expect(buildModel(letters({ text: txt('Tante Lou'), backing: true, backingGrow: 3 }), pacifico).pieces).toBe(1);
});
test('ring adds width on the left and keeps one piece', async () => {
  const a = buildModel(letters({ text: txt('Noel'), ring: 'none' }), pacifico);
  const b = buildModel(letters({ text: txt('Noel'), ring: 'left' }), pacifico);
  expect(b.size.x).toBeGreaterThan(a.size.x + 3);
  expect(b.pieces).toBe(1);
});
test('unjoined sans letters are reported loose', async () => {
  expect(buildModel(letters({ text: txt('Noel') }), roboto).pieces).toBe(4);
});
```

- [ ] **Step 2: Run** `bun test tests/letters.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS. If "Tante Lou" with backingGrow 3 is still two pieces, the word gap at 12 mm is wider than 6 mm: raise the test's grow to half the measured gap plus 0.5 and note the value.
- [ ] **Step 5: Commit** `feat: letters-only mode`.

### Task 5: SVG input, standalone, decoration, outline

**Files:**
- Create: `src/geometry/svg.ts`, `src/geometry/standalone.ts`
- Modify: `src/geometry/plate.ts`, `src/geometry/letters.ts`, `src/geometry/build.ts`
- Test: `tests/svg.test.ts`

**Interfaces:**
- Produces:
  - `parseSvg(svgText: string): { polygons: Polygons; skipped: string[] }`. Pure string in; y flipped to y up; polygons in SVG user units. Fills become polygons; strokes become polygons at their stroke width; a shape with both gives both. `skipped` lists element names ignored: `text`, `image`, `mask`, `clipPath`, gradients as fills (shape kept, filled solid).
  - `fitToWidth(polys: Polygons, width: number): Polygons`, `fitToHeight(polys: Polygons, height: number): Polygons` (uniform scale, min corner at origin).
  - `silhouette(r: CrossSection): CrossSection` (holes filled: keep only outer contours).
  - `buildStandalone(p: StandaloneParams, a: Assets): { solid: Manifold; warnings: Warning[] }`.
- Use Three.js `SVGLoader.parse` plus `SVGLoader.createShapes` and `SVGLoader.pointsToStroke` if they run under Bun without a DOM (they need `DOMParser`). If they do not, add `linkedom` as the parser for tests and pass the browser's own `DOMParser` at runtime through an optional second argument `parseSvg(svgText, parser?)`.
- `Assets.svg` holds `parseSvg(...).polygons`; `svg-skipped` warnings are raised by the UI from `skipped`. `svg-empty` is raised by `buildModel` when a mode needs the SVG and it is null, empty or has zero area.
- Decoration (plate and letters): SVG scaled with `fitToHeight(size)`, placed left or right of the text with its vertical middle on the mid cap height, or above centred, with a 1 mm gap in plate mode and a 0.5 mm overlap in letters mode, then moved by `dx`, `dy`. It is unioned into the text region before everything else, so plate size, frame, backing and piece count include it.
- Plate with `outline: 'svg'`: outline = `silhouette` of the SVG, scaled to `outlineWidth`; when `outlineWidth` is null, scaled so its bounding box contains the text box plus padding. Text is centred on the outline's bounding box, then moved by `textDx`, `textDy`. Frame = outline minus `grow(outline, −frameWidth)`. Hole position: 'left' or 'top' sits `padding` inside the outline's bounding box edge.
- Standalone: region scaled with `fitToWidth(width)`, extruded `thickness`; ring 'top' or 'left' overlaps the bounding box edge by the wall width.

- [ ] **Step 1: Write failing tests:**

```ts
const svg = (body: string, vb = '0 0 100 100') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;
test('filled rect', () => {
  const r = toRegion(parseSvg(svg('<rect x="10" y="10" width="20" height="30"/>')).polygons);
  expect(r.area()).toBeCloseTo(600, 0);
});
test('stroke-only line becomes a band', () => {
  const r = toRegion(parseSvg(svg('<path d="M0 50 H100" fill="none" stroke="#000" stroke-width="4"/>')).polygons);
  expect(r.area()).toBeGreaterThan(380);
  expect(r.area()).toBeLessThan(420);
});
test('transform is applied', () => {
  const b = bounds(toRegion(parseSvg(svg('<g transform="translate(50 0)"><rect width="10" height="10"/></g>')).polygons));
  expect(b.min[0]).toBeCloseTo(50, 2);
});
test('unsupported elements are listed', () => {
  expect(parseSvg(svg('<text x="0" y="10">hi</text><rect width="5" height="5"/>')).skipped).toContain('text');
});
test('no shapes, no viewBox, garbage', () => {
  expect(parseSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>').polygons).toEqual([]);
  expect(parseSvg('not svg at all').polygons).toEqual([]);
  const r = buildModel({ ...DEFAULTS.standalone }, { font: null, svg: [] });
  expect(r.solid).toBeNull();
  expect(r.warnings.map(w => w.code)).toEqual(['svg-empty']);
});
test('standalone width and thickness', () => {
  const polys = parseSvg(svg('<circle cx="50" cy="50" r="40"/>')).polygons;
  const r = buildModel({ ...DEFAULTS.standalone, width: 40, thickness: 3, ring: 'none' }, { font: null, svg: polys });
  expect(r.size.x).toBeCloseTo(40, 1);
  expect(r.size.z).toBeCloseTo(3, 2);
  expect(r.pieces).toBe(1);
});
test('svg outline plate honours outlineWidth and stays one piece', async () => { /* star polygon, outlineWidth 60 → size.x ≈ 60, pieces 1, size.z ≈ 3 */ });
test('donut outline is filled', () => { /* silhouette of ring region has area of the full disc */ });
test('decoration widens a plate', async () => { /* plate with decoration right, size 10 → size.x grows by ≥ 10 */ });
test('decoration in letters mode joins when overlapping', async () => { /* letters "Noel" + circle decoration right → pieces 1 */ });
```

Write the four commented tests out in full with those assertions.

- [ ] **Step 2: Run** `bun test tests/svg.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun test`. Expected: all PASS, earlier tasks included.
- [ ] **Step 5: Commit** `feat: SVG input, standalone mode, decoration and outline`.

### Task 6: Font catalog and glyph warnings

**Files:**
- Create: `src/fonts/catalog.ts`
- Test: `tests/catalog.test.ts`

**Interfaces:**
- Produces:
  - `type FontStyle = 'regular' | 'bold' | 'italic'`
  - `interface FontEntry { family: string; source: 'bundled' | 'local' | 'upload'; styles: Partial<Record<FontStyle, string>> }` (values are URLs)
  - `listFonts(): FontEntry[]`: Pacifico (regular), Roboto and Merriweather (regular, bold, italic), then every `.ttf`/`.otf` in `/fonts` via `import.meta.glob('/fonts/*.{ttf,otf}', { query: '?url', import: 'default', eager: true })`.
  - `groupLocalFonts(fileNames: string[]): FontEntry[]` (pure): family = file name without extension; a trailing `-Bold`, `-Italic`, ` Bold`, ` Italic` (case-insensitive) maps to that style of the same family; when both `X.ttf` and `X.otf` exist, keep the `.ttf`.
  - `loadFont(url: string): Promise<Font>`, `parseFontFile(buf: ArrayBuffer): Font` (throws `Error('not a font file')` on bad input).
  - `glyphWarnings(font: Font, text: string): Warning[]`: one `missing-glyph` warning listing characters with no glyph; one `no-accent` warning listing characters whose NFD base letter exists and whose glyph path commands equal the base letter's.

- [ ] **Step 1: Write failing tests:**

```ts
test('grouping', () => {
  expect(groupLocalFonts(['Awesome.otf', 'Awesome.ttf', 'Foo-Bold.ttf', 'Foo.ttf'])).toEqual([
    { family: 'Awesome', source: 'local', styles: { regular: expect.stringContaining('Awesome.ttf') } },
    { family: 'Foo', source: 'local', styles: { regular: expect.stringContaining('Foo.ttf'), bold: expect.stringContaining('Foo-Bold.ttf') } },
  ]);
});
test('missing glyph is named', async () => {
  const w = glyphWarnings(await loadTestFont('roboto'), 'A\u{1F384}');
  expect(w).toHaveLength(1);
  expect(w[0].code).toBe('missing-glyph');
  expect(w[0].message).toContain('\u{1F384}');
});
test('real accents raise nothing', async () => {
  expect(glyphWarnings(await loadTestFont('roboto'), 'Hélène')).toEqual([]);
});
test('bad font file', () => {
  expect(() => parseFontFile(new TextEncoder().encode('nope').buffer)).toThrow('not a font file');
});
```

Add one test that runs only when `fonts/Awesome.ttf` exists (`test.skipIf`): `glyphWarnings(awesome, 'Hélène')` has code `no-accent` and mentions `é` and `è`.

- [ ] **Step 2: Run** `bun test tests/catalog.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: font catalog and glyph warnings`.

### Task 7: The page

**Files:**
- Create: `src/ui/state.ts`, `src/ui/form.ts`, `src/ui/preview.ts`, `src/main.ts`, `src/style.css`
- Modify: `index.html`
- Test: `tests/state.test.ts`

**Interfaces:**
- Consumes: `buildModel`, `initKernel`, `parseSvg`, `toGeometry`, `toBinaryStl`, catalog exports, `DEFAULTS`.
- Produces:
  - `interface AppState { mode: Params['mode']; fontFamily: string; fontStyle: FontStyle; svgRole: 'none' | 'decoration' | 'outline'; text: TextParams; plate: Omit<PlateParams, 'mode' | 'text'>; letters: Omit<LettersParams, 'mode' | 'text'>; standalone: Omit<StandaloneParams, 'mode'> }`
  - `defaultState(): AppState`, `loadState(raw: string | null): AppState` (merges over defaults; bad JSON gives defaults), `saveState(s: AppState): string`, storage key `nametag-generator:v1`.
  - `toParams(s: AppState): Params` (applies `svgRole`: 'outline' sets `outline: 'svg'`, 'decoration' sets `decoration`, otherwise rect and null).
  - `fileName(s: AppState): string`: lower-case, diacritics stripped, non-alphanumerics to `-`, trimmed; `<text>-<mode>.stl`; standalone uses the uploaded SVG's base name; empty gives `nametag-<mode>.stl`. "Noel" in plate mode gives `noel-plate.stl`.
- Page: form on the left, preview on the right, dimensions (`W × H × D mm`, one decimal) and warnings under the preview, one "Download STL" button, disabled when `solid` is null. Controls per mode exactly as the spec's Design section lists them; only the active mode's controls are shown. The style control lists only the styles the family has. "Upload font" and "Upload SVG" file inputs; uploads stay in memory. Rebuild on input, debounced 150 ms. Preview: orbit controls, the solid in one colour, `loose` in red, camera refit when the mode changes. SVG and font parse errors show as a warning line; they never throw to the console uncaught.
- Styling: plain, readable, no framework. Load the `frontend-design` skill for the look if available.

- [ ] **Step 1: Write failing tests** in `tests/state.test.ts`:

```ts
test('file names', () => {
  expect(fileName({ ...defaultState(), text: { ...DEFAULTS.text, text: 'Noel' } })).toBe('noel-plate.stl');
  expect(fileName({ ...defaultState(), mode: 'letters', text: { ...DEFAULTS.text, text: ' Tante  Lou! ' } })).toBe('tante-lou-letters.stl');
  expect(fileName({ ...defaultState(), text: { ...DEFAULTS.text, text: '' } })).toBe('nametag-plate.stl');
});
test('state survives a round trip and bad input', () => {
  const s = { ...defaultState(), mode: 'letters' as const };
  expect(loadState(saveState(s))).toEqual(s);
  expect(loadState('{oops')).toEqual(defaultState());
  expect(loadState(JSON.stringify({ mode: 'letters' })).plate).toEqual(defaultState().plate);
});
test('svg role maps to params', () => {
  const p = toParams({ ...defaultState(), svgRole: 'outline' });
  expect(p.mode === 'plate' && p.outline).toBe('svg');
});
```

- [ ] **Step 2: Run** `bun test tests/state.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** state, then form, preview and main.
- [ ] **Step 4: Run** `bun test` and `bun run build`. Expected: all tests PASS, build exits 0.
- [ ] **Step 5: Check in a browser.** `bun run dev`, open the page: type "Noel", see the plate; switch to letters with Pacifico, type "Mimi", see red dots and the warning; turn backing on, warning gone; download gives `mimi-letters.stl` with a non-zero size; reload keeps the settings. No console errors.
- [ ] **Step 6: Commit** `feat: form, preview and download`.

### Task 8: Awesome font and end-to-end check

**Files:**
- Create: `scripts/sample.ts`, `README.md`
- Local only, not committed: `fonts/Awesome.ttf`

**Interfaces:**
- Consumes: `buildModel`, `toBinaryStl`, `parseFontFile`.

- [ ] **Step 1:** Copy `Awesome.ttf` from the folder it was downloaded to into `fonts/`. If that path is gone, stop and ask the owner to download it again. Confirm `git status` (if a repo) does not list it.
- [ ] **Step 2:** `scripts/sample.ts` (`bun scripts/sample.ts`) builds, with Awesome when present and Pacifico otherwise: "Noel" plate with frame; "Noel" letters with ring; "Mamie" letters with backing. It writes them to `out/` (gitignored) and prints, per file, pieces, size and warnings.
- [ ] **Step 3: Run it.** Expected: three files; plate and backed letters report 1 piece; sizes are plausible (plate Z = 3.0). Record the output. If "Noel" in Awesome letters-only is not one piece at the defaults, report the piece count and which setting (fillGaps, thicken) makes it one; do not change defaults silently.
- [ ] **Step 4:** `README.md`: how to run (`bun install`, `bun run dev`), where to drop personal fonts and that they stay untracked, the three modes in one line each.
- [ ] **Step 5: Run** `bun test && bun run build`. Expected: PASS, exit 0.
- [ ] **Step 6: Commit** `docs: readme and sample script`.
