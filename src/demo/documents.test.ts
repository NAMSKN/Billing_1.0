import { describe, expect, it } from 'vitest';
import type { ChallanLineDto } from '@shared/challanDto';
import { Money, formatMoney } from '@shared/domain/money';
import { outstandingEntries } from '@shared/domain/invoiceReports';
import type { InvoiceDto, InvoiceLineDto } from '@shared/dto';
import type { OrderLineDto } from '@shared/orderDto';
import { buildDashboardReport } from './handlers/dashboard';
import { challanPreviewHtml } from './handlers/challans';
import { orderPreviewHtml } from './handlers/orders';
import { voucherPreviewHtml } from './handlers/payments';
import { invoicePreviewHtml } from './handlers/pdf';
import { esc } from './preview/documents';
import { findParty } from './seed/lookup';
import type { DemoApi } from './mockApi';
import { TEST_TODAY, data, failure, testDemo } from './testSupport';

type Demo = DemoApi;

const STATE_BY_PARTY = (demo: Demo, name: string) => {
  const party = findParty(demo.store, name);
  return {
    id: party.id,
    place: {
      state_name: party.billing_address.state,
      state_code: party.billing_address.state_code,
    },
  };
};

function invoiceLine(rate = '1000.00', quantity = '2'): InvoiceLineDto {
  return {
    id: crypto.randomUUID(),
    sequence: 0,
    item_type: 'PRODUCT',
    product_id: null,
    job_or_mould_reference: '',
    component_or_part: '',
    operation: '',
    description: 'Test insert',
    specification: '',
    hsn_sac: '8207',
    quantity,
    unit: 'nos',
    rate,
    discount_percent: '0',
    tax_treatment: 'TAXABLE',
    tax_rate: '18',
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  };
}

async function newDraft(
  demo: Demo,
  partyName: string,
  date: string,
  lines: InvoiceLineDto[] = [invoiceLine()],
): Promise<InvoiceDto> {
  const party = STATE_BY_PARTY(demo, partyName);
  const created = await data(demo.api.invoices.createDraft());
  const saved = await data(
    demo.api.invoices.saveDraft({
      ...created,
      invoice_date: date,
      customer_id: party.id,
      place_of_supply: party.place,
      lines,
    }),
  );
  return saved.invoice;
}

async function finalized(
  demo: Demo,
  partyName: string,
  date: string,
  lines?: InvoiceLineDto[],
): Promise<InvoiceDto> {
  const draft = await newDraft(demo, partyName, date, lines);
  return data(demo.api.invoices.finalize({ id: draft.id, invoiceDate: date }));
}

const seqLabel = (n: number) => String(n).padStart(3, '0');

