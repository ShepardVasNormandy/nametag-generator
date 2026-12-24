# Nametag generator: design

Date: 2026-12-23

## Intent

The owner wants to 3D-print name tags for Christmas presents. They type a name into a form, pick font, size, style and thickness in millimetres, and get an STL file to feed to their slicer. The tool runs locally in a browser and is for personal use.

## Goals

- Type a name, see a live 3D preview, download a binary STL that slices without repair.
- Three outputs:
  1. **Plate**: a base plate with the name raised on top, with or without a raised frame around the edge.
  2. **Letters only**: joined cursive letters with a ribbon ring, no plate.
  3. **SVG standalone**: an uploaded SVG extruded on its own (an ornament).
- An uploaded SVG can also be used as a **decoration** next to the name (plate and letters-only modes) or as the **plate outline** instead of the rounded rectangle.
- All dimensions entered and shown in millimetres. The overall width, height and depth of the result are shown live.
- Every exported STL is one watertight solid.

## Non-goals (v1)

- Multi-colour output or 3MF.
- Multi-line text, "To / From" layouts. (My call; say if you want it.)
- Batch export of a list of names. (My call; say if you want it.)
- Engraved text.
- Hosting, accounts, any server.

## Anti-goals

- An STL the slicer flags as non-manifold or that prints as loose pieces without the user having been warned.
- Shipping or committing a font whose licence forbids redistribution.

## Constraints

- The "Awesome" font (Aveni Letter Type, from 1001fonts) is licensed for personal use only and may not be redistributed. It must stay out of version control.
- Checked from the font file:
  - Its letters overlap their neighbours, so words join without OpenType shaping.
  - It has only one style (Regular).
  - Accented letters (é, è, ç, ï, à, ô) map to the unaccented outline, so "Hélène" prints as "Helene". œ and æ are missing.
  - The brush texture leaves thin slits inside strokes, and the dots on i and j are separate pieces.
- opentype.js applies only the `liga` and `rlig` features. Fonts that rely on contextual alternates for their joins (the Playwrite family) will not connect and are out of scope.

## Approaches

1. **Font outlines + solid-modelling kernel (chosen).** opentype.js reads glyph outlines; Manifold (WASM) merges letters, plate, frame, ring and SVG shapes in 2D, offsets them where needed, extrudes, and unions into one solid. Three.js only draws the preview. Costs one WASM dependency. The owner picked this.
2. **Three.js alone.** Extrude each letter and the plate separately and export overlapping shells. Less code, but slicers may warn, overlapping cursive strokes are left to the slicer, and frames, offsets and SVG merging need hand-written geometry. Rejected: it breaks down exactly on letters-only cursive and SVG merging.
3. **OpenSCAD (WASM or generated .scad).** Rejected early: heavy, awkward font handling, slow preview.

## Decided by the owner

- Browser form with STL download, metric units.
- Plate with raised text as the main mode; letters-only cursive as an option.
- "Style" means frame or no frame; font style (bold/italic) is welcome too.
- Awesome as the cursive font.
- SVG upload, usable as decoration, as plate outline, and printed standalone.
- Approach 1.
- No accented names are needed; a warning is enough when a font lacks an accent.

## Design (my calls unless listed above)

### Stack

Vite + TypeScript, run with Bun, no backend. opentype.js for fonts, manifold-3d for geometry, Three.js for the preview. Geometry code is a pure module (parameters in, mesh out) with no DOM access so it can be tested headless.

### Fonts

- Bundled, open-licence: Pacifico (script fallback) plus one sans and one serif that ship regular, bold and italic. Files must be in a format opentype.js parses.
- `fonts/` folder at the project root, gitignored, listed automatically in the font dropdown. Awesome goes here.
- "Upload font" button for a one-off TTF/OTF (kept in memory only).
- The bold/italic control shows only the styles the selected family has.
- If a typed accented character has the same outline as its base letter, or has no glyph, the form shows a warning naming the character.

### Shared text options

- **Text height (mm)**: height of a capital letter. Default 12.
- **Fill small gaps (mm)**: closes slits narrower than this (grow, then shrink by half the value). Default 0.3; removes the brush-texture slits.
- **Thicken strokes (mm)**: grows the letter outline. Default 0.
- Curves are flattened to within 0.05 mm.
- **Nozzle width (mm)**: default 0.4, assuming an FDM printer. The text region is shrunk by half this value; if parts vanish or the piece count rises, the form warns that some strokes or joins are too thin to print and suggests thickening or a larger text height.

### Mode 1: plate

- Plate thickness (default 2 mm), text raise above the plate (default 1 mm).
- Plate shape: rounded rectangle sized to the text plus padding (default 4 mm, corner radius 3 mm), or an uploaded SVG outline scaled to contain the text plus padding.
- Frame: off, or on with frame width (default 1.2 mm); frame height equals text raise. On an SVG outline the frame is the outline minus its inward offset.
- Ribbon hole: none, left, or top centre; diameter default 4 mm. The plate grows to make room for it.
- With an SVG outline, the outline starts auto-fitted and has manual controls: outline width (mm) and text x/y position, so a tree or star can be sized and the name placed by hand.
- Optional SVG decoration: left, right or above the text; size in mm; raised to the text height.

### Mode 2: letters only

- Thickness (default 3 mm).
- Ribbon ring: none, left or top; hole diameter default 4 mm, wall 1.6 mm; placed to overlap the first letter, with a vertical nudge control.
- **Backing**: optional thin layer under the letters shaped like the letters grown outward (default grow 1.5 mm, thickness 1 mm). It ties i-dots, accents and unjoined letters into one piece. Off by default.
- Optional SVG decoration, merged with the letters; x/y nudge controls so it can be made to touch them.
- After merging, the pieces are counted. If there is more than one, the form warns, the preview colours loose pieces red, and the warning suggests the backing or stroke thickening. Download stays possible.

### Mode 3: SVG standalone

- Width (mm, height follows aspect ratio), thickness (default 3 mm), optional ribbon ring or hole as above.

### SVG handling

- Filled shapes and stroked paths are both converted to solid 2D regions (strokes at their stroke width). Transforms and basic shapes (rect, circle, ellipse, polygon, path) are supported.
- Text elements, images, gradients, clip paths and masks are ignored, with a warning listing what was skipped.
- As a plate outline, only the outer silhouette is used (holes filled).

### Output

- Binary STL in millimetres, Z up, bottom face at Z = 0, model centred in X/Y.
- File name from the text and mode, for example `noel-plate.stl`.
- Form settings persist in localStorage.

### Layout

Form on the left, preview on the right with orbit controls, dimensions and warnings under the preview, one "Download STL" button.

## Testing

- Headless tests on the geometry module with a bundled font: each mode yields a non-empty single manifold; bounding box matches the requested millimetres within 0.1 mm; a word with an i in letters-only mode reports more than one piece without backing and exactly one with it; binary STL header and triangle count are consistent.
- The owner opens exported files in their slicer themselves.

## Left to the builder

- Which sans and serif to bundle, and how they are packaged.
- SVG parsing library (Three.js SVGLoader is the candidate) and how strokes are turned into regions.
- Exact form controls and visual styling.
- How the Manifold WASM module is loaded under Vite.
- Whether geometry runs in a web worker (only if the preview feels slow).
