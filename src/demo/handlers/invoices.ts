import { InvoiceKind, InvoiceStatus, PaymentStatus, TaxTreatment } from '@shared/domain/enums';
import { Money } from '@shared/domain/money';
import { emptyReferences, type Invoice } from '@shared/domain/models';
import {
  blockingIssues,
  isOk,
  validateDraft,
  validateForFinalization,
  warningIssues,
} from '@shared/domain/validation';
import type { CustomerDto, InvoiceDto } from '@shared/dto';
import type { RendererApi } from '../../preload';
import { outstandingFor } from '../allocations';
import {
  checkLineNumbers,
  clearedAmounts,
  clone,
  computeFor,
  dateFromIso,
  decimalText,
  isIsoDate,
  issueNumber,
  newestFirst,
  pageOf,
  requiredReason,
  toIssues,
  withComputedAmounts,
  withoutDerived,
} from '../documents';
import { customerFromParty } from '../partyModel';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';

/** Document-number prefix per invoice kind (the real service's shared sequence table). */
const INVOICE_KIND_PREFIX: Record<InvoiceKind, string> = {
  SALES: 'SE',
  CUSTOM: 'SE',
  JOB_WORK: 'JW',
  PURCHASE: 'PB',
};

const KINDS = Object.values(InvoiceKind);
const PAYMENT_STATUSES = Object.values(PaymentStatus);
const TEMPLATE_VERSION = 1;

const BLANK_ADDRESS = { line: '', state_name: '', state_code: '', godown: '' };

/** A new, empty draft (kind SALES, today, place of supply = the company state). */
export function blankInvoice(store: DemoStore, id: string): InvoiceDto {
  const company = store.company;
  return {
    id,
    kind: InvoiceKind.SALES,
    invoice_number: null,
    status: InvoiceStatus.DRAFT,
    payment_status: PaymentStatus.UNPAID,
    invoice_date: store.today(),
    company_id: null,
    customer_id: null,
    party_id: null,
    place_of_supply: {
      state_name: company.address.state_name,
      state_code: company.address.state_code,
    },
    references: emptyReferences(),
    lines: [],
    totals: null,
    payment_terms: '',
    payment_mode: '',
    payment_type: '',
    due_date: '',
    notes: '',
    terms: '',
    declaration: '',
    source_document_type: '',
    source_document_number: '',
    source_document_id: null,
    supplier_bill_number: '',
    supplier_bill_date: '',
    cost_centre_id: null,
    template_version: null,
    cancelled_at: '',
    cancel_reason: '',
    replacement_invoice_id: null,
  };
}

/** Stores a fresh empty draft. */
export function createInvoiceDraft(store: DemoStore): InvoiceDto {
  const draft = blankInvoice(store, store.newId());
  store.invoices.set(draft.id, draft);
  return clone(draft);
}

/** The billed party in the invoice-facing customer shape (customer, or vendor for a purchase). */
export function resolveInvoiceParty(store: DemoStore, invoice: InvoiceDto): CustomerDto {
  const id = invoice.kind === InvoiceKind.PURCHASE ? invoice.party_id : invoice.customer_id;
  const party = id ? store.parties.get(id) : undefined;
  if (party) return customerFromParty(party);
  return {
    id: '',
    name: '',
    gstin: '',
    phone: '',
    email: '',
    bill_to: { ...BLANK_ADDRESS },
    ship_to: { ...BLANK_ADDRESS },
    is_active: true,
  };
}

/** The domain invoice the shared validation rules read (amounts and snapshot are not trusted). */
function toDomainInvoice(dto: InvoiceDto): Invoice {
  return {
    ...dto,
    lines: dto.lines.map((line) => ({
      ...line,
      quantity: new Money(decimalText(line.quantity, 'Quantity')),
      rate: new Money(decimalText(line.rate, 'Rate')),
      discount_percent: new Money(decimalText(line.discount_percent, 'Discount')),
      tax_rate: new Money(decimalText(line.tax_rate, 'Tax rate')),
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
    })),
    totals: null,
    snapshot: null,
    supplier_bill_number:
      dto.kind === InvoiceKind.PURCHASE ? (dto.supplier_bill_number ?? '').trim() : '',
    supplier_bill_date:
      dto.kind === InvoiceKind.PURCHASE ? (dto.supplier_bill_date ?? '').trim() : '',
  };
}

