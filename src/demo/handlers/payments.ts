import { amountInWords } from '@shared/domain/amountWords';
import { InvoiceKind, InvoiceStatus } from '@shared/domain/enums';
import { Money, quantizeMoney, type MoneyValue } from '@shared/domain/money';
import {
  AllocationStatus,
  PaymentMode,
  VoucherDirection,
  allocatedTotal,
  type PaymentAllocation,
} from '@shared/domain/payment';
import { isCustomerType, isVendorType } from '@shared/domain/party';
import type {
  AllocatableInvoiceDto,
  AllocationInputDto,
  PaymentAllocationDto,
  PaymentDraftInputDto,
  PaymentDto,
  VoucherPartyDto,
} from '@shared/paymentDto';
import type { PartyDto } from '@shared/partyDto';
import type { RendererApi } from '../../preload';
import { confirmedPaid, rederiveInvoices } from '../allocations';
import {
  clone,
  dateFromIso,
  decimalText,
  issueNumber,
  newestFirst,
  pageOf,
  requiredReason,
} from '../documents';
import { customerFromParty } from '../partyModel';
import { buildVoucherHtml } from '../preview/documents';
import { showPreviewOverlay } from '../preview/overlay';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';

const VOUCHER_PREFIX: Record<VoucherDirection, string> = { RECEIPT: 'RCPT', PAYMENT: 'PAY' };
const RECEIPT_INVOICE_KINDS: InvoiceKind[] = [
  InvoiceKind.SALES,
  InvoiceKind.JOB_WORK,
  InvoiceKind.CUSTOM,
];
const PAYMENT_INVOICE_KINDS: InvoiceKind[] = [InvoiceKind.PURCHASE];
const DIRECTIONS = Object.values(VoucherDirection);
const MODES = Object.values(PaymentMode);
const PREVIEW_HANDLE = 'demo://preview';

function voucherParty(party: PartyDto): VoucherPartyDto {
  return {
    party_id: party.id,
    name: party.company_name,
    gstin: party.gstin,
    pan: party.pan,
    phone: party.contact_no,
    address: customerFromParty(party).bill_to,
  };
}

function kindsFor(direction: VoucherDirection): InvoiceKind[] {
  return direction === VoucherDirection.RECEIPT ? RECEIPT_INVOICE_KINDS : PAYMENT_INVOICE_KINDS;
}

/** A new, empty voucher draft dated today (cash, amount 0). */
export function blankPayment(
  store: DemoStore,
  id: string,
  direction: VoucherDirection,
): PaymentDto {
  return {
    id,
    payment_number: null,
    status: InvoiceStatus.DRAFT,
    direction,
    company_id: null,
    party_id: null,
    party: {
      party_id: null,
      name: '',
      gstin: '',
      pan: '',
      phone: '',
      address: { line: '', state_name: '', state_code: '', godown: '' },
    },
    payment_date: store.today(),
    amount: '0.00',
    mode: PaymentMode.CASH,
    reference_no: '',
    remarks: '',
    allocations: [],
    cancelled_at: '',
    cancel_reason: '',
  };
}

function requireDirection(value: unknown): VoucherDirection {
  const direction = DIRECTIONS.find((d) => d === value);
  if (!direction) throw new DemoError('VALIDATION', 'Voucher type is invalid.');
  return direction;
}

function requirePayment(store: DemoStore, id: string): PaymentDto {
  const payment = store.payments.get(id);
  if (!payment) throw new DemoError('NOT_FOUND', 'voucher not found');
  return payment;
}

export function createPaymentDraft(store: DemoStore, direction: unknown): PaymentDto {
  const draft = blankPayment(store, store.newId(), requireDirection(direction));
  store.payments.set(draft.id, draft);
  return clone(draft);
}