describe('invoice drafts', () => {
  it('saves, reads back and deletes a draft; a finalized invoice cannot be deleted', async () => {
    const demo = testDemo();
    const draft = await newDraft(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect(draft.status).toBe('DRAFT');
    expect(draft.invoice_number).toBeNull();
    expect(draft.lines).toHaveLength(1);
    expect(await data(demo.api.invoices.get(draft.id))).toEqual(draft);

    expect(await data(demo.api.invoices.deleteDraft(draft.id))).toBe(true);
    expect(await data(demo.api.invoices.get(draft.id))).toBeNull();

    const done = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    const error = await failure(demo.api.invoices.deleteDraft(done.id));
    expect(error.code).toBe('INVOICE_NOT_DRAFT');
    expect(await failure(demo.api.invoices.saveDraft(done))).toMatchObject({
      code: 'INVOICE_NOT_DRAFT',
    });
  });

  it('reports warnings on save, not errors, for an incomplete draft', async () => {
    const demo = testDemo({ withSeedData: false });
    const created = await data(demo.api.invoices.createDraft());
    const saved = await data(demo.api.invoices.saveDraft(created));
    expect(saved.warnings.map((w) => w.message)).toContain('invoice has no line items');
    expect(saved.warnings.every((w) => w.severity === 'warning')).toBe(true);
  });

  it('duplicates into a new draft without id, number, snapshot or payment status', async () => {
    const demo = testDemo();
    const source = await finalized(demo, 'Kaveri Plastics Industries', '2026-06-10');
    const copy = await data(demo.api.invoices.duplicate(source.id));
    expect(copy.id).not.toBe(source.id);
    expect(copy.status).toBe('DRAFT');
    expect(copy.invoice_number).toBeNull();
    expect(copy.payment_status).toBe('UNPAID');
    expect(copy.totals).toBeNull();
    expect(copy.snapshot_lines).toBeUndefined();
    expect(copy.lines[0]?.id).not.toBe(source.lines[0]?.id);
    expect(copy.lines[0]?.taxable_amount).toBeNull();
    expect(copy.customer_id).toBe(source.customer_id);
  });
});

describe('invoice finalization', () => {
  it('blocks finalization with the strict validation issues', async () => {
    const demo = testDemo();
    const created = await data(demo.api.invoices.createDraft());
    await data(
      demo.api.invoices.saveDraft({
        ...created,
        place_of_supply: { state_name: '', state_code: '' },
      }),
    );
    const error = await failure(
      demo.api.invoices.finalize({ id: created.id, invoiceDate: '2026-06-10' }),
    );
    expect(error.code).toBe('FINALIZATION_BLOCKED');
    const messages = (error.issues ?? []).map((i) => i.message);
    expect(messages).toContain('customer name is required');
    expect(messages).toContain('place of supply is required');
    expect(messages).toContain('at least one line item is required');
    expect(error.issues?.every((i) => i.severity === 'blocking')).toBe(true);

    const readiness = await data(
      demo.api.invoices.checkReadiness({ invoice: created, invoiceDate: '2026-06-10' }),
    );
    expect(readiness.blocking.map((i) => i.message)).toContain('customer name is required');
    // The failed finalize left the draft untouched and issued no number.
    expect((await data(demo.api.invoices.get(created.id)))?.status).toBe('DRAFT');
  });

  it('splits intra-state tax into CGST + SGST and inter-state tax into IGST, exactly', async () => {
    const demo = testDemo();
    const intra = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect(intra.totals).toMatchObject({
      total_taxable: '2000.00',
      total_cgst: '180.00',
      total_sgst: '180.00',
      total_igst: '0.00',
      grand_total: '2360.00',
    });
    const inter = await finalized(demo, 'Kaveri Plastics Industries', '2026-06-10');
    expect(inter.totals).toMatchObject({
      total_cgst: '0.00',
      total_sgst: '0.00',
      total_igst: '360.00',
      grand_total: '2360.00',
    });
    expect(inter.grand_total_words).toMatch(/two thousand three hundred/i);
    expect(inter.tax_summary?.[0]?.igst_amount).toBe('360.00');
    expect(inter.snapshot_lines).toHaveLength(1);
    expect(inter.seller?.name).toBe('Shree Precision Moulds & Tools');
  });

  it('rounds off to the whole rupee with the shared engine', async () => {
    const demo = testDemo();
    const invoice = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10', [
      invoiceLine('333.33', '3'),
    ]);
    // Taxable 999.99; CGST and SGST are 90.00 each; raw total 1179.99 rounds up to 1180.00.
    expect(invoice.totals).toMatchObject({
      total_taxable: '999.99',
      total_cgst: '90.00',
      total_sgst: '90.00',
      raw_total: '1179.99',
      round_off: '0.01',
      grand_total: '1180.00',
    });
  });

  it('allocates consecutive numbers per scope and financial year', async () => {
    const demo = testDemo();
    const { store } = demo;
    const nextNew = (store.sequences.get('SE/26-27') ?? 0) + 1;
    const first = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    const second = await finalized(demo, 'Kaveri Plastics Industries', '2026-06-11');
    expect(first.invoice_number).toBe(`SE/26-27/${seqLabel(nextNew)}`);
    expect(second.invoice_number).toBe(`SE/26-27/${seqLabel(nextNew + 1)}`);

    // 31 March belongs to the previous financial year and its own counter.
    const nextOld = (store.sequences.get('SE/25-26') ?? 0) + 1;
    const march = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-03-31');
    const april = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-04-01');
    expect(march.invoice_number).toBe(`SE/25-26/${seqLabel(nextOld)}`);
    expect(april.invoice_number).toBe(`SE/26-27/${seqLabel(nextNew + 2)}`);

    // Other kinds count in their own scopes.
    const nextJob = (store.sequences.get('JW/26-27') ?? 0) + 1;
    const draft = await newDraft(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-12');
    await data(demo.api.invoices.saveDraft({ ...draft, kind: 'JOB_WORK' }));
    const job = await data(demo.api.invoices.finalize({ id: draft.id, invoiceDate: '2026-06-12' }));
    expect(job.invoice_number).toBe(`JW/26-27/${seqLabel(nextJob)}`);
  });

  it('keeps a cancelled invoice and its number, and never reuses the number', async () => {
    const demo = testDemo();
    const first = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    const reasonError = await failure(demo.api.invoices.cancel({ id: first.id, reason: '  ' }));
    expect(reasonError.code).toBe('VALIDATION');

    const cancelled = await data(
      demo.api.invoices.cancel({ id: first.id, reason: 'Issued to the wrong customer' }),
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.invoice_number).toBe(first.invoice_number);
    expect(cancelled.cancel_reason).toBe('Issued to the wrong customer');
    expect(cancelled.totals).toEqual(first.totals);

    const next = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect(next.invoice_number).not.toBe(first.invoice_number);
    const kept = await data(demo.api.invoices.get(first.id));
    expect(kept?.invoice_number).toBe(first.invoice_number);

    // A draft cannot be cancelled.
    const draft = await newDraft(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect((await failure(demo.api.invoices.cancel({ id: draft.id, reason: 'x' }))).code).toBe(
      'INVOICE_NOT_FINALIZED',
    );
  });

  it('records a purchase bill with its supplier bill and its own numbering scope', async () => {
    const demo = testDemo();
    const vendor = STATE_BY_PARTY(demo, 'Mahalaxmi Tool Steels');
    const created = await data(demo.api.invoices.createDraft());
    const draft = {
      ...created,
      kind: 'PURCHASE' as const,
      invoice_date: '2026-06-10',
      party_id: vendor.id,
      place_of_supply: vendor.place,
      lines: [invoiceLine('4300.00', '2')],
    };
    await data(demo.api.invoices.saveDraft(draft));
    const missing = await failure(
      demo.api.invoices.finalize({ id: draft.id, invoiceDate: '2026-06-10' }),
    );
    expect((missing.issues ?? []).map((i) => i.message)).toContain(
      "supplier's bill number is required for a purchase bill",
    );

    await data(
      demo.api.invoices.saveDraft({
        ...draft,
        supplier_bill_number: 'MTS/9001',
        supplier_bill_date: '2026-06-09',
      }),
    );
    const done = await data(
      demo.api.invoices.finalize({ id: draft.id, invoiceDate: '2026-06-10' }),
    );
    expect(done.invoice_number).toMatch(/^PB\/26-27\/\d{3}$/);
    expect(done.supplier_bill_number).toBe('MTS/9001');
    expect(done.party_name).toBe('Mahalaxmi Tool Steels');
  });
});

describe('payment allocation', () => {
  async function receipt(demo: Demo, partyName: string, amount: string) {
    const party = findParty(demo.store, partyName);
    const draft = await data(demo.api.payments.createDraft('RECEIPT'));
    await data(
      demo.api.payments.saveDraft({
        id: draft.id,
        input: {
          direction: 'RECEIPT',
          party_id: party.id,
          payment_date: '2026-06-12',
          amount,
          mode: 'BANK_TRANSFER',
          reference_no: 'UTR1',
          remarks: '',
        },
      }),
    );
    return data(demo.api.payments.finalize({ id: draft.id, paymentDate: '2026-06-12' }));
  }
  const outstandingOf = async (demo: Demo, id: string) =>
    (await data(demo.api.invoices.listSummaries())).find((i) => i.id === id);

  it('derives payment status and outstanding from confirmed allocations only', async () => {
    const demo = testDemo();
    const invoice = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect((await outstandingOf(demo, invoice.id))?.outstanding).toBe('2360.00');

    const first = await receipt(demo, 'Bharat Auto Components Pvt Ltd', '1000.00');
    expect(first.payment_number).toMatch(/^RCPT\/26-27\/\d{3}$/);
    const candidates = await data(demo.api.payments.allocatableInvoices(first.id));
    expect(candidates.find((c) => c.invoice_id === invoice.id)?.outstanding).toBe('2360.00');

    // A draft allocation changes nothing.
    await data(
      demo.api.payments.setDraftAllocations({
        id: first.id,
        allocations: [{ invoice_id: invoice.id, amount: '1000.00' }],
      }),
    );
    expect((await outstandingOf(demo, invoice.id))?.payment_status).toBe('UNPAID');

    await data(
      demo.api.payments.confirmAllocations({
        id: first.id,
        allocations: [{ invoice_id: invoice.id, amount: '1000.00' }],
      }),
    );
    let view = await outstandingOf(demo, invoice.id);
    expect(view?.payment_status).toBe('PARTIAL');
    expect(view?.outstanding).toBe('1360.00');

    const second = await receipt(demo, 'Bharat Auto Components Pvt Ltd', '1360.00');
    await data(
      demo.api.payments.confirmAllocations({
        id: second.id,
        allocations: [{ invoice_id: invoice.id, amount: '1360.00' }],
      }),
    );
    view = await outstandingOf(demo, invoice.id);
    expect(view?.payment_status).toBe('PAID');
    expect(view?.outstanding).toBe('0.00');
    const after = await data(demo.api.payments.allocatableInvoices(second.id));
    expect(after.some((c) => c.invoice_id === invoice.id)).toBe(false);

    // Cancelling the first receipt drops its allocation; its number stays.
    const cancelled = await data(
      demo.api.payments.cancel({ id: first.id, reason: 'Cheque bounced' }),
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.payment_number).toBe(first.payment_number);
    view = await outstandingOf(demo, invoice.id);
    expect(view?.payment_status).toBe('PARTIAL');
    expect(view?.outstanding).toBe('1000.00');
  });

  it('refuses allocations above the voucher amount or the invoice outstanding', async () => {
    const demo = testDemo();
    const invoice = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    const voucher = await receipt(demo, 'Bharat Auto Components Pvt Ltd', '1000.00');
    const tooMuch = await failure(
      demo.api.payments.confirmAllocations({
        id: voucher.id,
        allocations: [{ invoice_id: invoice.id, amount: '1500.00' }],
      }),
    );
    expect(tooMuch.code).toBe('ALLOCATION_INVALID');
    expect(tooMuch.message).toContain('exceeds voucher amount');

    const big = await receipt(demo, 'Bharat Auto Components Pvt Ltd', '5000.00');
    const overInvoice = await failure(
      demo.api.payments.confirmAllocations({
        id: big.id,
        allocations: [{ invoice_id: invoice.id, amount: '2400.00' }],
      }),
    );
    expect(overInvoice.message).toContain('exceeds outstanding 2360.00');
    expect((await outstandingOf(demo, invoice.id))?.payment_status).toBe('UNPAID');
  });

  it('requires a customer for a receipt and a positive amount, and duplicates to a draft', async () => {
    const demo = testDemo();
    const draft = await data(demo.api.payments.createDraft('RECEIPT'));
    const vendor = findParty(demo.store, 'Mahalaxmi Tool Steels');
    await data(
      demo.api.payments.saveDraft({
        id: draft.id,
        input: {
          direction: 'RECEIPT',
          party_id: vendor.id,
          payment_date: '2026-06-12',
          amount: '0',
          mode: 'CASH',
          reference_no: '',
          remarks: '',
        },
      }),
    );
    const error = await failure(
      demo.api.payments.finalize({ id: draft.id, paymentDate: '2026-06-12' }),
    );
    expect(error.message).toContain('A receipt requires a customer party.');
    expect(error.message).toContain('Amount must be greater than zero.');

    const done = await receipt(demo, 'Kaveri Plastics Industries', '500.00');
    const copy = await data(demo.api.payments.duplicate(done.id));
    expect(copy.status).toBe('DRAFT');
    expect(copy.payment_number).toBeNull();
    expect(copy.allocations).toEqual([]);
    expect(copy.amount).toBe('500.00');
  });
});

describe('orders', () => {
  const orderLine = (type: 'PRODUCT' | 'SERVICE' = 'PRODUCT'): OrderLineDto => ({
    id: crypto.randomUUID(),
    sequence: 0,
    item_type: type,
    product_id: null,
    description: 'Order item',
    hsn_sac: '8207',
    quantity: '3',
    unit: 'nos',
    rate: '500.00',
    discount_percent: '0',
    tax_treatment: 'TAXABLE',
    tax_rate: '18',
    note: '',
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  });

  async function draftOrder(
    demo: Demo,
    partyName: string,
    type: 'SALES_ORDER' | 'PURCHASE_ORDER' | 'SERVICE_REQUEST',
    lines: OrderLineDto[],
  ) {
    const party = STATE_BY_PARTY(demo, partyName);
    const created = await data(demo.api.orders.createDraft());
    const saved = await data(
      demo.api.orders.saveDraft({
        ...created,
        order_type: type,
        order_date: '2026-06-10',
        party_id: party.id,
        place_of_supply: party.place,
        lines,
      }),
    );
    return saved.order;
  }

  it('confirms, completes and converts into a new invoice draft; transitions are enforced', async () => {
    const demo = testDemo();
    const draft = await draftOrder(demo, 'Kaveri Plastics Industries', 'SALES_ORDER', [
      orderLine(),
    ]);
    expect(draft.status).toBe('DRAFT');
    expect((await failure(demo.api.orders.convertToInvoice(draft.id))).code).toBe(
      'ORDER_CONVERT_BLOCKED',
    );
    expect((await failure(demo.api.orders.complete(draft.id))).code).toBe(
      'ORDER_TRANSITION_INVALID',
    );

    const next = (demo.store.sequences.get('SO/26-27') ?? 0) + 1;
    const confirmed = await data(
      demo.api.orders.confirm({ id: draft.id, orderDate: '2026-06-10' }),
    );
    expect(confirmed.status).toBe('CONFIRMED');
    expect(confirmed.order_number).toBe(`SO/26-27/${seqLabel(next)}`);
    expect(confirmed.totals?.total_igst).toBe('270.00');
    expect(confirmed.totals?.grand_total).toBe('1770.00');

    const converted = await data(demo.api.orders.convertToInvoice(draft.id));
    const invoice = await data(demo.api.invoices.get(converted.invoiceId));
    expect(invoice?.status).toBe('DRAFT');
    expect(invoice?.kind).toBe('SALES');
    expect(invoice?.source_document_id).toBe(draft.id);
    expect(invoice?.source_document_number).toBe(confirmed.order_number);
    expect(invoice?.invoice_number).toBeNull();
    expect((await data(demo.api.orders.get(draft.id)))?.converted_invoice_id).toBe(invoice?.id);

    const done = await data(demo.api.orders.complete(draft.id));
    expect(done.status).toBe('COMPLETED');
    expect((await failure(demo.api.orders.cancel({ id: draft.id, reason: 'x' }))).code).toBe(
      'ORDER_TRANSITION_INVALID',
    );

    // Deleting the converted draft makes the order convertible again.
    await data(demo.api.invoices.deleteDraft(converted.invoiceId));
    expect((await data(demo.api.orders.get(draft.id)))?.converted_invoice_id).toBeNull();
  });

  it('blocks confirmation for the wrong party role and for a service request with products', async () => {
    const demo = testDemo();
    const purchase = await draftOrder(demo, 'Kaveri Plastics Industries', 'PURCHASE_ORDER', [
      orderLine(),
    ]);
    const a = await failure(demo.api.orders.confirm({ id: purchase.id, orderDate: '2026-06-10' }));
    expect(a.code).toBe('ORDER_CONFIRM_BLOCKED');
    expect(a.issues?.map((i) => i.message)).toContain('A purchase order requires a vendor party.');

    const service = await draftOrder(demo, 'Kaveri Plastics Industries', 'SERVICE_REQUEST', [
      orderLine('PRODUCT'),
    ]);
    const b = await failure(demo.api.orders.confirm({ id: service.id, orderDate: '2026-06-10' }));
    expect(b.issues?.map((i) => i.message)).toContain(
      'A service request may contain service items only.',
    );

    const cancelled = await data(demo.api.orders.cancel({ id: purchase.id, reason: 'Not needed' }));
    expect(cancelled.status).toBe('CANCELLED');
    const dup = await data(demo.api.orders.duplicate(purchase.id));
    expect(dup.status).toBe('DRAFT');
    expect(dup.order_number).toBeNull();
  });
});

describe('challans', () => {
  const challanLine = (): ChallanLineDto => ({
    id: crypto.randomUUID(),
    sequence: 0,
    description: 'Core insert',
    hsn_sac: '8207',
    quantity: '2',
    unit: 'nos',
    rate: '1000.00',
    discount_percent: '0',
    tax_treatment: 'TAXABLE',
    tax_rate: '18',
    note: '',
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  });

  it('runs the lifecycle: draft, finalize with a DC number, cancel, duplicate, delete', async () => {
    const demo = testDemo();
    const party = STATE_BY_PARTY(demo, 'Bharat Auto Components Pvt Ltd');
    const created = await data(demo.api.challans.createDraft());
    const blocked = await failure(
      demo.api.challans.finalize({ id: created.id, challanDate: '2026-06-10' }),
    );
    expect(blocked.message).toBe('challan has no party selected');

    const saved = await data(
      demo.api.challans.saveDraft({
        ...created,
        challan_date: '2026-06-10',
        party_id: party.id,
        place_of_supply: party.place,
        lines: [],
      }),
    );
    const noLines = await failure(
      demo.api.challans.finalize({ id: saved.challan.id, challanDate: '2026-06-10' }),
    );
    expect(noLines.code).toBe('CHALLAN_FINALIZATION_BLOCKED');
    expect(noLines.issues?.map((i) => i.message)).toContain('At least one line item is required.');

    await data(demo.api.challans.saveDraft({ ...saved.challan, lines: [challanLine()] }));
    const next = (demo.store.sequences.get('DC/26-27') ?? 0) + 1;
    const done = await data(
      demo.api.challans.finalize({ id: created.id, challanDate: '2026-06-10' }),
    );
    expect(done.challan_number).toBe(`DC/26-27/${seqLabel(next)}`);
    expect(done.totals?.grand_total).toBe('2360.00');
    expect(done.party.name).toBe('Bharat Auto Components Pvt Ltd');

    const cancelled = await data(
      demo.api.challans.cancel({ id: done.id, reason: 'Goods not dispatched' }),
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.challan_number).toBe(done.challan_number);

    const copy = await data(demo.api.challans.duplicate(done.id));
    expect(copy.status).toBe('DRAFT');
    expect(copy.challan_number).toBeNull();
    expect(await data(demo.api.challans.deleteDraft(copy.id))).toBe(true);
    expect((await failure(demo.api.challans.deleteDraft(done.id))).code).toBe('CHALLAN_NOT_DRAFT');
  });
});

describe('dashboard', () => {
  it('equals the exact sums over the seeded finalized sales invoices', async () => {
    const { api, store } = testDemo();
    const report = await data(api.dashboard.report());
    const invoices = await data(api.invoices.listSummaries());
    const sales = invoices.filter((i) => i.status === 'FINALIZED' && i.kind !== 'PURCHASE');
    expect(sales.length).toBeGreaterThan(10);

    let total = new Money(0);
    let tax = new Money(0);
    let open = new Money(0);
    for (const invoice of sales) {
      const t = invoice.totals;
      if (!t) throw new Error('finalized invoice without totals');
      total = total.plus(t.grand_total);
      tax = tax.plus(t.total_cgst).plus(t.total_sgst).plus(t.total_igst);
      if (invoice.payment_status !== 'PAID') open = open.plus(t.grand_total);
    }
    expect(report.has_data).toBe(true);
    expect(report.kpi.total_sales).toBe(total.toFixed(2));
    expect(report.kpi.total_tax).toBe(tax.toFixed(2));
    expect(report.kpi.finalized_count).toBe(sales.length);
    expect(report.kpi.receivables_total).toBe(open.toFixed(2));
    expect(
      new Money(report.kpi.receivables_unpaid).plus(report.kpi.receivables_partial).toFixed(2),
    ).toBe(open.toFixed(2));

    expect(report.months).toHaveLength(12);
    const monthSum = report.months.reduce((s, m) => s.plus(m.sales_amount), new Money(0));
    expect(monthSum.toFixed(2)).toBe(total.toFixed(2));
    expect(report.months[report.months.length - 1]?.key).toBe(TEST_TODAY.slice(0, 7));
    expect(report.top_customers.length).toBeGreaterThan(0);
    expect(report.best_selling.length).toBeGreaterThan(0);
    expect(report.low_stock_total).toBeGreaterThan(0);
    expect(buildDashboardReport(store)).toEqual(report);
  });

  it('is empty-safe on a store without documents', async () => {
    const { api } = testDemo({ withSeedData: false });
    const report = await data(api.dashboard.report());
    expect(report.has_data).toBe(false);
    expect(report.kpi.total_sales).toBe('0.00');
  });
});

describe('seed data', () => {
  it('has drafts, finalized and cancelled documents with mixed payment status', async () => {
    const { api } = testDemo();
    const invoices = await data(api.invoices.listSummaries());
    const byStatus = (s: string) => invoices.filter((i) => i.status === s);
    expect(byStatus('DRAFT').length).toBeGreaterThanOrEqual(3);
    expect(byStatus('CANCELLED').length).toBeGreaterThanOrEqual(2);
    expect(byStatus('FINALIZED').length).toBeGreaterThanOrEqual(20);
    const kinds = new Set(invoices.map((i) => i.kind));
    expect([...kinds].sort()).toEqual(['CUSTOM', 'JOB_WORK', 'PURCHASE', 'SALES']);

    const finalizedSales = byStatus('FINALIZED').filter((i) => i.kind !== 'PURCHASE');
    const statuses = new Set(finalizedSales.map((i) => i.payment_status));
    expect([...statuses].sort()).toEqual(['PAID', 'PARTIAL', 'UNPAID']);
    expect(invoices.some((i) => i.totals && new Money(i.totals.total_igst).greaterThan(0))).toBe(
      true,
    );
    expect(invoices.some((i) => i.totals && new Money(i.totals.total_cgst).greaterThan(0))).toBe(
      true,
    );
    expect(invoices.some((i) => i.cost_centre_id)).toBe(true);

    // GST, aging and purchase-bill screens all have inputs.
    expect(outstandingEntries(invoices, 'receivable').length).toBeGreaterThan(3);
    expect(outstandingEntries(invoices, 'payable').length).toBeGreaterThan(0);

    // Numbers are unique and follow PREFIX/FY/NNN.
    const numbers = invoices.map((i) => i.invoice_number).filter((n): n is string => n !== null);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.every((n) => /^(SE|JW|PB)\/\d{2}-\d{2}\/\d{3}$/.test(n))).toBe(true);

    const orders = await data(api.orders.listSummaries());
    expect(new Set(orders.map((o) => o.status))).toEqual(
      new Set(['DRAFT', 'CONFIRMED', 'COMPLETED', 'CANCELLED']),
    );
    expect(new Set(orders.map((o) => o.order_type)).size).toBe(3);
    const challans = await data(api.challans.listSummaries());
    expect(challans.length).toBe(6);
    expect(new Set(challans.map((c) => c.direction)).size).toBe(2);
    const receipts = await data(api.payments.listPage({ direction: 'RECEIPT' }));
    const payments = await data(api.payments.listPage({ direction: 'PAYMENT' }));
    expect(receipts.total).toBeGreaterThan(3);
    expect(payments.total).toBeGreaterThan(1);
  });

  it('is identical for two stores seeded the same way', () => {
    const a = testDemo().store;
    const b = testDemo().store;
    const snapshot = (s: typeof a) =>
      JSON.stringify([
        [...s.invoices],
        [...s.orders],
        [...s.challans],
        [...s.payments],
        [...s.sequences],
      ]);
    expect(snapshot(a)).toBe(snapshot(b));
    expect(a.invoices.size).toBeGreaterThan(25);
  });

  it('pages and searches the history lists', async () => {
    const { api } = testDemo();
    const page = await data(api.invoices.listPage({ limit: 5 }));
    expect(page.rows).toHaveLength(5);
    expect(page.total).toBeGreaterThan(5);
    const dates = page.rows.map((r) => r.invoice_date);
    expect([...dates].sort().reverse()).toEqual(dates);

    const drafts = await data(api.invoices.listPage({ status: 'DRAFT' }));
    expect(drafts.rows.every((r) => r.status === 'DRAFT')).toBe(true);
    const search = await data(api.invoices.listPage({ search: 'kaveri' }));
    expect(search.total).toBeGreaterThan(0);
    expect(search.rows.every((r) => r.party_name?.toLowerCase().includes('kaveri'))).toBe(true);
    const so = await data(api.orders.listPage({ orderType: 'PURCHASE_ORDER' }));
    expect(so.rows.every((o) => o.order_type === 'PURCHASE_ORDER')).toBe(true);
  });
});

