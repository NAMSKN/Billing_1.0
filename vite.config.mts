import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import { resolve } from 'node:path';
import { cpSync, mkdirSync } from 'node:fs';
import { withProductionCsp } from './src/main/csp';

/** Project root (this file's folder). */
const root = import.meta.dirname;

// PDFKit reads its built-in font metric files (Helvetica.afm, etc.) at runtime
// via `fs.readFileSync(__dirname + '/data/<font>.afm')`. When the main process
// is bundled into dist-electron/main (and later into app.asar), __dirname points
// there, so the `data` folder must sit alongside the bundle. This plugin copies
// pdfkit's data directory into dist-electron/main/data after the main build so
// preview/export work in the packaged .exe, not just in dev.
function copyPdfkitFontData(): Plugin {
  return {
    name: 'copy-pdfkit-font-data',
    closeBundle() {
      const from = resolve(root, 'node_modules/pdfkit/js/data');
      const to = resolve(root, 'dist-electron/main/data');
      try {
        mkdirSync(to, { recursive: true });
        cpSync(from, to, { recursive: true });
      } catch (err) {
        this.warn(`Could not copy pdfkit font data: ${String(err)}`);
      }
    },
  };
}

// The packaged app opens dist/index.html over file://, where the meta tag is
// the policy certain to apply. Replace the dev-friendly tag in index.html with
// the strict production policy for builds (the dev server keeps the dev one).
function productionCsp(): Plugin {
  return {
    name: 'production-csp',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: (html) => withProductionCsp(html) },
  };
}
// Vite config wires the React renderer plus the Electron main/preload builds.
// The main process and preload are compiled to CommonJS in dist-electron so the
// hardened BrowserWindow can load them. Native modules (better-sqlite3) stay
// external and run only in the main process.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(root, 'src/shared'),
      '@renderer': resolve(root, 'src/renderer'),
    },
  },
  plugins: [
    react(),
    productionCsp(),
    electron([
      {
        // Main process entry.
        entry: 'src/main/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron/main',
            // Vite 8 bundles with Rolldown (rolldownOptions replaces rollupOptions).
            rolldownOptions: {
              // Only the native module stays external. pdfkit/qrcode are pure JS
              // and are bundled into the main chunk so there are no runtime
              // require() resolutions inside the asar (avoids hoisting issues).
              external: ['better-sqlite3', 'electron'],
            },
          },
          plugins: [copyPdfkitFontData()],
          resolve: {
            alias: { '@shared': resolve(root, 'src/shared') },
          },
        },
      },
      {
        // Preload script: exposes a minimal, typed contextBridge API only.
        entry: 'src/preload/index.ts',
        onstart(options) {
          options.reload();
        },
        vite: {
          build: {
            outDir: 'dist-electron/preload',
            rolldownOptions: {
              external: ['electron'],
            },
          },
          resolve: {
            alias: { '@shared': resolve(root, 'src/shared') },
          },
        },
      },
    ]),
    // No vite-plugin-electron-renderer: the renderer is sandboxed with no Node
    // access and reaches the main process only through window.api (preload).
  ],
  build: {
    outDir: 'dist',
  },
});
