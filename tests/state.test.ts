import { expect, test } from 'bun:test';
import type { FontEntry } from '../src/fonts/catalog';
import { DEFAULTS } from '../src/geometry/types';
import { clampState, defaultState, fileName, fontKey, loadState, pickFont, saveState, toParams } from '../src/ui/state';

test('file names', () => {
  expect(fileName({ ...defaultState(), text: { ...DEFAULTS.text, text: 'Noel' } })).toBe('noel-plate.stl');
  expect(fileName({ ...defaultState(), mode: 'letters', text: { ...DEFAULTS.text, text: ' Tante  Lou! ' } })).toBe('tante-lou-letters.stl');
  expect(fileName({ ...defaultState(), text: { ...DEFAULTS.text, text: '' } })).toBe('nametag-plate.stl');
  expect(fileName({ ...defaultState(), text: { ...DEFAULTS.text, text: 'Hélène' } })).toBe('helene-plate.stl');
});

test('a standalone file is named after the uploaded SVG', () => {
  const s = { ...defaultState(), mode: 'standalone' as const };
  expect(fileName(s, 'Christmas Tree.v2.svg')).toBe('christmas-tree-v2-standalone.stl');
  expect(fileName(s)).toBe('nametag-standalone.stl');
});

test('state survives a round trip and bad input', () => {
  const s = { ...defaultState(), mode: 'letters' as const };
  expect(loadState(saveState(s))).toEqual(s);
  expect(loadState('{oops')).toEqual(defaultState());
  expect(loadState(null)).toEqual(defaultState());
  expect(loadState('null')).toEqual(defaultState());
  expect(loadState(JSON.stringify({ mode: 'letters' })).plate).toEqual(defaultState().plate);
});

test('stored values of the wrong kind fall back to the defaults', () => {
  const raw = JSON.stringify({ mode: 'banner', svgRole: 3, plate: { hole: 'right', thickness: '9', raise: 2 }, letters: null });
  const expected = defaultState();
  expected.plate.raise = 2;
  expect(loadState(raw)).toEqual(expected);
});

test('a typed outline width is stored, a cleared one stays automatic', () => {
  const s = defaultState();
  expect(loadState(saveState(s)).plate.outlineWidth).toBeNull();
  s.plate.outlineWidth = 80;
  expect(loadState(saveState(s)).plate.outlineWidth).toBe(80);
});

test('svg role maps to params', () => {
  const p = toParams({ ...defaultState(), svgRole: 'outline' });
  expect(p.mode === 'plate' && p.outline).toBe('svg');
  expect(p.mode === 'plate' && p.decoration).toBeNull();
});

test('the decoration role passes the decoration settings on', () => {
  const s = { ...defaultState(), svgRole: 'decoration' as const };
  expect(toParams(s)).toMatchObject({ outline: 'rect', decoration: s.plate.decoration });
  expect(toParams({ ...s, mode: 'letters' })).toMatchObject({ mode: 'letters', decoration: s.letters.decoration });
  expect(toParams({ ...s, mode: 'standalone' })).toEqual(DEFAULTS.standalone);
});

test('without a role the params are the defaults', () => {
  expect(toParams(defaultState())).toEqual(DEFAULTS.plate);
  expect(toParams({ ...defaultState(), mode: 'letters', svgRole: 'outline' })).toEqual(DEFAULTS.letters);
});

test('clamping covers every group of settings', () => {
  const s = defaultState();
  s.text.capHeight = 0;
  s.plate.thickness = NaN;
  s.letters.decoration!.size = -4;
  s.standalone.width = 9000;
  const clamped = clampState(s);
  expect(clamped.text.capHeight).toBe(3);
  expect(clamped.plate.thickness).toBe(DEFAULTS.plate.thickness);
  expect(clamped.letters.decoration!.size).toBe(1);
  expect(clamped.standalone.width).toBe(500);
  expect(clampState(defaultState())).toEqual(defaultState());
});

const bundled: FontEntry[] = [
  { family: 'Pacifico', source: 'bundled', styles: { regular: 'p' } },
  { family: 'Roboto', source: 'bundled', styles: { regular: 'r', bold: 'rb' } },
];
const awesome: FontEntry = { family: 'Awesome', source: 'local', styles: { regular: 'a' } };

test('each mode has its own default font until one is chosen', () => {
  const plate = defaultState();
  const letters = { ...plate, mode: 'letters' as const };
  expect(pickFont(bundled, plate).family).toBe('Roboto');
  expect(pickFont(bundled, letters).family).toBe('Pacifico');
  expect(pickFont([...bundled, awesome], letters)).toBe(awesome);
  expect(pickFont(bundled, { ...letters, fontFamily: fontKey(bundled[1]) }).family).toBe('Roboto');
  expect(pickFont(bundled, { ...letters, fontFamily: 'upload:Gone' }).family).toBe('Pacifico');
});

test('fonts sharing a family name stay apart', () => {
  const local: FontEntry = { family: 'Roboto', source: 'local', styles: { regular: 'x' } };
  expect(pickFont([...bundled, local], { ...defaultState(), fontFamily: fontKey(local) })).toBe(local);
});
