import type { Polygons } from '../geometry/types';
import type { AppState } from './state';

export interface ParsedSvg { polygons: Polygons; skipped: string[] }
export interface LoadedSvg extends ParsedSvg { name: string }
export interface SvgState { svg: LoadedSvg | null; role: AppState['svgRole'] }

export function applySvgUpload(
  current: SvgState, mode: AppState['mode'], name: string, parsed: ParsedSvg,
): SvgState & { error: string | null } {
  if (parsed.polygons.length === 0) {
    const skipped = parsed.skipped.length > 0 ? ` These parts cannot be used: ${parsed.skipped.join(', ')}.` : '';
    return { ...current, error: `${name} was not loaded: no printable shapes found in it.${skipped}` };
  }
  const unseen = mode === 'letters' || (mode === 'plate' && current.role === 'none');
  return { svg: { name, ...parsed }, role: unseen ? 'decoration' : current.role, error: null };
}
