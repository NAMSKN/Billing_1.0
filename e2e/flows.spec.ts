import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Document flows on an empty database in the packaged app: set up the company,
 * a customer and a product, create and finalize a sales invoice, export its
 * PDF, back up, and restore. Native file dialogs are replaced inside the main
 * process so they answer with paths in the test's own temporary folder.
 */
const EXE = resolve('release/win-unpacked/Lekka.exe');

let root: string;
let dataDir: string;
let app: ElectronApplication;
let page: Page;

async function launch(): Promise<void> {
  app = await electron.launch({ executablePath: EXE, args: [`--data-dir=${dataDir}`] });
  page = await app.firstWindow();
  await page.getByRole('navigation', { name: 'Main' }).waitFor({ timeout: 60_000 });
}

/** On failure, keep a screenshot and the visible text for diagnosis. */
async function step(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await test.step(name, body);
  } catch (err) {
    const dir = resolve('test-results', 'flows');
    mkdirSync(dir, { recursive: true });
    const safe = name.replace(/[^a-z0-9]+/gi, '-');
    await page.screenshot({ path: join(dir, `${safe}.png`) }).catch(() => undefined);
    const text = await page
      .locator('body')
      .innerText()
      .catch(() => '');
    writeFileSync(join(dir, `${safe}.txt`), text);
    throw err;
  }
}

async function go(label: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: label, exact: true }).click();
  await expect(page.locator('.animate-spin')).toHaveCount(0, { timeout: 15_000 });
}

test.beforeAll(async () => {
  test.skip(!existsSync(EXE), `Build the packaged app first: npm run e2e:build (${EXE})`);
  root = mkdtempSync(join(tmpdir(), 'lekka-e2e-flows-'));
  dataDir = join(root, 'data');
  mkdirSync(dataDir);
  await launch();
});

test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  if (root) rmSync(root, { recursive: true, force: true });
});

test('company, customer, product, invoice, PDF, backup and restore', async () => {
  await step('company settings', async () => {
    await go('Settings');
    await page.getByLabel('Company name').fill('E2E Moulds Pvt Ltd');
    await page.getByLabel('State', { exact: true }).first().selectOption('29');
    await page.getByLabel('Address').first().fill('12 Industrial Area, Peenya');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Settings saved')).toBeVisible();
  });

  await step('customer', async () => {
    await go('Customers / Vendors');
    await page.getByRole('button', { name: 'Add Customer / Vendor' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Company Name *').fill('Acme Tools');
    await dialog.getByLabel('City *').fill('Bengaluru');
    await dialog.getByLabel('State *', { exact: true }).selectOption('29');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Acme Tools')).toBeVisible();
  });

  await step('product', async () => {
    await go('Products / Services');
    await page.getByRole('button', { name: 'Add Product' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name *').fill('Core Insert 40mm');
    await dialog.getByLabel('Unit of Measurement *').selectOption({ index: 1 });
    await dialog.getByLabel('HSN/SAC Code').fill('8480');
    await dialog.getByLabel('Tax %').fill('18');
    await dialog.getByLabel('Sell Price', { exact: true }).fill('1000');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Core Insert 40mm')).toBeVisible();
  });

  const first = await finalizeInvoice('first invoice');

  await step('PDF export', async () => {
    const pdfPath = join(root, 'invoice.pdf');
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: file });
    }, pdfPath);
    await page.getByRole('button', { name: 'Export PDF' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByText(/Exported to/)).toBeVisible({ timeout: 30_000 });
    const pdf = readFileSync(pdfPath);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(-1024).toString('latin1')).toContain('%%EOF');
    expect(pdf.length).toBeGreaterThan(1_000);
  });

  let backupDir = '';
  await step('backup', async () => {
    await go('Settings');
    await page.getByRole('button', { name: 'Create Backup' }).click();
    await expect(page.getByText('Backup created')).toBeVisible({ timeout: 30_000 });
    backupDir = await page
      .getByText('Last backup saved to:')
      .locator('..')
      .locator('input')
      .inputValue();
    expect(existsSync(backupDir)).toBe(true);
    expect(readdirSync(backupDir).length).toBeGreaterThan(0);
  });

  const second = await finalizeInvoice('second invoice, after the backup');

  await step('restore', async () => {
    // Restore relaunches the app; replace the dialog and the relaunch so the
    // test can start the app itself on the same data folder afterwards.
    await app.evaluate(({ app: electronApp, dialog }, dir) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [dir] });
      electronApp.relaunch = () => undefined;
    }, backupDir);
    await go('Settings');
    const closed = app.waitForEvent('close', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Restore Backup' }).click();
    await closed;
  });

  await step('after restore', async () => {
    await launch();
    await go('Invoices');
    await expect(page.getByText(first)).toBeVisible();
    // The invoice issued after the backup is gone with the restore...
    await expect(page.getByText(second)).toHaveCount(0);
    // ...and its number is never issued again.
    const third = await finalizeInvoice('invoice after restore');
    expect(third).not.toBe(second);
    expect(third).not.toBe(first);
  });
});

/** Creates a sales invoice for the customer and product above and finalizes it. */
async function finalizeInvoice(name: string): Promise<string> {
  let number = '';
  await step(name, async () => {
    await go('Invoices');
    await page.getByRole('button', { name: /Sales Invoice/ }).click();
    await expect(page.getByText(/Sales Invoice draft/)).toBeVisible();
    const customer = page.getByRole('combobox', { name: 'Customer' });
    await customer.selectOption({ label: 'Acme Tools' });
    await page.getByRole('button', { name: /Add from Catalogue/ }).click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('button', { name: /Core Insert 40mm/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Remove line' }).first().click();
    await expect(page.getByRole('button', { name: 'Remove line' })).toHaveCount(0);
    await page.getByRole('button', { name: /Save Draft/ }).click();
    await expect(page.getByText('Draft saved').last()).toBeVisible();
    await page.getByRole('button', { name: /Finalize Invoice/ }).click();
    const toast = page.getByText(/Finalized as /).last();
    await expect(toast).toBeVisible({ timeout: 30_000 });
    number = ((await toast.innerText()).match(/Finalized as (\S+)/) ?? [])[1] ?? '';
    expect(number).not.toBe('');
  });
  return number;
}
