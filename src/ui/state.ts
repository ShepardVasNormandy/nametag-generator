import type { FontEntry, FontStyle } from '../fonts/catalog';
import { clampParams } from '../geometry/build';
import { DEFAULT_DECORATION, DEFAULTS, type LettersParams, type Params, type PlateParams, type StandaloneParams, type TextParams } from '../geometry/types';

export interface AppState {
  mode: Params['mode'];
  fontFamily: string;
  fontStyle: FontStyle;
  svgRole: 'none' | 'decoration' | 'outline';
  text: TextParams;
  plate: Omit<PlateParams, 'mode' | 'text'>;
  letters: Omit<LettersParams, 'mode' | 'text'>;
  standalone: Omit<StandaloneParams, 'mode'>;
}

export const STORAGE_KEY = 'nametag-generator:v1';

const SCRIPT_FONTS = ['local:Awesome', 'bundled:Pacifico'];
const PLATE_FONTS = ['bundled:Roboto'];

const CHOICES: Record<string, unknown[]> = {
  mode: ['plate', 'letters', 'standalone'],
  fontStyle: ['regular', 'bold', 'italic'],
  svgRole: ['none', 'decoration', 'outline'],
  hole: ['none', 'left', 'top'],
  ring: ['none', 'left', 'top'],
  place: ['left', 'right', 'above'],
};

function dropShared<P extends Params>({ mode, text, ...rest }: P & { text?: TextParams }): Omit<P, 'mode' | 'text'> {
  return rest;
}

export function defaultState(): AppState {
  return {
    mode: 'plate',
    fontFamily: '',
    fontStyle: 'regular',
    svgRole: 'none',
    text: { ...DEFAULTS.text },
    plate: { ...dropShared(DEFAULTS.plate), decoration: { ...DEFAULT_DECORATION } },
    letters: { ...dropShared(DEFAULTS.letters), decoration: { ...DEFAULT_DECORATION } },
    standalone: dropShared(DEFAULTS.standalone),
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function merge<T extends object>(defaults: T, saved: unknown): T {
  if (!isObject(saved)) return defaults;
  const merged = Object.entries(defaults).map(([key, fallback]) => {
    const value = saved[key];
    if (isObject(fallback)) return [key, merge(fallback, value)];
    const sameKind = typeof value === (fallback === null ? 'number' : typeof fallback);
    const allowed = CHOICES[key]?.includes(value) ?? true;
    return [key, sameKind && allowed ? value : fallback];
  });
  return Object.fromEntries(merged);
}

export function loadState(raw: string | null): AppState {
  try {
    return merge(defaultState(), JSON.parse(raw ?? 'null'));
  } catch {
    return defaultState();
  }
}

export const saveState = (s: AppState): string => JSON.stringify(s);

export function toParams(s: AppState): Params {
  if (s.mode === 'standalone') return { mode: 'standalone', ...s.standalone };
  const decorated = s.svgRole === 'decoration';
  if (s.mode === 'letters') {
    return { mode: 'letters', text: s.text, ...s.letters, decoration: decorated ? s.letters.decoration : null };
  }
  return {
    mode: 'plate',
    text: s.text,
    ...s.plate,
    outline: s.svgRole === 'outline' ? 'svg' : 'rect',
    decoration: decorated ? s.plate.decoration : null,
  };
}

export function clampState(s: AppState): AppState {
  const plate = clampParams<PlateParams>({ mode: 'plate', text: s.text, ...s.plate });
  return {
    ...s,
    text: plate.text,
    plate: dropShared(plate),
    letters: dropShared(clampParams<LettersParams>({ mode: 'letters', text: s.text, ...s.letters })),
    standalone: dropShared(clampParams<StandaloneParams>({ mode: 'standalone', ...s.standalone })),
  };
}

export function fileName(s: AppState, svgName = ''): string {
  const source = s.mode === 'standalone' ? svgName.replace(/\.svg$/i, '') : s.text.text;
  const slug = source
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'nametag'}-${s.mode}.stl`;
}

export const fontKey = ({ source, family }: FontEntry): string => `${source}:${family}`;

export function pickFont(fonts: FontEntry[], s: AppState): FontEntry {
  const wanted = [s.fontFamily, ...(s.mode === 'letters' ? SCRIPT_FONTS : PLATE_FONTS)];
  return wanted.flatMap((key) => fonts.filter((entry) => fontKey(entry) === key))[0] ?? fonts[0];
}

export function pickStyle({ styles }: FontEntry, wanted: FontStyle): FontStyle {
  return styles[wanted] ? wanted : (Object.keys(styles) as FontStyle[])[0];
}
