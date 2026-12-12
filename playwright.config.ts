import { defineConfig } from '@playwright/test';

// End-to-end tests drive the packaged Windows app (release/win-unpacked),
// built by `npm run e2e:build`. Each test gets a throwaway data folder through
// the app's --data-dir switch, so real data is never touched.
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
});