/** Today as a local-calendar date for the "invoice date is in the future" warning. */
function todayDate(store: DemoStore): Date {
  return dateFromIso(store.today(), 'Today');
}

function optionalDate(value: string | null | undefined, label: string): Date | null {
  const text = (value ?? '').trim();
  return text === '' ? null : dateFromIso(text, label);
}

/** Validates the shape of a draft payload from the renderer. */
function checkDraftPayload(dto: InvoiceDto): void {
  if (typeof dto.id !== 'string' || dto.id.trim() === '') {
    throw new DemoError('VALIDATION', 'Invoice id is required.');
  }
  if (!KINDS.includes(dto.kind)) throw new DemoError('VALIDATION', 'Invoice kind is invalid.');
  if (!Array.isArray(dto.lines)) throw new DemoError('VALIDATION', 'Invoice lines are invalid.');
  checkLineNumbers(dto.lines);
}

/** Saves (inserts or updates) a draft and returns the stored draft with permissive warnings. */
export function saveInvoiceDraft(store: DemoStore, payload: InvoiceDto) {
  checkDraftPayload(payload);
  const existing = store.invoices.get(payload.id);
  if (existing && existing.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('INVOICE_NOT_DRAFT', 'Only a draft invoice can be saved.');
  }
  const stored: InvoiceDto = {
    ...withoutDerived(payload),
    status: InvoiceStatus.DRAFT,
    invoice_number: null,
    payment_status: PaymentStatus.UNPAID,
    totals: null,
    template_version: null,
    cancelled_at: '',
    cancel_reason: '',
    replacement_invoice_id: null,
    cost_centre_id: payload.cost_centre_id || null,
    supplier_bill_number:
      payload.kind === InvoiceKind.PURCHASE ? (payload.supplier_bill_number ?? '').trim() : '',
    supplier_bill_date:
      payload.kind === InvoiceKind.PURCHASE ? (payload.supplier_bill_date ?? '').trim() : '',
    lines: payload.lines.map((line, i) => ({ ...line, sequence: i })),
  };
  const dateText = stored.invoice_date.trim();
  const result = validateDraft(toDomainInvoice(stored), {
    invoiceDate: isIsoDate(dateText) ? dateFromIso(dateText, 'Invoice date') : null,
    dueDate: isIsoDate(stored.due_date) ? dateFromIso(stored.due_date, 'Due date') : null,
    today: todayDate(store),
  });
  // Like the real service, a draft always saves; only the warnings are reported.
  store.invoices.set(stored.id, stored);
  return { invoice: clone(stored), warnings: toIssues(warningIssues(result)) };
}

export interface FinalizeInvoiceArgs {
  id: string;
  invoiceDate: string;
  dueDate?: string | null;
}

