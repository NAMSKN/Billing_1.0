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
 * Smoke test of the packaged app: it starts on a throwaway data folder, shows
 * every sidebar screen without an error panel, keeps DevTools closed, and runs
 * under the strict production CSP.
 */
const EXE = resolve('release/win-unpacked/Lekka.exe');

const SCREENS = [
  'Dashboard',
  'Invoices',
  'Purchase Bills',
  'GST Returns',
  'Orders',
  'Delivery Challans',
  'Receipts',
  'Payments',
  'Customers / Vendors',
  'Products / Services',
  'Manufacturing (BOM)',
  'Cash Book',
  'Party Aging Matrix',
  'Cost Centres',
  'Settings',
];

let dataDir: string;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  test.skip(!existsSync(EXE), `Build the packaged app first: npm run e2e:build (${EXE})`);
  dataDir = mkdtempSync(join(tmpdir(), 'lekka-e2e-'));
  app = await electron.launch({ executablePath: EXE, args: [`--data-dir=${dataDir}`] });
  page = await app.firstWindow();
  await page.getByRole('navigation', { name: 'Main' }).waitFor({ timeout: 60_000 });
});

test.afterAll(async () => {
  await app?.close();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test('keeps all data inside the --data-dir folder', () => {
  const base = join(dataDir, 'MoulderBilling');
  expect(existsSync(join(base, 'billing.sqlite3'))).toBe(true);
  expect(existsSync(join(base, 'backups'))).toBe(true);
  expect(existsSync(join(base, 'logs'))).toBe(true);
});

test('opens every sidebar screen without an error panel', async () => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const label of SCREENS) {
    await nav.getByRole('button', { name: label, exact: true }).click();
    await expect(nav.getByRole('button', { name: label, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.locator('.animate-spin')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
    await expect(page.getByText('Could not load data')).toHaveCount(0);
  }
});

test('keeps DevTools closed in the packaged app', async () => {
  const open = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some((w) => w.webContents.isDevToolsOpened()),
  );
  expect(open).toBe(false);
});

test('runs under the strict production CSP', async () => {
  const blocked = await page.evaluate(
    () =>
      new Promise<string>((done) => {
        document.addEventListener(
          'securitypolicyviolation',
          (e) => done(`blocked:${e.violatedDirective}`),
          { once: true },
        );
        const s = document.createElement('script');
        s.textContent = 'window.__e2eInline = true';
        document.head.append(s);
        setTimeout(() => done('no violation'), 1000);
      }),
  );
  expect(blocked).toMatch(/^blocked:script-src/);
  expect(
    await page.evaluate(() => (window as { __e2eInline?: boolean }).__e2eInline),
  ).toBeUndefined();
});

test('has no Node access in the page', async () => {
  expect(await page.evaluate(() => typeof (window as { require?: unknown }).require)).toBe(
    'undefined',
  );
  expect(await page.evaluate(() => typeof (window as { process?: unknown }).process)).toBe(
    'undefined',
  );
});
