/* Builds the extension into dist/.
 *
 * MV3 content scripts can't be ES modules, and Rollup can't emit several IIFE
 * entries from one build, so each entry gets its own Vite build:
 *   popup       → dist/popup/        (HTML entry, normal app build)
 *   options     → dist/options/      (HTML entry, settings page)
 *   background  → dist/background.js (ES module service worker)
 *   content     → dist/content.js    (IIFE, isolated world, CSS inlined into the bundle)
 *   interceptor → dist/interceptor.js(IIFE, page world)
 *
 *   node scripts/build.mjs           production build
 *   node scripts/build.mjs --watch   rebuild on change (reload the extension after)
 */

import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import { build } from 'vite';
import { brandHtml, brandManifest } from './brand.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

const shared = {
  root,
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  plugins: [react(), brandHtml()],
  css: {
    postcss: { plugins: [tailwindcss(resolve(root, 'tailwind.config.js')), autoprefixer()] },
  },
  define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
};

const buildOpts = {
  outDir: dist,
  emptyOutDir: false,
  target: 'chrome111',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  watch: watch ? {} : null,
  reportCompressedSize: false,
};

function scriptBuild(entry, fileName, format) {
  return build({
    ...shared,
    build: {
      ...buildOpts,
      lib: { entry: resolve(root, entry), formats: [format], name: 'ClaudeUsage', fileName: () => fileName },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

if (!existsSync(resolve(root, 'public/icons/icon128.png'))) {
  await import('./generate-icons.mjs');
}
cpSync(resolve(root, 'public'), dist, { recursive: true });
brandManifest(resolve(dist, 'manifest.json'));

for (const page of ['popup', 'options']) {
  await build({
    ...shared,
    root: resolve(root, `src/${page}`),
    base: './',
    build: { ...buildOpts, outDir: resolve(dist, page), emptyOutDir: true },
  });
}
await scriptBuild('src/background/index.ts', 'background.js', 'es');
await scriptBuild('src/content/index.tsx', 'content.js', 'iife');
await scriptBuild('src/injected/interceptor.ts', 'interceptor.js', 'iife');

console.log(watch ? `Watching… output in ${dist}` : `Built extension → ${dist}`);
