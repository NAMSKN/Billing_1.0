import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { App } from '../renderer/App';
import { seededIdGenerator } from './ids';
import { installDemoApi } from './mockApi';
import type { DemoApi } from './mockApi';

/**
 * Smoke test: the real, unchanged renderer App running on the in-memory demo api.
 * Walks every sidebar screen and the main document flows; nothing may log an
 * error or leave a screen on a spinner / error panel.
 */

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
] as const;

let demo: DemoApi;
let errorSpy: MockInstance<typeof console.error>;
let warnSpy: MockInstance<typeof console.warn>;

beforeEach(() => {
  window.localStorage.clear();
  demo = installDemoApi({ ids: seededIdGenerator(4242) });
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  expect(errorSpy.mock.calls).toEqual([]);
  expect(warnSpy.mock.calls).toEqual([]);
});

/** Waits until no spinner is showing, then asserts no error panel is on screen. */
async function settled(): Promise<void> {
  await waitFor(() => expect(document.querySelector('.animate-spin')).toBeNull(), {
    timeout: 8000,
  });
  expect(screen.queryByText('Could not load data')).toBeNull();
  expect(screen.queryByText(/something went wrong/i)).toBeNull();
  expect(document.querySelector('main [role="alert"]')).toBeNull();
}

async function go(user: ReturnType<typeof userEvent.setup>, label: string): Promise<void> {
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  await user.click(within(nav).getByRole('button', { name: label }));
  await waitFor(() =>
    expect(within(nav).getByRole('button', { name: label })).toHaveAttribute(
      'aria-current',
      'page',
    ),
  );
  await settled();
}