/** Strict finalization: validate, resolve tax, calculate, number, freeze the snapshot fields. */
export function finalizeInvoice(store: DemoStore, args: FinalizeInvoiceArgs): InvoiceDto {
  const draft = store.invoices.get(args.id);
  if (!draft) throw new DemoError('NOT_FOUND', 'Invoice not found.');
  if (draft.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('FINALIZATION_FAILED', 'Only a DRAFT invoice can be finalized.');
  }
  const invoiceDate = dateFromIso(args.invoiceDate, 'Invoice date');
  const dueDate = optionalDate(args.dueDate, 'Due date');
  const company = store.company;
  const customer = resolveInvoiceParty(store, draft);

  const validation = validateForFinalization(toDomainInvoice(draft), {
    company,
    customer,
    invoiceDate,
    dueDate,
    today: todayDate(store),
  });
  if (!isOk(validation)) {
    throw new DemoError(
      'FINALIZATION_BLOCKED',
      'invoice failed finalization validation',
      toIssues(blockingIssues(validation)),
    );
  }

  const calc = computeFor(store, draft.lines, draft.place_of_supply.state_code);
  const lines = withComputedAmounts(store, draft.lines, calc).map((line) => ({
    ...line,
    tax_treatment: TaxTreatment.TAXABLE,
  }));
  const invoiceNumber = issueNumber(store, INVOICE_KIND_PREFIX[draft.kind], args.invoiceDate);

  const finalized: InvoiceDto = {
    ...draft,
    status: InvoiceStatus.FINALIZED,
    invoice_number: invoiceNumber,
    invoice_date: args.invoiceDate,
    company_id: company.id,
    lines,
    totals: calc.totals,
    template_version: TEMPLATE_VERSION,
    grand_total_words: calc.grand_total_words,
    tax_summary: calc.tax_summary,
    party_name: customer.name,
    party_gstin: customer.gstin,
    seller: {
      name: company.name,
      address: company.address.line,
      gstin: company.gstin,
      phone: company.phone,
    },
    snapshot_lines: clone(lines),
  };
  store.invoices.set(finalized.id, finalized);
  store.frozen.set(finalized.id, {
    company: clone(company),
    bill_to: customer.bill_to,
    ship_to: customer.ship_to,
    party_phone: customer.phone,
    tax_amount_words: calc.tax_amount_words,
  });
  return clone(finalized);
}

/** Cancels a finalized invoice. The record and its number stay; the number is never reissued. */
export function cancelInvoice(
  store: DemoStore,
  id: string,
  reason: unknown,
  replacementInvoiceId?: string | null,
): InvoiceDto {
  const invoice = store.invoices.get(id);
  if (!invoice) throw new DemoError('NOT_FOUND', 'Invoice not found.');
  const text = requiredReason(reason);
  if (invoice.status !== InvoiceStatus.FINALIZED) {
    throw new DemoError('INVOICE_NOT_FINALIZED', 'Only a FINALIZED invoice can be cancelled.');
  }
  const cancelled: InvoiceDto = {
    ...invoice,
    status: InvoiceStatus.CANCELLED,
    cancelled_at: store.today(),
    cancel_reason: text,
    replacement_invoice_id: replacementInvoiceId ?? null,
  };
  delete cancelled.outstanding;
  store.invoices.set(id, cancelled);
  return clone(cancelled);
}

/** Copies the editable content into a NEW draft: no id, number, snapshot or payment status. */
export function duplicateInvoice(store: DemoStore, id: string): InvoiceDto {
  const source = store.invoices.get(id);
  if (!source) throw new DemoError('NOT_FOUND', 'Invoice not found.');
  const copy: InvoiceDto = {
    ...blankInvoice(store, store.newId()),
    kind: source.kind,
    customer_id: source.customer_id,
    party_id: source.party_id,
    place_of_supply: { ...source.place_of_supply },
    references: { ...source.references },
    lines: source.lines.map((line) => ({ ...clearedAmounts(line), id: store.newId() })),
    payment_terms: source.payment_terms,
    payment_mode: source.payment_mode,
    payment_type: source.payment_type,
    due_date: source.due_date,
    notes: source.notes,
    terms: source.terms,
    declaration: source.declaration,
    cost_centre_id: source.cost_centre_id,
    invoice_date: '',
  };
  store.invoices.set(copy.id, copy);
  return clone(copy);
}

/** The invoice as the lists show it: the party name resolved for drafts, outstanding for finalized. */
export function invoiceView(store: DemoStore, invoice: InvoiceDto): InvoiceDto {
  const view = clone(invoice);
  if (!view.party_name) {
    const partyId = view.customer_id ?? view.party_id;
    const name = partyId ? store.parties.get(partyId)?.company_name : undefined;
    if (name) view.party_name = name;
  }
  const outstanding = outstandingFor(store, invoice.id);
  if (outstanding) view.outstanding = outstanding.toFixed(2);
  return view;
}

