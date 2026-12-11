import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Two test projects:
// - unit: pure-domain, main-process and persistence tests in Node.
// - dom:  renderer components and screens in jsdom with Testing Library.
// No test may use the network; tests inject clocks and id generators for
// determinism (see testing rules). Renderer tests replace window.api with a
// fake (src/renderer/test/fakeApi.ts), so no IPC or database is involved.
const root = import.meta.dirname;
const alias = {
  '@shared': resolve(root, 'src/shared'),
  '@renderer': resolve(root, 'src/renderer'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    globals: true,
    testTimeout: 15000,
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'node',
          pool: 'forks',
          include: ['src/main/**/*.test.ts', 'src/shared/**/*.test.ts', 'src/demo/**/*.test.ts'],
          globals: true,
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['src/renderer/**/*.test.{ts,tsx}', 'src/demo/**/*.test.tsx'],
          setupFiles: ['src/renderer/test/setup.ts'],
          globals: true,
        },
      },
    ],
  },
});
