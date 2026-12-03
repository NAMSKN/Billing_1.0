import type { InvoiceDto, InvoiceLineDto } from '@shared/dto';
import type { PartyDto } from '@shared/partyDto';
import type { ParsedBill } from '@shared/domain/purchaseOcr';
import {
  InvoiceKind,
  InvoiceStatus,
  LineItemType,
  PaymentStatus,
  TaxTreatment,
} from '@shared/domain/enums';
import { DEFAULT_UNIT } from '@shared/domain/units';
import { todayIso } from './format';

/**
 * Builders for new invoice drafts, shared by the invoice editor and the
 * purchase-bill OCR flow so both create drafts the same way. Drafts are built
 * locally with a fresh UUID and persisted with invoices.saveDraft.
 */

type IdGen = () => string;
const randomId: IdGen = () => crypto.randomUUID();

export function newLine(makeId: IdGen = randomId): InvoiceLineDto {
  return {
    id: makeId(),
    sequence: 0,
    item_type: LineItemType.PRODUCT,
    product_id: null,
    job_or_mould_reference: '',
    component_or_part: '',
    operation: '',
    description: '',
    specification: '',
    hsn_sac: '998898',
    quantity: '1',
    unit: DEFAULT_UNIT,
    rate: '0',
    discount_percent: '0',
    tax_treatment: TaxTreatment.TAXABLE,
    tax_rate: '18',
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  };
}

export function emptyInvoiceDto(
  kind: InvoiceKind = InvoiceKind.SALES,
  makeId: IdGen = randomId,
  today: string = todayIso(),
): InvoiceDto {
  return {
    id: makeId(),
    kind,
    invoice_number: null,
    status: InvoiceStatus.DRAFT,
    payment_status: PaymentStatus.UNPAID,
    invoice_date: today,
    company_id: null,
    customer_id: null,
    party_id: null,
    place_of_supply: { state_name: '', state_code: '' },
    references: {
      delivery_note: '',
      delivery_note_date: '',
      reference_number: '',
      reference_date: '',
      buyer_order_number: '',
      buyer_order_date: '',
      dispatch_doc_number: '',
      dispatch_date: '',
      lr_rr_number: '',
      vehicle_number: '',
      dispatched_through: '',
      destination: '',
      terms_of_delivery: '',
      other_references: '',
    },
    lines: [newLine(makeId)],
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

export interface OcrDraftResult {
  draft: InvoiceDto;
  /** Things the user must check or fill in, shown after the draft opens. */
  notes: string[];
}

/** Positive finite number as a plain decimal string, or null. */
function positive(n: number, digits: number): string | null {
  return Number.isFinite(n) && n > 0 ? n.toFixed(digits) : null;
}

/**
 * Turns an OCR result into a PURCHASE draft. The supplier's bill number and
 * date go into the supplier bill fields (never invoice_number, which is this
 * app's PB number). The vendor is matched by GSTIN against the vendor master;
 * nothing is invented when a value is missing. Totals are left to the engine.
 */
export function purchaseDraftFromOcr(
  parsed: ParsedBill,
  vendors: readonly PartyDto[],
  makeId: IdGen = randomId,
  today: string = todayIso(),
): OcrDraftResult {
  const draft = emptyInvoiceDto(InvoiceKind.PURCHASE, makeId, today);
  const notes: string[] = [];

  draft.supplier_bill_number = parsed.invoiceNumber.trim();
  draft.supplier_bill_date = parsed.date.trim();
  if (!draft.supplier_bill_number)
    notes.push("Supplier bill number wasn't read; enter it from the bill.");
  if (!draft.supplier_bill_date)
    notes.push("Supplier bill date wasn't read; enter it from the bill.");

  const gstin = parsed.supplierGstin.trim().toUpperCase();
  const vendor = gstin ? vendors.find((v) => v.gstin.trim().toUpperCase() === gstin) : undefined;
  if (vendor) {
    draft.party_id = vendor.id;
    draft.place_of_supply = {
      state_code: vendor.billing_address.state_code,
      state_name: vendor.billing_address.state,
    };
  } else if (gstin) {
    notes.push(`No vendor with GSTIN ${gstin} exists; select or create the vendor.`);
  } else {
    notes.push("Supplier GSTIN wasn't read; select the vendor.");
  }

  const lines: InvoiceLineDto[] = [];
  let dropped = 0;
  for (const it of parsed.items) {
    const quantity = positive(it.quantity, 3);
    const rate = positive(it.rate, 2);
    if (!quantity || !rate) {
      dropped += 1;
      continue;
    }
    const base = newLine(makeId);
    lines.push({
      ...base,
      sequence: lines.length,
      product_id: it.matchedProductId ?? null,
      description: (it.matchedName || it.name).trim(),
      hsn_sac: it.hsn.trim() || base.hsn_sac,
      quantity,
      rate,
      tax_rate: positive(it.taxPercent, 2) ?? base.tax_rate,
    });
  }
  if (lines.length > 0) draft.lines = lines;
  if (parsed.items.length === 0) notes.push('No line items were read; add them from the bill.');
  if (dropped > 0)
    notes.push(`${dropped} line(s) without a readable quantity or rate were left out.`);

  return { draft, notes };
}
