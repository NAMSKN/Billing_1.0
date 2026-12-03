import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InvoiceDto } from '@shared/dto';
import type { ListPage, ListPageRequest } from '@shared/listPage';
import { InvoiceKind, InvoiceStatus } from '@shared/domain/enums';
import { emptyInvoiceDto } from '../lib/invoiceDraft';
import { installFakeApi, ok } from '../test/fakeApi';
import { renderWithProviders } from '../test/render';
import { InvoiceHistory } from './InvoiceHistory';

let seq = 0;
const ids = () => `id-${++seq}`;

function invoice(number: string | null, party: string): InvoiceDto {
  return {
    ...emptyInvoiceDto(InvoiceKind.SALES, ids, '2026-11-01'),
    invoice_number: number,
    status: number ? InvoiceStatus.FINALIZED : InvoiceStatus.DRAFT,
    party_name: party,
  };
}

const ROWS = [invoice('SE/26-27/043', 'DI-TECH MOULDS'), invoice(null, 'Acme Tools')];

function page(
  req: ListPageRequest,
  rows = ROWS,
): Promise<{ ok: true; data: ListPage<InvoiceDto> }> {
  return ok({ rows, total: rows.length, offset: req.offset ?? 0, limit: req.limit ?? 50 }) as never;
}

function setup(listPage = vi.fn((req: ListPageRequest) => page(req))) {
  installFakeApi({
    invoices: { listPage },
    onlineMode: { get: () => ok({ enabled: false, internet: false }) },
  });
  const rendered = renderWithProviders(<InvoiceHistory onOpen={vi.fn()} onNew={vi.fn()} />);
  return { listPage, ...rendered };
}

describe('InvoiceHistory', () => {
  it('lists the first page from the database query', async () => {
    const { listPage } = setup();
    expect(await screen.findByText('SE/26-27/043')).toBeInTheDocument();
    expect(screen.getByText('Acme Tools')).toBeInTheDocument();
    expect(listPage).toHaveBeenCalledWith({
      search: undefined,
      status: undefined,
      offset: 0,
      limit: 50,
    });
  });

  it('sends the search text to the query after typing stops', async () => {
    const { listPage, user } = setup();
    await screen.findByText('SE/26-27/043');
    await user.type(screen.getByPlaceholderText(/Search by number or company/), '043');
    await waitFor(() =>
      expect(listPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: '043', offset: 0 }),
      ),
    );
  });

  it('sends the status filter to the query', async () => {
    const { listPage, user } = setup();
    await screen.findByText('SE/26-27/043');
    await user.selectOptions(screen.getByRole('combobox'), InvoiceStatus.DRAFT);
    await waitFor(() =>
      expect(listPage).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'DRAFT' })),
    );
  });

  it('shows a retryable error when the list cannot be loaded', async () => {
    const listPage = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        error: { code: 'HANDLER_ERROR', message: 'Database is busy' },
      }),
    );
    setup(listPage as never);
    expect(await screen.findByText('Database is busy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument();
  });
});
