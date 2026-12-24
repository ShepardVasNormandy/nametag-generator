import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Font, Glyph, parse, Path } from 'opentype.js';
import { glyphWarnings, groupLocalFonts, listFonts, loadFont, parseFontFile } from '../src/fonts/catalog';
import { loadTestFont } from './helpers';

const AWESOME = new URL('../fonts/Awesome.ttf', import.meta.url);

function fontWithSameShapeFor(characters: string): Font {
  const path = new Path();
  path.moveTo(0, 0);
  path.lineTo(500, 0);
  path.lineTo(500, 700);
  path.close();
  const glyphs = [...characters].map((ch) => new Glyph({ name: ch, unicode: ch.codePointAt(0), advanceWidth: 600, path }));
  const notdef = new Glyph({ name: '.notdef', advanceWidth: 600, path: new Path() });
  const font = new Font({
    familyName: 'Same', styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs: [notdef, ...glyphs],
  });
  return parse(font.toArrayBuffer());
}

test('grouping', () => {
  expect(groupLocalFonts(['Awesome.otf', 'Awesome.ttf', 'Foo-Bold.ttf', 'Foo.ttf'])).toEqual([
    { family: 'Awesome', source: 'local', styles: { regular: expect.stringContaining('Awesome.ttf') } },
    { family: 'Foo', source: 'local', styles: { regular: expect.stringContaining('Foo.ttf'), bold: expect.stringContaining('Foo-Bold.ttf') } },
  ]);
});

test('grouping keeps the ttf in any order and reads style suffixes in any case', () => {
  expect(groupLocalFonts(['My Hand.ttf', 'My Hand.otf', 'My Hand ITALIC.otf', 'My Hand-bold.TTF'])).toEqual([
    {
      family: 'My Hand',
      source: 'local',
      styles: {
        regular: expect.stringContaining('My Hand.ttf'),
        italic: expect.stringContaining('My Hand ITALIC.otf'),
        bold: expect.stringContaining('My Hand-bold.TTF'),
      },
    },
  ]);
});

test('grouping reads a Regular suffix as the regular style', () => {
  expect(groupLocalFonts(['Foo-Bold.ttf', 'Foo-Regular.ttf', 'Bar REGULAR.otf'])).toEqual([
    { family: 'Foo', source: 'local', styles: { bold: expect.stringContaining('Foo-Bold.ttf'), regular: expect.stringContaining('Foo-Regular.ttf') } },
    { family: 'Bar', source: 'local', styles: { regular: expect.stringContaining('Bar REGULAR.otf') } },
  ]);
});

test('bundled fonts are listed and every style loads', async () => {
  const bundled = listFonts().filter((entry) => entry.source === 'bundled');
  expect(bundled.map(({ family, styles }) => [family, Object.keys(styles)])).toEqual([
    ['Pacifico', ['regular']],
    ['Roboto', ['regular', 'bold', 'italic']],
    ['Merriweather', ['regular', 'bold', 'italic']],
  ]);
  for (const path of bundled.flatMap(({ styles }) => Object.values(styles))) {
    const font = await loadFont(pathToFileURL(path).href);
    expect(font.charToGlyphIndex('é')).toBeGreaterThan(0);
  }
});

test('missing glyph is named', async () => {
  const w = glyphWarnings(await loadTestFont('roboto'), 'A\u{1F384}');
  expect(w).toHaveLength(1);
  expect(w[0].code).toBe('missing-glyph');
  expect(w[0].message).toContain('\u{1F384}');
});

test('missing invisible characters raise nothing', async () => {
  expect(glyphWarnings(await loadTestFont('roboto'), 'A\t\u{FE0F}')).toEqual([]);
});

test('real accents raise nothing', async () => {
  expect(glyphWarnings(await loadTestFont('roboto'), 'Hélène')).toEqual([]);
});

test('letters drawn without their accent are named once', () => {
  const w = glyphWarnings(fontWithSameShapeFor('eé'), 'éeé');
  expect(w).toEqual([{ code: 'no-accent', message: expect.stringMatching(/^[^é]*é[^é]*$/) }]);
});

test('a decomposed accent is treated like the precomposed letter', async () => {
  const font = fontWithSameShapeFor('eé');
  expect(glyphWarnings(font, 'e\u{301}')).toEqual(glyphWarnings(font, 'é'));
  expect(glyphWarnings(await loadTestFont('roboto'), 'e\u{301}')).toEqual([]);
});

test('a missing base letter raises no accent warning', () => {
  expect(glyphWarnings(fontWithSameShapeFor('é'), 'é')).toEqual([]);
});

test('a duplicate code point for the same symbol raises no accent warning', () => {
  expect(glyphWarnings(fontWithSameShapeFor('\u{3A9}\u{2126}'), '\u{2126}')).toEqual([]);
});

test('bad font file', () => {
  expect(() => parseFontFile(new TextEncoder().encode('nope').buffer)).toThrow('not a font file');
  expect(() => parseFontFile(new ArrayBuffer(0))).toThrow('not a font file');
});

test.skipIf(!existsSync(AWESOME))('Awesome draws accented letters without the accent', async () => {
  const w = glyphWarnings(await loadFont(AWESOME.href), 'Hélène');
  expect(w.map(({ code }) => code)).toEqual(['no-accent']);
  expect(w[0].message).toContain('é');
  expect(w[0].message).toContain('è');
});
