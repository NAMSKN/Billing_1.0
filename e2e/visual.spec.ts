import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Visual regression: screenshots of stable screens of the packaged app on an
 * empty database, compared with the reference images in
 * visual.spec.ts-snapshots/. Fixed window size, light theme, no animations.
 * Reference images depend on this machine's fonts and display scaling; after
 * an intended UI change, refresh them with `npm run e2e -- --update-snapshots`.
 */
const EXE = resolve('release/win-unpacked/Lekka.exe');
const SCREENS = ['Dashboard', 'Invoices', 'Customers / Vendors', 'Products / Services', 'Settings'];

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  test.skip(!existsSync(EXE), `Build the packaged app first: npm run e2e:build (${EXE})`);
  dataDir = mkdtempSync(join(tmpdir(), 'lekka-e2e-visual-'));
  app = await electron.launch({ executablePath: EXE, args: [`--data-dir=${dataDir}`] });
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.setContentSize(1280, 800);
  });
  await page.evaluate(() => localStorage.setItem('theme', 'light'));
  await page.reload();
  await page.getByRole('navigation', { name: 'Main' }).waitFor({ timeout: 60_000 });
});

test.afterAll(async () => {
  await app?.close();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

for (const label of SCREENS) {
  test(`looks the same: ${label}`, async () => {
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('.animate-spin')).toHaveCount(0, { timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${label.replace(/[^a-z0-9]+/gi, '-')}.png`, {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.01,
    });
  });
}
