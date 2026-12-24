import type { CrossSection } from 'manifold-3d';
import { countPieces, hasThinFeatures } from './region';
import type { Warning } from './types';

export const EMPTY_TEXT: Warning = { code: 'empty', message: 'Type a name to build a tag.' };
export const SVG_EMPTY: Warning = {
  code: 'svg-empty',
  message: 'The SVG has nothing to print at this size. Change the size or choose another file.',
};

export const TEXT_OFF_PLATE: Warning = {
  code: 'text-off-plate',
  message: 'Part of the text is off the plate. Use a wider plate or move the text.',
};
export const NO_ROOM_FOR_HOLE: Warning = {
  code: 'no-room-for-hole',
  message: 'There is no room for the ribbon hole. Widen the plate, move the text or turn the hole off.',
};
export const BACKING_TOO_THICK: Warning = {
  code: 'backing-too-thick',
  message: 'The backing is as thick as the letters, so it hides them. Use a thinner backing or thicker letters.',
};

export function contactWarnings(drawn: CrossSection, printed: CrossSection): Warning[] {
  if (countPieces(drawn) <= countPieces(printed)) return [];
  return [{
    code: 'thin-features',
    message: 'Some parts only touch at a point, so the join is too weak to print. Make them overlap.',
  }];
}

export function thinFeatureWarnings(text: CrossSection, nozzle: number): Warning[] {
  if (!hasThinFeatures(text, nozzle)) return [];
  return [{
    code: 'thin-features',
    message: 'Some strokes are thinner than the nozzle can print. Thicken the strokes or use taller text.',
  }];
}
