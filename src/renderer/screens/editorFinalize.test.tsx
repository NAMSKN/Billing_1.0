import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChallanDto } from '@shared/challanDto';
import type { OrderDto } from '@shared/orderDto';
import type { PaymentDto } from '@shared/paymentDto';
import { InvoiceStatus } from '@shared/domain/enums';
import { OrderStatus, OrderType } from '@shared/domain/order';
import { PaymentMode, VoucherDirection } from '@shared/domain/payment';
import { installFakeApi, ok } from '../test/fakeApi';
import { renderWithProviders } from '../test/render';
import { ChallanEditor } from './ChallanEditor';
import { OrderEditor } from './OrderEditor';
import { PaymentEditor } from './PaymentEditor';

/**
 * Finalize / confirm paths of the challan, order and voucher editors against
 * a fake window.api: each saves the latest draft first, then asks main to
 * finalize, and shows the issued number. (The invoice editor has its own file.)
 */

const TAX = { total_rate: '18', cgst_rate: '9', sgst_rate: '9', igst_rate: '18' };
const SETTINGS = {
  tax: TAX,
  numbering: { prefix: 'SE', pad_width: 3, scheme: 'FY', start_number: 1 },
  defaults: { payment_terms: '', notes: '', terms: '', declaration: '' },
} as never;

function masters() {
  return {
    parties: { list: () => ok([]) },
    company: { get: () => ok(null) },
    settings: { get: () => ok(SETTINGS) },
    onlineMode: { get: () => ok({ enabled: false, internet: false }) },
  };
}

describe('ChallanEditor finalize', () => {
  it('saves the new draft, finalizes it and shows the challan number', async () => {
    let saved: ChallanDto | null = null;
    const api = installFakeApi({
      ...masters(),
      orders: { listSummaries: () => ok([]) },
      challans: {
        saveDraft: (dto) => {
          saved = dto;
          return ok({ challan: dto });
        },
        finalize: () =>
          ok({ ...saved!, status: InvoiceStatus.FINALIZED, challan_number: 'DC/26-27/001' }),
      },
    });
    const { user } = renderWithProviders(<ChallanEditor challanId="new" onDone={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: /Finalize Challan/ }));

    await waitFor(() => expect(api.challans.finalize).toHaveBeenCalledTimes(1));
    const draft = saved as ChallanDto | null;
    expect(draft).not.toBeNull();
    expect(api.challans.finalize).toHaveBeenCalledWith({
      id: draft!.id,
      challanDate: draft!.challan_date,
    });
    expect(await screen.findByText('Finalized as DC/26-27/001')).toBeInTheDocument();
  });
});

describe('OrderEditor confirm', () => {
  it('saves the new draft, confirms it and shows the order number', async () => {
    let saved: OrderDto | null = null;
    const api = installFakeApi({
      ...masters(),
      orders: {
        saveDraft: (dto) => {
          saved = dto;
          return ok({ order: dto });
        },
        confirm: () =>
          ok({ ...saved!, status: OrderStatus.CONFIRMED, order_number: 'SO/26-27/001' }),
      },
    });
    const { user } = renderWithProviders(
      <OrderEditor orderId="new" orderType={OrderType.SALES_ORDER} onDone={vi.fn()} />,
    );

    await user.click(await screen.findByRole('button', { name: /Confirm Order/ }));

    await waitFor(() => expect(api.orders.confirm).toHaveBeenCalledTimes(1));
    const draft = saved as OrderDto | null;
    expect(api.orders.confirm).toHaveBeenCalledWith({
      id: draft!.id,
      orderDate: draft!.order_date,
    });
    expect(await screen.findByText('Confirmed as SO/26-27/001')).toBeInTheDocument();
  });
});

describe('PaymentEditor finalize', () => {
  const draft: PaymentDto = {
    id: 'pay-1',
    payment_number: null,
    status: InvoiceStatus.DRAFT,
    direction: VoucherDirection.RECEIPT,
    company_id: null,
    party_id: 'party-1',
    party: {
      party_id: 'party-1',
      name: 'DI-TECH MOULDS',
      gstin: '',
      pan: '',
      phone: '',
      address: { line: '', state_name: 'Karnataka', state_code: '29', godown: '' },
    },
    payment_date: '2026-11-30',
    amount: '14490.00',
    mode: PaymentMode.CASH,
    reference_no: '',
    remarks: '',
    allocations: [],
    cancelled_at: '',
    cancel_reason: '',
  };

  it('saves the voucher, finalizes it and shows the receipt number', async () => {
    const api = installFakeApi({
      ...masters(),
      payments: {
        get: () => ok(draft),
        saveDraft: () => ok(draft),
        finalize: () =>
          ok({ ...draft, status: InvoiceStatus.FINALIZED, payment_number: 'RCPT/26-27/001' }),
      },
    });
    const { user } = renderWithProviders(<PaymentEditor paymentId="pay-1" onDone={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: /^Finalize$/ }));

    await waitFor(() => expect(api.payments.finalize).toHaveBeenCalledTimes(1));
    // The draft fields are saved first, including the amount as a decimal string.
    expect(api.payments.saveDraft).toHaveBeenCalledWith({
      id: 'pay-1',
      input: expect.objectContaining({ amount: '14490.00', party_id: 'party-1' }) as unknown,
    });
    expect(api.payments.finalize).toHaveBeenCalledWith({ id: 'pay-1', paymentDate: '2026-11-30' });
    expect(await screen.findByText(/finalized: RCPT\/26-27\/001/)).toBeInTheDocument();
  });

  it('reports the failure and stays a draft when finalizing is refused', async () => {
    installFakeApi({
      ...masters(),
      payments: {
        get: () => ok(draft),
        saveDraft: () => ok(draft),
        finalize: () =>
          Promise.resolve({
            ok: false as const,
            error: { code: 'HANDLER_ERROR', message: 'Allocations exceed the voucher amount' },
          }),
      },
    });
    const { user } = renderWithProviders(<PaymentEditor paymentId="pay-1" onDone={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: /^Finalize$/ }));

    expect(await screen.findByText('Allocations exceed the voucher amount')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Finalize$/ })).toBeEnabled();
  });
});
