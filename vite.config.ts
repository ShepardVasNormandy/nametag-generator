import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath, type Plugin } from 'vite';

const LOCAL_FONTS_MODULE = normalizePath(fileURLToPath(new URL('./src/fonts/local.ts', import.meta.url)));

// Fonts in fonts/ may not be redistributed, so a build must never emit them.
const leaveOutLocalFonts: Plugin = {
  name: 'leave-out-local-fonts',
  apply: 'build',
  enforce: 'pre',
  load(id) {
    return id === LOCAL_FONTS_MODULE ? 'export const localUrls = {};' : null;
  },
};

export default defineConfig({
  optimizeDeps: { exclude: ['manifold-3d'] },
  plugins: [leaveOutLocalFonts],
});
