import { expect, test } from 'bun:test';
import { needsFit } from '../src/ui/preview';

const size = (x: number, y = 20, z = 3) => ({ x, y, z });

test('the camera is fitted at the start and when the mode changes', () => {
  expect(needsFit(null, 'plate', size(50))).toBe(true);
  expect(needsFit({ mode: 'plate', extent: 50 }, 'letters', size(50))).toBe(true);
  expect(needsFit({ mode: 'plate', extent: 50 }, 'plate', size(50))).toBe(false);
});

test('the camera is fitted again when the largest dimension changes by more than 30%', () => {
  const fitted = { mode: 'plate', extent: 100 } as const;
  expect(needsFit(fitted, 'plate', size(129))).toBe(false);
  expect(needsFit(fitted, 'plate', size(131))).toBe(true);
  expect(needsFit(fitted, 'plate', size(71))).toBe(false);
  expect(needsFit(fitted, 'plate', size(69))).toBe(true);
  expect(needsFit(fitted, 'plate', size(50, 140))).toBe(true);
});
