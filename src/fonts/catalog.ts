import merriweatherBold from '@fontsource/merriweather/files/merriweather-latin-700-normal.woff';
import merriweatherItalic from '@fontsource/merriweather/files/merriweather-latin-400-italic.woff';
import merriweatherRegular from '@fontsource/merriweather/files/merriweather-latin-400-normal.woff';
import pacificoRegular from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff';
import robotoBold from '@fontsource/roboto/files/roboto-latin-700-normal.woff';
import robotoItalic from '@fontsource/roboto/files/roboto-latin-400-italic.woff';
import robotoRegular from '@fontsource/roboto/files/roboto-latin-400-normal.woff';
import { parse, type Font } from 'opentype.js';
import { missingCharacters } from '../geometry/outline';
import type { Warning } from '../geometry/types';
import { localUrls } from './local';

export type FontStyle = 'regular' | 'bold' | 'italic';
export interface FontEntry { family: string; source: 'bundled' | 'local' | 'upload'; styles: Partial<Record<FontStyle, string>> }

const LOCAL_FOLDER = '/fonts/';
const INVISIBLE = /[\p{White_Space}\p{Default_Ignorable_Code_Point}]/u;

const BUNDLED: FontEntry[] = [
  { family: 'Pacifico', source: 'bundled', styles: { regular: pacificoRegular } },
  { family: 'Roboto', source: 'bundled', styles: { regular: robotoRegular, bold: robotoBold, italic: robotoItalic } },
  {
    family: 'Merriweather',
    source: 'bundled',
    styles: { regular: merriweatherRegular, bold: merriweatherBold, italic: merriweatherItalic },
  },
];

export function groupLocalFonts(fileNames: string[]): FontEntry[] {
  const families = new Map<string, FontEntry>();
  for (const fileName of fileNames) {
    const name = fileName.replace(/\.[^.]+$/, '');
    const suffix = name.match(/[- ](regular|bold|italic)$/i);
    const family = suffix ? name.slice(0, suffix.index) : name;
    const style = (suffix?.[1].toLowerCase() ?? 'regular') as FontStyle;
    const entry = families.get(family) ?? { family, source: 'local', styles: {} };
    if (!entry.styles[style] || /\.ttf$/i.test(fileName)) entry.styles[style] = LOCAL_FOLDER + fileName;
    families.set(family, entry);
  }
  return [...families.values()];
}

export function listFonts(): FontEntry[] {
  const fileNames = Object.keys(localUrls).map((path) => path.slice(LOCAL_FOLDER.length));
  const local = groupLocalFonts(fileNames).map((entry) => ({
    ...entry,
    styles: Object.fromEntries(Object.entries(entry.styles).map(([style, path]) => [style, localUrls[path]])),
  }));
  return [...BUNDLED, ...local];
}

export function parseFontFile(buf: ArrayBuffer): Font {
  try {
    return parse(buf);
  } catch (cause) {
    throw new Error('not a font file', { cause });
  }
}

export async function loadFont(url: string): Promise<Font> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`font download failed (${response.status})`);
  return parseFontFile(await response.arrayBuffer());
}

function losesAccent(font: Font, ch: string): boolean {
  const [base, ...marks] = ch.normalize('NFD');
  if (marks.length === 0) return false;
  const accented = font.charToGlyph(ch);
  const plain = font.charToGlyph(base);
  if (accented.index === 0 || plain.index === 0) return false;
  return JSON.stringify(accented.path.commands) === JSON.stringify(plain.path.commands);
}

export function glyphWarnings(font: Font, text: string): Warning[] {
  const composed = text.normalize('NFC');
  const warnings: Warning[] = [];
  const missing = missingCharacters(font, composed).filter((ch) => !INVISIBLE.test(ch));
  if (missing.length > 0) {
    warnings.push({ code: 'missing-glyph', message: `This font cannot draw: ${missing.join(', ')}. The tag leaves these out.` });
  }
  const unaccented = [...new Set(composed)].filter((ch) => losesAccent(font, ch));
  if (unaccented.length > 0) {
    warnings.push({ code: 'no-accent', message: `This font has no accents for: ${unaccented.join(', ')}. They print as plain letters.` });
  }
  return warnings;
}