/** Saves the editable fields onto an existing DRAFT voucher. */
export function savePaymentDraft(
  store: DemoStore,
  id: string,
  input: PaymentDraftInputDto,
): PaymentDto {
  const draft = requirePayment(store, id);
  if (draft.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('PAYMENT_NOT_DRAFT', 'only a DRAFT voucher can be edited');
  }
  const direction = requireDirection(input.direction);
  const mode = MODES.find((m) => m === input.mode);
  if (!mode) throw new DemoError('VALIDATION', 'Payment mode is invalid.');
  if (input.payment_date) dateFromIso(input.payment_date, 'Payment date');
  const party = input.party_id ? store.parties.get(input.party_id) : undefined;
  const updated: PaymentDto = {
    ...draft,
    direction,
    party_id: input.party_id,
    party: party ? voucherParty(party) : draft.party,
    payment_date: input.payment_date,
    amount: quantizeMoney(new Money(decimalText(input.amount, 'Amount'))).toFixed(2),
    mode,
    reference_no: input.reference_no.trim(),
    remarks: input.remarks.trim(),
  };
  store.payments.set(id, updated);
  return clone(updated);
}

/** DRAFT -> FINALIZED: validates, numbers (RCPT/PAY), freezes the company, applies pre-confirmed allocations. */
export function finalizePayment(
  store: DemoStore,
  args: { id: string; paymentDate: string },
): PaymentDto {
  const draft = requirePayment(store, args.id);
  if (draft.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('PAYMENT_NOT_DRAFT', `cannot finalize a voucher in status ${draft.status}`);
  }
  dateFromIso(args.paymentDate, 'Payment date');

  const issues: string[] = [];
  const party = draft.party_id ? store.parties.get(draft.party_id) : undefined;
  if (!draft.party_id || !draft.party.name.trim()) {
    issues.push('A party (Company Name) is required.');
  } else if (!party) {
    issues.push('The selected party no longer exists.');
  } else if (draft.direction === VoucherDirection.RECEIPT && !isCustomerType(party.company_type)) {
    issues.push('A receipt requires a customer party.');
  } else if (draft.direction === VoucherDirection.PAYMENT && !isVendorType(party.company_type)) {
    issues.push('A payment requires a vendor party.');
  }
  const amount = new Money(draft.amount);
  if (amount.lessThanOrEqualTo(0)) issues.push('Amount must be greater than zero.');
  if (confirmedTotal(draft).greaterThan(amount)) {
    issues.push('Confirmed allocations exceed the voucher amount.');
  }
  if (issues.length > 0) {
    throw new DemoError(
      'PAYMENT_FINALIZE_FAILED',
      `voucher failed finalization validation: ${issues.join('; ')}`,
    );
  }

  const number = issueNumber(store, VOUCHER_PREFIX[draft.direction], args.paymentDate);
  const finalized: PaymentDto = {
    ...draft,
    status: InvoiceStatus.FINALIZED,
    payment_number: number,
    payment_date: args.paymentDate,
    company_id: store.company.id,
  };
  store.payments.set(finalized.id, finalized);
  store.frozen.set(finalized.id, {
    company: clone(store.company),
    bill_to: finalized.party.address,
    ship_to: finalized.party.address,
    party_phone: finalized.party.phone,
    tax_amount_words: '',
  });
  rederiveInvoices(
    store,
    finalized.allocations.map((a) => a.invoice_id),
  );
  return clone(finalized);
}

function confirmedTotal(payment: PaymentDto): MoneyValue {
  const domain: PaymentAllocation[] = payment.allocations.map((a) => ({
    ...a,
    amount: new Money(a.amount),
  }));
  return allocatedTotal(domain, AllocationStatus.CONFIRMED);
}

/** Cancels a voucher. The record and number stay; its allocations stop counting. */
export function cancelPayment(store: DemoStore, id: string, reason: unknown): PaymentDto {
  const voucher = requirePayment(store, id);
  const text = requiredReason(reason);
  if (voucher.status === InvoiceStatus.CANCELLED) {
    throw new DemoError('PAYMENT_ALREADY_CANCELLED', 'voucher is already cancelled');
  }
  const affected = voucher.allocations.map((a) => a.invoice_id);
  const cancelled: PaymentDto = {
    ...voucher,
    status: InvoiceStatus.CANCELLED,
    allocations: voucher.allocations.map((a) => ({ ...a, status: AllocationStatus.DRAFT })),
    cancelled_at: store.today(),
    cancel_reason: text,
  };
  store.payments.set(id, cancelled);
  rederiveInvoices(store, affected);
  return clone(cancelled);
}

