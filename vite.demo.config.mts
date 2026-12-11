import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/** Project root (this file's folder). */
const root = import.meta.dirname;

// Builds the browser demo (demo.html -> src/demo/main.tsx) with no Electron
// plugin. scripts/build-demo.mjs then inlines the JS and CSS into one HTML file.
export default defineConfig({
  root,
  base: './',
  publicDir: false,
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve(root, 'src/shared'),
      '@renderer': resolve(root, 'src/renderer'),
      // OCR needs worker/wasm files that are not in the single demo file.
      'tesseract.js': resolve(root, 'src/demo/stubs/tesseract.ts'),
    },
  },
  build: {
    outDir: 'dist-demo',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: {
      input: resolve(root, 'demo.html'),
      output: { codeSplitting: false },
    },
  },
});