describe('demo smoke: real App on the demo api', () => {
  it('walks every sidebar screen including Manage Stock', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('navigation', { name: 'Main' });
    await settled();
    for (const label of SCREENS) {
      await go(user, label);
      expect(screen.getByRole('main').textContent?.trim().length ?? 0).toBeGreaterThan(20);
    }
    // Inventory is on by default in the demo store, so the stock entry shows up.
    await go(user, 'Manage Stock');
  }, 120000);

  it('opens an invoice, creates one, finalizes it and previews it', async () => {
    const user = userEvent.setup();
    render(<App />);
    await go(user, 'Invoices');

    // Open the first finalized invoice from the history list.
    const firstRow = (await screen.findAllByRole('button', { name: /Open/ }))[0];
    expect(firstRow).toBeDefined();
    await user.click(firstRow);
    await screen.findByText(/finalized historical record|draft — editable/i);
    await settled();
    await user.click(screen.getByRole('button', { name: /Back/ }));
    await settled();

    // New sales invoice: pick a customer and a catalogue product.
    await user.click(screen.getByRole('button', { name: /Sales Invoice/ }));
    await screen.findByText(/Sales Invoice draft/);
    await settled();
    const customer = screen.getByRole('combobox', { name: 'Customer' });
    const customerOption = within(customer).getAllByRole('option')[1] as HTMLOptionElement;
    await user.selectOptions(customer, customerOption.value);
    await user.click(screen.getByRole('button', { name: /Add from Catalogue/ }));
    const picker = await screen.findByRole('dialog');
    await waitFor(() => expect(within(picker).queryByText('Loading…')).toBeNull());
    const firstProduct = within(picker)
      .getAllByRole('button')
      .find((b) => /HSN|%/.test(b.textContent ?? ''));
    expect(firstProduct).toBeDefined();
    await user.click(firstProduct as HTMLElement);
    // A new invoice starts with one blank line; drop it so only the catalogue line remains.
    const removeButtons = await screen.findAllByRole('button', { name: 'Remove line' });
    await user.click(removeButtons[0]);
    await waitFor(() =>
      expect(screen.queryAllByRole('button', { name: 'Remove line' })).toHaveLength(0),
    );
    await waitFor(() => expect(screen.getAllByText(/Grand Total/).length).toBeGreaterThan(0));

    await user.click(screen.getByRole('button', { name: /Save Draft/ }));
    await screen.findByText('Draft saved');
    await user.click(screen.getByRole('button', { name: /Finalize Invoice/ }));
    const finalizedToast = await screen.findByText(/Finalized as /).catch((err: unknown) => {
      const live = Array.from(document.querySelectorAll('[aria-live]'))
        .map((n) => n.textContent)
        .join(' | ');
      throw new Error(`No finalize toast. Toasts: ${live}. ${String(err).slice(0, 80)}`);
    });
    const number = /Finalized as (\S+)/.exec(finalizedToast.textContent ?? '')?.[1] ?? '';
    expect(number).toMatch(/^[A-Z]+\/\d{2}-\d{2}\/\d{3,}$/);
    await screen.findByRole('button', { name: /Preview PDF/ });

    // Preview opens the overlay with the number inside the iframe document.
    await user.click(screen.getByRole('button', { name: /Preview PDF/ }));
    await user.click(await screen.findByRole('button', { name: 'Preview' }));
    const overlay = await waitFor(() => {
      const el = document.getElementById('demo-preview-overlay');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const frame = overlay.querySelector('iframe');
    expect(frame?.getAttribute('srcdoc') ?? '').toContain(number);
    await user.click(within(overlay).getByRole('button', { name: 'Close preview' }));
    expect(document.getElementById('demo-preview-overlay')).toBeNull();
  }, 120000);

  it('opens a party editor, a product view, a draft order, a challan and records a receipt', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Party editor: open, save unchanged, modal closes.
    await go(user, 'Customers / Vendors');
    await user.click((await screen.findAllByRole('button', { name: /Edit/ }))[0]);
    const partyDialog = await screen.findByRole('dialog');
    await within(partyDialog).findByText('Basic Information');
    await user.click(within(partyDialog).getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Product view modal.
    await go(user, 'Products / Services');
    await user.click((await screen.findAllByRole('button', { name: /View/ }))[0]);
    const productDialog = await screen.findByRole('dialog');
    await within(productDialog).findByText('Pricing');
    await user.click(
      within(productDialog).getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Draft order: open and confirm it.
    await go(user, 'Orders');
    const draftRow = (await screen.findAllByRole('row')).find((r) =>
      /Draft/.test(r.textContent ?? ''),
    );
    expect(draftRow).toBeDefined();
    await user.click(within(draftRow as HTMLElement).getByRole('button', { name: /Open/ }));
    await user.click(await screen.findByRole('button', { name: /Confirm Order/ }));
    await screen.findByText(/Confirmed as /);
    await screen.findByRole('button', { name: /Mark Completed/ });

    // Challan: open the first one.
    await go(user, 'Delivery Challans');
    await user.click((await screen.findAllByRole('button', { name: /Open/ }))[0]);
    await screen.findByRole('button', { name: /Preview PDF/ }).catch(async () => {
      await screen.findByRole('button', { name: /Finalize/ });
    });
    await settled();

    // Receipt with allocation against an open invoice of a customer.
    const open = Array.from(demo.store.invoices.values()).find(
      (i) =>
        i.status === 'FINALIZED' &&
        i.kind === 'SALES' &&
        i.payment_status !== 'PAID' &&
        i.customer_id,
    );
    expect(open?.customer_id).toBeTruthy();
    await go(user, 'Receipts');
    await user.click(await screen.findByRole('button', { name: /New Receipt/ }));
    const party = (await screen.findAllByRole('combobox'))[0];
    await waitFor(() => expect(within(party).getAllByRole('option').length).toBeGreaterThan(1));
    await user.selectOptions(party, open?.customer_id ?? '');
    const amount = screen.getAllByRole('textbox')[0];
    await user.clear(amount);
    await user.type(amount, '100');
    await user.click(screen.getByRole('button', { name: /Find open invoices/ }));
    const allocate = (await screen.findAllByPlaceholderText('0.00'))[0];
    await user.type(allocate, '100');
    await user.click(screen.getByRole('button', { name: /Confirm allocations/ }));
    const confirmDialog = await screen.findByRole('dialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Confirm allocations' }));
    await screen.findByText('Allocations confirmed and applied to invoices');
    await user.click(screen.getByRole('button', { name: /Finalize/ }));
    await screen.findByText(/Receipt finalized: /);
  }, 120000);

  it('enables App Lock with a PIN, locks and unlocks', async () => {
    const user = userEvent.setup();
    render(<App />);
    await go(user, 'Settings');
    await user.type(await screen.findByLabelText(/Set New Security PIN/), '2468');
    await user.click(screen.getByRole('button', { name: 'Enable PIN Lock' }));
    await screen.findByText('Security PIN lock updated');
    await user.click(await screen.findByRole('button', { name: /Lock now/ }));
    const pin = await screen.findByLabelText('Security PIN');
    await user.type(pin, '2468');
    await waitFor(() => expect(screen.queryByLabelText('Security PIN')).toBeNull());
    await screen.findByRole('navigation', { name: 'Main' });
  }, 120000);
});