function requireInvoice(store: DemoStore, id: string): InvoiceDto {
  const invoice = store.invoices.get(id);
  if (!invoice) throw new DemoError('NOT_FOUND', 'Invoice not found.');
  return invoice;
}

export function invoicesApi(store: DemoStore): RendererApi['invoices'] {
  const sorted = () => newestFirst([...store.invoices.values()], (i) => i.invoice_date);
  return {
    createDraft: () => wrap(() => createInvoiceDraft(store)),
    saveDraft: (invoice) => wrap(() => saveInvoiceDraft(store, invoice)),
    get: (id) =>
      wrap(() => {
        const invoice = store.invoices.get(id);
        return invoice ? clone(invoice) : null;
      }),
    listSummaries: () => wrap(() => sorted().map((invoice) => invoiceView(store, invoice))),
    listPage: (request) =>
      wrap(() =>
        pageOf(
          sorted().map((i) => invoiceView(store, i)),
          request,
          (i) => [i.invoice_number ?? '', i.party_name ?? ''],
        ),
      ),
    checkReadiness: (request) =>
      wrap(() => {
        const invoice = request.invoice;
        const result = validateForFinalization(toDomainInvoice(invoice), {
          company: store.company,
          customer: resolveInvoiceParty(store, invoice),
          invoiceDate: dateFromIso(request.invoiceDate, 'Invoice date'),
          dueDate: optionalDate(request.dueDate, 'Due date'),
          today: todayDate(store),
        });
        return {
          blocking: toIssues(blockingIssues(result)),
          warnings: toIssues(warningIssues(result)),
        };
      }),
    finalize: (request) => wrap(() => finalizeInvoice(store, request)),
    cancel: (request) =>
      wrap(() => cancelInvoice(store, request.id, request.reason, request.replacementInvoiceId)),
    duplicate: (id) => wrap(() => duplicateInvoice(store, id)),
    setPaymentStatus: (request) =>
      wrap(() => {
        const invoice = requireInvoice(store, request.id);
        if (!PAYMENT_STATUSES.includes(request.status)) {
          throw new DemoError('VALIDATION', 'Payment status is invalid.');
        }
        const updated = { ...invoice, payment_status: request.status };
        store.invoices.set(updated.id, updated);
        return invoiceView(store, updated);
      }),
    setCostCentre: (id, costCentreId) =>
      wrap(() => {
        const invoice = requireInvoice(store, id);
        if (invoice.status === InvoiceStatus.CANCELLED) {
          throw new DemoError('VALIDATION', 'a cancelled invoice cannot be retagged');
        }
        if (costCentreId !== null) {
          const centre = store.costCentres.get(costCentreId);
          if (!centre) throw new DemoError('VALIDATION', 'cost centre not found');
          if (centre.is_archived && invoice.cost_centre_id !== centre.id) {
            throw new DemoError('VALIDATION', 'an archived cost centre cannot be assigned');
          }
        }
        const updated = { ...invoice, cost_centre_id: costCentreId };
        store.invoices.set(updated.id, updated);
        return invoiceView(store, updated);
      }),
    deleteDraft: (id) =>
      wrap(() => {
        const invoice = store.invoices.get(id);
        if (!invoice) return true;
        if (invoice.status !== InvoiceStatus.DRAFT) {
          throw new DemoError('INVOICE_NOT_DRAFT', 'Only a draft invoice can be deleted.');
        }
        // An order converted into this draft becomes convertible again.
        for (const order of store.orders.values()) {
          if (order.converted_invoice_id === id) {
            store.orders.set(order.id, { ...order, converted_invoice_id: null });
          }
        }
        store.invoices.delete(id);
        return true;
      }),
  };
}
