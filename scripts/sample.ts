import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { glyphWarnings, parseFontFile } from '../src/fonts/catalog';
import { buildModel } from '../src/geometry/build';
import { initKernel } from '../src/geometry/kernel';
import { toBinaryStl } from '../src/geometry/stl';
import { DEFAULTS, type Params } from '../src/geometry/types';

const PERSONAL_FONT = 'fonts/Awesome.ttf';
const BUNDLED_FONT = '@fontsource/pacifico/files/pacifico-latin-400-normal.woff';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { text, plate, letters } = DEFAULTS;

const SAMPLES: { file: string; name: string; params: Params }[] = [
  { file: 'noel-plate-frame.stl', name: 'Noel', params: { ...plate, text: { ...text, text: 'Noel' }, frame: true } },
  { file: 'noel-letters-ring.stl', name: 'Noel', params: { ...letters, text: { ...text, text: 'Noel' }, ring: 'left' } },
  { file: 'mamie-letters-backing.stl', name: 'Mamie', params: { ...letters, text: { ...text, text: 'Mamie' }, backing: true } },
];

const personal = Bun.file(ROOT + PERSONAL_FONT);
const usePersonal = await personal.exists();
const fontFile = usePersonal ? personal : Bun.file(Bun.resolveSync(BUNDLED_FONT, import.meta.dir));
const font = parseFontFile(await fontFile.arrayBuffer());

await initKernel();
await mkdir(`${ROOT}out`, { recursive: true });
console.log(`Font: ${usePersonal ? PERSONAL_FONT : 'Pacifico (bundled)'}`);

for (const { file, name, params } of SAMPLES) {
  const { solid, pieces, size, warnings } = buildModel(params, { font, svg: null });
  if (!solid) throw new Error(`${file}: nothing to print`);
  const stl = toBinaryStl(solid);
  await Bun.write(`${ROOT}out/${file}`, stl);
  const messages = [...glyphWarnings(font, name), ...warnings].map(({ code, message }) => `${code}: ${message}`);
  console.log(`
out/${file}
  pieces     ${pieces}
  size       ${[size.x, size.y, size.z].map((mm) => mm.toFixed(2)).join(' x ')} mm
  triangles  ${solid.indices.length / 3}
  file size  ${stl.byteLength} bytes
  warnings   ${messages.join('\n             ') || 'none'}`);
}
