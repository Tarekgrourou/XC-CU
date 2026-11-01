// Dev server for the preview harness: `npm run preview` → http://localhost:5178
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import { defineConfig } from 'vite';
import { brandHtml } from '../scripts/brand.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

export default defineConfig({
  root: here,
  plugins: [react(), brandHtml()],
  css: {
    postcss: { plugins: [tailwindcss(resolve(root, 'tailwind.config.js')), autoprefixer()] },
  },
  server: { port: 5178, strictPort: true, fs: { allow: [root] } },
});
