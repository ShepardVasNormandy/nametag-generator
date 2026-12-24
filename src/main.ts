import type { Font } from 'opentype.js';
import { glyphWarnings, listFonts, loadFont } from './fonts/catalog';
import { buildModel } from './geometry/build';
import { initKernel } from './geometry/kernel';
import { toBinaryStl } from './geometry/stl';
import { parseSvg } from './geometry/svg';
import type { BuildResult, MeshData, Warning } from './geometry/types';
import { createForm } from './ui/form';
import { createPreview, type Preview } from './ui/preview';
import { fileName, fontKey, loadState, pickFont, pickStyle, saveState, STORAGE_KEY, toParams, type AppState } from './ui/state';
import { applySvgUpload, type LoadedSvg } from './ui/svg-upload';

const REBUILD_DELAY = 150;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusLine = byId('status');
const sizeLine = byId('size');
const warningList = byId('warnings');
const downloadButton = byId<HTMLButtonElement>('download');

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

function readSettings(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeSettings(settings: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, settings);
  } catch (error) {
    console.warn('Settings are not saved:', reason(error));
  }
}

function saveFile(solid: MeshData, name: string): void {
  const url = URL.createObjectURL(new Blob([toBinaryStl(solid)], { type: 'model/stl' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function run(preview: Preview): void {
  const state = loadState(readSettings());
  const sources = { fonts: listFonts(), svgName: null as string | null };
  const loadedFonts = new Map<string, Font>();
  let svg: LoadedSvg | null = null;
  let uploadError: string | null = null;
  let download: { solid: MeshData; name: string } | null = null;
  let latestBuild = 0;
  let timer = 0;

  async function fontAt(url: string): Promise<Font> {
    const font = loadedFonts.get(url) ?? await loadFont(url);
    loadedFonts.set(url, font);
    return font;
  }

  function svgWarnings(s: AppState, built: Warning[]): Warning[] {
    const used = s.mode === 'standalone' || s.svgRole === 'decoration' || (s.mode === 'plate' && s.svgRole === 'outline');
    const skipped: Warning[] = used && svg && svg.skipped.length > 0
      ? [{ code: 'svg-skipped', message: `These parts of ${svg.name} are left out: ${svg.skipped.join(', ')}.` }]
      : [];
    const others = built.map((warning) =>
      (warning.code === 'svg-empty' && !svg ? { ...warning, message: 'Upload an SVG to use it here.' } : warning));
    return [...skipped, ...others];
  }

  function show(result: BuildResult | null, s: AppState, messages: string[]): void {
    preview.show(result, s.mode);
    download = result?.solid ? { solid: result.solid, name: fileName(s, sources.svgName ?? undefined) } : null;
    downloadButton.disabled = !download;
    sizeLine.textContent = result?.solid
      ? `${[result.size.x, result.size.y, result.size.z].map((length) => length.toFixed(1)).join(' × ')} mm`
      : 'Nothing to print yet';
    const lines = [uploadError, ...messages].filter((line) => line !== null);
    warningList.replaceChildren(...[...new Set(lines)].map((line) => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }));
  }

  async function rebuild(): Promise<void> {
    const build = ++latestBuild;
    const s = structuredClone(state);
    let font: Font | null = null;
    let problem = 'The model could not be built';
    try {
      if (s.mode !== 'standalone') {
        const entry = pickFont(sources.fonts, s);
        problem = `${entry.family} could not be loaded`;
        font = await fontAt(entry.styles[pickStyle(entry, s.fontStyle)]!);
        if (build !== latestBuild) return;
        problem = 'The model could not be built';
      }
      const result = buildModel(toParams(s), { font, svg: svg?.polygons ?? null });
      const warnings = [...(font ? glyphWarnings(font, s.text.text) : []), ...svgWarnings(s, result.warnings)];
      show(result, s, warnings.map(({ message }) => message));
    } catch (error) {
      if (build === latestBuild) show(null, s, [`${problem}: ${reason(error)}.`]);
    }
  }

  function change(error: string | null = null): void {
    uploadError = error;
    storeSettings(saveState(state));
    form.sync();
    clearTimeout(timer);
    timer = window.setTimeout(rebuild, REBUILD_DELAY);
  }

  async function addFont(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    let failure: string | null = null;
    try {
      await fontAt(url);
      const entry = { family: file.name.replace(/\.[^.]+$/, ''), source: 'upload' as const, styles: { regular: url } };
      sources.fonts = [...sources.fonts.filter((other) => fontKey(other) !== fontKey(entry)), entry];
      state.fontFamily = fontKey(entry);
    } catch (error) {
      URL.revokeObjectURL(url);
      failure = `${file.name} could not be read: ${reason(error)}.`;
    }
    change(failure);
  }

  async function addSvg(file: File): Promise<void> {
    try {
      const parsed = parseSvg(await file.text());
      const next = applySvgUpload({ svg, role: state.svgRole }, state.mode, file.name, parsed);
      svg = next.svg;
      sources.svgName = svg?.name ?? null;
      state.svgRole = next.role;
      change(next.error);
    } catch (error) {
      change(`${file.name} could not be read: ${reason(error)}.`);
    }
  }

  const form = createForm(byId('form'), state, sources, { change: () => change(), fontFile: addFont, svgFile: addSvg });
  downloadButton.addEventListener('click', () => {
    if (download) saveFile(download.solid, download.name);
  });
  void rebuild();
}

async function start(): Promise<void> {
  try {
    await initKernel();
    run(createPreview(byId('preview')));
    statusLine.remove();
  } catch (error) {
    statusLine.textContent = `The page could not start: ${reason(error)}`;
  }
}

void start();
