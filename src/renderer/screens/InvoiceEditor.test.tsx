import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvoiceDto } from '@shared/dto';
import { InvoiceKind, InvoiceStatus } from '@shared/domain/enums';
import { emptyInvoiceDto } from '../lib/invoiceDraft';
import { installFakeApi, ok } from '../test/fakeApi';
import { renderWithProviders } from '../test/render';
import { InvoiceEditor } from './InvoiceEditor';

/**
 * The invoice editor's finalize path, against a fake window.api: the screen
 * saves the latest edits, asks main to finalize, and shows the result. Money
 * and numbering live in main; here they come from the fake responses.
 */

let seq = 0;
const ids = () => `id-${++seq}`;

function draft(): InvoiceDto {
  return {
    ...emptyInvoiceDto(InvoiceKind.SALES, ids, '2026-11-30'),
    id: 'inv-1',
    customer_id: 'cust-1',
    place_of_supply: { state_name: 'Karnataka', state_code: '29' },
  };
}

function finalized(from: InvoiceDto): InvoiceDto {
  return { ...from, status: InvoiceStatus.FINALIZED, invoice_number: 'SE/26-27/043' };
}

const TAX = { total_rate: '18', cgst_rate: '9', sgst_rate: '9', igst_rate: '18' };

function installMasters(overrides: Parameters<typeof installFakeApi>[0] = {}) {
  return installFakeApi({
    customers: { list: () => ok([]) },
    parties: { list: () => ok([]) },
    challans: { listSummaries: () => ok([]) },
    company: { get: () => ok(null) },
    settings: {
      get: () =>
        ok({
          tax: TAX,
          numbering: { prefix: 'SE', pad_width: 3, scheme: 'FY', start_number: 1 },
          defaults: { payment_terms: '', notes: '', terms: '', declaration: '' },
        } as never),
    },
    costCentres: { list: () => ok([]) },
    onlineMode: { get: () => ok({ enabled: false, internet: false }) },
    ...overrides,
  });
}

beforeEach(() => {
  seq = 0;
});

describe('InvoiceEditor finalize', () => {
  it('saves the draft, finalizes it, and shows the issued number', async () => {
    const current = draft();
    const api = installMasters({
      invoices: {
        get: () => ok(current),
        saveDraft: (dto) => ok({ invoice: dto, warnings: [] }),
        finalize: () => ok(finalized(current)),
      },
    });
    const { user } = renderWithProviders(<InvoiceEditor invoiceId="inv-1" onDone={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: /Finalize Invoice/ }));

    await waitFor(() => expect(api.invoices.finalize).toHaveBeenCalledTimes(1));
    // The latest edits are saved before finalizing, with the chosen date.
    expect(api.invoices.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'inv-1', invoice_date: '2026-11-30' }),
    );
    expect(api.invoices.finalize).toHaveBeenCalledWith({ id: 'inv-1', invoiceDate: '2026-11-30' });
    expect(await screen.findByText('Finalized as SE/26-27/043')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Finalize Invoice/ })).not.toBeInTheDocument();
  });

  it('shows the first blocking issue and keeps the draft editable', async () => {
    const current = draft();
    installMasters({
      invoices: {
        get: () => ok(current),
        saveDraft: (dto) => ok({ invoice: dto, warnings: [] }),
        finalize: () =>
          Promise.resolve({
            ok: false as const,
            error: {
              code: 'FINALIZATION_BLOCKED',
              message: 'Invoice cannot be finalized',
              issues: [
                { field: 'customer', message: 'Select a customer', severity: 'blocking' as const },
              ],
            },
          }),
      },
    });
    const { user } = renderWithProviders(<InvoiceEditor invoiceId="inv-1" onDone={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: /Finalize Invoice/ }));

    expect(await screen.findByText('Select a customer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Finalize Invoice/ })).toBeEnabled();
  });

  it('reports an invoice that no longer exists instead of crashing', async () => {
    installMasters({ invoices: { get: () => ok(null) } });
    renderWithProviders(<InvoiceEditor invoiceId="gone" onDone={vi.fn()} />);
    expect(await screen.findByText('This invoice was not found.')).toBeInTheDocument();
  });
});