export function deletePaymentDraft(store: DemoStore, id: string): boolean {
  const voucher = store.payments.get(id);
  if (!voucher) return true;
  if (voucher.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('PAYMENT_NOT_DRAFT', 'Only a draft voucher can be deleted.');
  }
  store.payments.delete(id);
  // Allocations confirmed on the draft stop counting with it.
  rederiveInvoices(
    store,
    voucher.allocations.map((a) => a.invoice_id),
  );
  return true;
}

/** A NEW draft with the editable content only: never the number, state, or allocations. */
export function duplicatePayment(store: DemoStore, id: string): PaymentDto {
  const source = requirePayment(store, id);
  const copy: PaymentDto = {
    ...blankPayment(store, store.newId(), source.direction),
    party_id: source.party_id,
    party: clone(source.party),
    amount: source.amount,
    mode: source.mode,
    reference_no: source.reference_no,
    remarks: source.remarks,
  };
  store.payments.set(copy.id, copy);
  return clone(copy);
}

function invoiceMatchesParty(
  invoice: { party_id: string | null; customer_id: string | null },
  partyId: string,
): boolean {
  return invoice.party_id === partyId || invoice.customer_id === partyId;
}

/** Finalized invoices of the right kinds (and party, when set) with a balance left. */
export function allocatableInvoices(store: DemoStore, voucherId: string): AllocatableInvoiceDto[] {
  const voucher = requirePayment(store, voucherId);
  const kinds = kindsFor(voucher.direction);
  const rows: AllocatableInvoiceDto[] = [];
  const candidates = [...store.invoices.values()]
    .filter((i) => i.status === InvoiceStatus.FINALIZED && i.totals !== null)
    .sort((a, b) => a.invoice_date.localeCompare(b.invoice_date));
  for (const invoice of candidates) {
    if (!invoice.totals || !kinds.includes(invoice.kind)) continue;
    if (voucher.party_id && !invoiceMatchesParty(invoice, voucher.party_id)) continue;
    const grand = new Money(invoice.totals.grand_total);
    const outstanding = grand.minus(confirmedPaid(store, invoice.id));
    if (outstanding.lessThanOrEqualTo(0)) continue;
    rows.push({
      invoice_id: invoice.id,
      invoice_number: invoice.invoice_number ?? '',
      invoice_date: invoice.invoice_date,
      grand_total: grand.toFixed(2),
      outstanding: outstanding.toFixed(2),
      payment_status: invoice.payment_status,
    });
  }
  return rows;
}

function buildAllocations(
  store: DemoStore,
  voucher: PaymentDto,
  inputs: readonly AllocationInputDto[],
  status: AllocationStatus,
): PaymentAllocationDto[] {
  const kinds = kindsFor(voucher.direction);
  let total = new Money(0);
  const allocations: PaymentAllocationDto[] = [];
  for (const input of inputs) {
    const amount = new Money(decimalText(input.amount, 'Allocation amount'));
    if (amount.lessThanOrEqualTo(0)) {
      throw new DemoError('ALLOCATION_INVALID', 'allocation amount must be positive');
    }
    const invoice = store.invoices.get(input.invoice_id);
    if (!invoice || invoice.status !== InvoiceStatus.FINALIZED || !invoice.totals) {
      throw new DemoError('ALLOCATION_INVALID', 'allocation target must be a finalized invoice');
    }
    if (!kinds.includes(invoice.kind)) {
      throw new DemoError(
        'ALLOCATION_INVALID',
        `a ${voucher.direction.toLowerCase()} cannot be allocated to a ${invoice.kind} invoice`,
      );
    }
    const outstanding = new Money(invoice.totals.grand_total).minus(
      confirmedPaid(store, invoice.id, voucher.id),
    );
    if (amount.greaterThan(outstanding)) {
      throw new DemoError(
        'ALLOCATION_INVALID',
        `allocation ${amount.toFixed(2)} exceeds outstanding ${outstanding.toFixed(2)} on invoice ${invoice.invoice_number ?? ''}`,
      );
    }
    total = total.plus(amount);
    allocations.push({
      id: store.newId(),
      payment_id: voucher.id,
      invoice_id: invoice.id,
      invoice_number: invoice.invoice_number ?? '',
      amount: amount.toFixed(2),
      status,
    });
  }
  if (total.greaterThan(new Money(voucher.amount))) {
    throw new DemoError(
      'ALLOCATION_INVALID',
      `total allocation ${total.toFixed(2)} exceeds voucher amount ${new Money(voucher.amount).toFixed(2)}`,
    );
  }
  return allocations;
}