describe('preview and export', () => {
  it('escapes markup and shows the number, party and grand total of a finalized invoice', async () => {
    expect(esc(`<b>"A" & 'B'</b>`)).toBe('&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;');

    const demo = testDemo();
    const invoice = await finalized(demo, 'Gujarat Polymers & Moulds', '2026-06-10');
    const html = invoicePreviewHtml(demo.store, invoice.id);
    expect(html).toContain(invoice.invoice_number ?? 'missing');
    expect(html).toContain('Gujarat Polymers &amp; Moulds');
    expect(html).toContain('Shree Precision Moulds &amp; Tools');
    expect(html).not.toContain('Moulds & Tools');
    expect(html).toContain(`\u20B9 ${formatMoney(invoice.totals?.grand_total ?? '0')}`);
    expect(html).toContain('Original for Recipient');
    expect(html).not.toContain('DRAFT');

    // A finalized document previews from its frozen fields, not from the live master.
    demo.store.company = { ...demo.store.company, name: 'Renamed Company' };
    const frozen = invoicePreviewHtml(demo.store, invoice.id, 'DUPLICATE');
    expect(frozen).toContain('Shree Precision Moulds &amp; Tools');
    expect(frozen).not.toContain('Renamed Company');
    expect(frozen).toContain('Duplicate for Supplier/Transporter');

    const draft = await newDraft(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    const draftHtml = invoicePreviewHtml(demo.store, draft.id);
    expect(draftHtml).toContain('Renamed Company');
    expect(draftHtml).toContain('DRAFT');
  });

  it('renders the challan, order and voucher documents', () => {
    const { store } = testDemo();
    const challan = [...store.challans.values()].find((c) => c.challan_number);
    const order = [...store.orders.values()].find((o) => o.order_number);
    const voucher = [...store.payments.values()].find((p) => p.payment_number);
    if (!challan || !order || !voucher) throw new Error('seed is missing documents');

    const challanHtml = challanPreviewHtml(store, challan.id);
    expect(challanHtml).toContain('DELIVERY CHALLAN');
    expect(challanHtml).toContain(challan.challan_number ?? 'missing');
    expect(challanHtml).toContain(esc(challan.party.name));

    const orderHtml = orderPreviewHtml(store, order.id);
    expect(orderHtml).toContain(order.order_number ?? 'missing');
    expect(orderHtml).toContain(`\u20B9 ${formatMoney(order.totals?.grand_total ?? '0')}`);

    const voucherHtml = voucherPreviewHtml(store, voucher.id);
    expect(voucherHtml).toContain(voucher.payment_number ?? 'missing');
    expect(voucherHtml).toContain(`\u20B9 ${formatMoney(voucher.amount)}`);
    expect(voucherHtml).toMatch(/RECEIPT VOUCHER|PAYMENT VOUCHER/);
  });

  it('resolves previews and returns friendly export strings without writing a file', async () => {
    const demo = testDemo();
    const invoice = await finalized(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect(await data(demo.api.pdf.preview(invoice.id))).toBe('demo://preview');
    expect(await data(demo.api.pdf.preview({ id: invoice.id, copyType: 'TRIPLICATE' }))).toBe(
      'demo://preview',
    );
    const exported = await data(demo.api.pdf.export({ id: invoice.id }));
    expect(exported).toBe(
      `Demo - not saved (${(invoice.invoice_number ?? '').replace(/\//g, '-')}.pdf)`,
    );

    const draft = await newDraft(demo, 'Bharat Auto Components Pvt Ltd', '2026-06-10');
    expect((await failure(demo.api.pdf.export({ id: draft.id }))).code).toBe('NOT_FINALIZED');
    expect((await failure(demo.api.pdf.preview('missing'))).code).toBe('NOT_FOUND');
    expect(await data(demo.api.pdf.preview(draft.id))).toBe('demo://preview');
  });
});

describe('handlers always resolve', () => {
  it('turns unknown ids and bad input into failed results, never a rejection', async () => {
    const { api } = testDemo();
    expect(await data(api.invoices.get('nope'))).toBeNull();
    expect(
      (await failure(api.invoices.finalize({ id: 'nope', invoiceDate: '2026-06-10' }))).code,
    ).toBe('NOT_FOUND');
    expect((await failure(api.orders.complete('nope'))).code).toBe('NOT_FOUND');
    expect((await failure(api.challans.duplicate('nope'))).code).toBe('NOT_FOUND');
    expect((await failure(api.payments.allocatableInvoices('nope'))).code).toBe('NOT_FOUND');
    expect(
      (await failure(api.invoices.finalize({ id: 'nope', invoiceDate: 'not-a-date' }))).code,
    ).toBeDefined();
    expect((await failure(api.payments.createDraft('SIDEWAYS' as 'RECEIPT'))).code).toBe(
      'VALIDATION',
    );
  });
});
