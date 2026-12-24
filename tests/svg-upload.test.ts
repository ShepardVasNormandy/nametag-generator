import { expect, test } from 'bun:test';
import type { Polygons } from '../src/geometry/types';
import { applySvgUpload, type SvgState } from '../src/ui/svg-upload';

const square: Polygons = [[[0, 0], [10, 0], [10, 10], [0, 10]]];
const triangle: Polygons = [[[0, 0], [10, 0], [5, 10]]];
const none: SvgState = { svg: null, role: 'none' };
const withTree: SvgState = { svg: { name: 'tree.svg', polygons: triangle, skipped: [] }, role: 'outline' };

test('a good file replaces the SVG and keeps a role that is in use', () => {
  const next = applySvgUpload(withTree, 'plate', 'star.svg', { polygons: square, skipped: ['text'] });
  expect(next).toEqual({ svg: { name: 'star.svg', polygons: square, skipped: ['text'] }, role: 'outline', error: null });
});

test('a good file that would not show becomes a decoration', () => {
  const parsed = { polygons: square, skipped: [] };
  expect(applySvgUpload(none, 'plate', 'star.svg', parsed).role).toBe('decoration');
  expect(applySvgUpload(withTree, 'letters', 'star.svg', parsed).role).toBe('decoration');
  expect(applySvgUpload(none, 'standalone', 'star.svg', parsed).role).toBe('none');
});

test('a file without shapes keeps the previous SVG, name and role', () => {
  const { error, ...kept } = applySvgUpload(withTree, 'letters', 'broken.svg', { polygons: [], skipped: [] });
  expect(kept).toEqual(withTree);
  expect(error).toContain('broken.svg');
  expect(applySvgUpload(none, 'plate', 'broken.svg', { polygons: [], skipped: [] })).toMatchObject(none);
});

test('the error names the elements that were skipped', () => {
  const { error } = applySvgUpload(none, 'plate', 'words.svg', { polygons: [], skipped: ['text', 'image'] });
  expect(error).toContain('words.svg');
  expect(error).toContain('text, image');
});