/** Replaces the allocations with DRAFT ones (no effect on any invoice until confirmed). */
export function setDraftAllocations(
  store: DemoStore,
  id: string,
  inputs: readonly AllocationInputDto[],
): PaymentDto {
  const voucher = requirePayment(store, id);
  if (voucher.status === InvoiceStatus.CANCELLED) {
    throw new DemoError('ALLOCATION_INVALID', 'cannot allocate a cancelled voucher');
  }
  const previous = voucher.allocations.map((a) => a.invoice_id);
  const updated: PaymentDto = {
    ...voucher,
    allocations: buildAllocations(store, voucher, inputs, AllocationStatus.DRAFT),
  };
  store.payments.set(id, updated);
  // Replacing confirmed allocations with drafts removes their effect.
  rederiveInvoices(store, previous);
  return clone(updated);
}

/** The explicit user action that lets a voucher change invoice outstanding and payment status. */
export function confirmAllocations(
  store: DemoStore,
  id: string,
  inputs: readonly AllocationInputDto[],
): PaymentDto {
  const voucher = requirePayment(store, id);
  if (voucher.status === InvoiceStatus.CANCELLED) {
    throw new DemoError('ALLOCATION_INVALID', 'cannot allocate a cancelled voucher');
  }
  const previous = voucher.allocations.map((a) => a.invoice_id);
  const allocations = buildAllocations(store, voucher, inputs, AllocationStatus.CONFIRMED);
  store.payments.set(id, { ...voucher, allocations });
  rederiveInvoices(store, [...previous, ...allocations.map((a) => a.invoice_id)]);
  return clone(requirePayment(store, id));
}

/** The voucher document as HTML. */
export function voucherPreviewHtml(store: DemoStore, id: string): string {
  const payment = requirePayment(store, id);
  const frozen = store.frozen.get(id);
  return buildVoucherHtml({
    payment,
    seller: frozen ? frozen.company : store.company,
    amountWords: amountInWords(new Money(payment.amount)),
    isDraft: payment.status === InvoiceStatus.DRAFT,
  });
}

export function paymentsApi(store: DemoStore): RendererApi['payments'] {
  const sorted = () => newestFirst([...store.payments.values()], (p) => p.payment_date);
  return {
    createDraft: (direction) => wrap(() => createPaymentDraft(store, direction)),
    saveDraft: (request) => wrap(() => savePaymentDraft(store, request.id, request.input)),
    get: (id) =>
      wrap(() => {
        const payment = store.payments.get(id);
        return payment ? clone(payment) : null;
      }),
    listSummaries: () => wrap(() => sorted().map((p) => clone(p))),
    listPage: (request) =>
      wrap(() => {
        const direction = requireDirection(request.direction);
        const rows = sorted()
          .filter((p) => p.direction === direction)
          .map((p) => clone(p));
        return pageOf(rows, request, (p) => [p.payment_number ?? '', p.party.name]);
      }),
    finalize: (request) => wrap(() => finalizePayment(store, request)),
    cancel: (request) => wrap(() => cancelPayment(store, request.id, request.reason)),
    deleteDraft: (id) => wrap(() => deletePaymentDraft(store, id)),
    duplicate: (id) => wrap(() => duplicatePayment(store, id)),
    allocatableInvoices: (id) => wrap(() => allocatableInvoices(store, id)),
    setDraftAllocations: (request) =>
      wrap(() => setDraftAllocations(store, request.id, request.allocations)),
    confirmAllocations: (request) =>
      wrap(() => confirmAllocations(store, request.id, request.allocations)),
    pdfPreview: (id) =>
      wrap(() => {
        showPreviewOverlay(voucherPreviewHtml(store, id), 'Voucher preview');
        return PREVIEW_HANDLE;
      }),
    pdfExport: (request) =>
      wrap(() => {
        const payment = requirePayment(store, request.id);
        if (!payment.payment_number) {
          throw new DemoError('NOT_FINALIZED', 'only finalized vouchers can be exported');
        }
        return `Demo - not saved (${payment.payment_number.replace(/\//g, '-')}.pdf)`;
      }),
  };
}
