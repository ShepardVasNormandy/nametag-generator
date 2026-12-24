import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, createServer, type Rollup } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DUMMY = `leak-check-${randomUUID()}`;
const DUMMY_FILES = ['ttf', 'otf'].map((extension) => `${ROOT}fonts/${DUMMY}.${extension}`);
const LARGER_THAN_INLINE_LIMIT = 8192;

beforeAll(() => {
  for (const path of DUMMY_FILES) writeFileSync(path, new Uint8Array(LARGER_THAN_INLINE_LIMIT), { flag: 'wx' });
});

afterAll(() => {
  for (const path of DUMMY_FILES) rmSync(path, { force: true });
});

test('a production build ships the bundled fonts and nothing from fonts/', async () => {
  const { output } = (await build({
    root: ROOT,
    logLevel: 'silent',
    build: {
      write: false,
      rollupOptions: { input: `${ROOT}src/fonts/catalog.ts`, preserveEntrySignatures: 'strict' },
    },
  })) as Rollup.RollupOutput;
  const names = output.map(({ fileName }) => fileName);
  expect(names.filter((name) => /\.(ttf|otf)$/i.test(name))).toEqual([]);
  expect(names.filter((name) => name.endsWith('.woff'))).toHaveLength(7);
  const code = output.map((item) => (item.type === 'chunk' ? item.code : '')).join('');
  expect(code).toContain('Pacifico');
  expect(code).not.toContain(DUMMY);
});

test('the dev server lists the fonts in fonts/', async () => {
  const server = await createServer({
    root: ROOT, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, ws: false },
  });
  try {
    const module = await server.transformRequest('/src/fonts/local.ts');
    expect(module?.code).toContain(`/fonts/${DUMMY}.ttf`);
  } finally {
    await server.close();
  }
});
