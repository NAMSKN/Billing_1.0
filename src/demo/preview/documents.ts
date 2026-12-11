import type { ChallanDto, ChallanLineDto } from '@shared/challanDto';
import { CHALLAN_DIRECTION_LABEL, CHALLAN_TYPE_LABEL } from '@shared/domain/challan';
import { INVOICE_KIND_TITLE } from '@shared/domain/enums';
import { formatMoney, formatQuantity } from '@shared/domain/money';
import { ORDER_TYPE_LABEL } from '@shared/domain/order';
import { PAYMENT_MODE_LABEL, VOUCHER_PARTY_LABEL, VOUCHER_TITLE } from '@shared/domain/payment';
import type {
  AddressDto,
  CompanyDto,
  InvoiceDto,
  InvoiceLineDto,
  InvoiceTotalsDto,
  TaxSummaryRowDto,
} from '@shared/dto';
import type { OrderDto, OrderLineDto } from '@shared/orderDto';
import type { PaymentDto } from '@shared/paymentDto';

/**
 * A4 HTML for the demo's document preview (the real app renders PDFs). Every value is
 * escaped, so names containing & < > " ' render as text. Nothing here recalculates:
 * amounts arrive already computed by the engine (finalized documents from their frozen fields).
 */

export function esc(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const RUPEE = '\u20B9';

/** Escaped text with line breaks kept. */
function multiline(value: string): string {
  return esc(value).replace(/\r?\n/g, '<br>');
}

function money(value: string | null | undefined): string {
  return formatMoney(value && value.trim() !== '' ? value : '0');
}

function rupees(value: string | null | undefined): string {
  return `${RUPEE} ${money(value)}`;
}

const STYLE = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #e5e7eb; font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif; font-size: 11px; color: #111827; }
  .page { position: relative; width: 210mm; min-height: 297mm; margin: 12px auto; padding: 10mm; background: #fff; border: 1px solid #9ca3af; }
  .draft-mark { position: absolute; top: 120mm; left: 0; right: 0; text-align: center; font-size: 72px; font-weight: 700; color: rgba(185, 28, 28, 0.10); transform: rotate(-24deg); pointer-events: none; }
  .title { text-align: center; font-size: 16px; font-weight: 700; letter-spacing: 1px; margin: 0 0 2mm; }
  .copy { text-align: right; font-size: 10px; color: #4b5563; margin-bottom: 2mm; }
  .seller { text-align: center; border: 1px solid #111827; padding: 3mm; }
  .seller .name { font-size: 15px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  .box { border: 1px solid #111827; border-top: 0; }
  .grid { display: flex; }
  .grid > div { flex: 1; padding: 2mm 3mm; }
  .grid > div + div { border-left: 1px solid #111827; }
  .label { font-size: 9px; text-transform: uppercase; color: #4b5563; letter-spacing: 0.4px; }
  .lines th, .lines td, .tax th, .tax td { border: 1px solid #111827; padding: 1.5mm 2mm; }
  .lines th, .tax th { background: #f3f4f6; font-size: 10px; text-align: left; }
  .num { text-align: right; white-space: nowrap; }
  .lines { margin-top: 3mm; }
  .tax { margin-top: 3mm; }
  .totals { margin-top: 3mm; margin-left: auto; width: 80mm; }
  .totals td { padding: 1mm 2mm; }
  .totals tr.grand td { border-top: 2px solid #111827; font-weight: 700; font-size: 13px; }
  .words { margin-top: 3mm; border: 1px solid #111827; padding: 2mm 3mm; }
  .notes { margin-top: 3mm; font-size: 10px; }
  .sign { margin-top: 10mm; text-align: right; }
  .foot { margin-top: 4mm; text-align: center; font-size: 9px; color: #6b7280; }
  @media print { body { background: #fff; } .page { margin: 0; border: 0; } }
`;

function documentShell(title: string, body: string, isDraft: boolean): string {
  return (
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
    `<style>${STYLE}</style></head><body><div class="page">` +
    (isDraft ? '<div class="draft-mark">DRAFT</div>' : '') +
    body +
    '<div class="foot">Demo preview of the document layout. Nothing is saved.</div>' +
    '</div></body></html>'
  );
}

function sellerBlock(seller: CompanyDto): string {
  return (
    '<div class="seller">' +
    `<div class="name">${esc(seller.name)}</div>` +
    `<div>${esc(seller.address.line)}</div>` +
    `<div>GSTIN: ${esc(seller.gstin)} &nbsp; State: ${esc(seller.address.state_name)} (${esc(seller.address.state_code)})</div>` +
    `<div>${esc(seller.phone)} &nbsp; ${esc(seller.email)}</div>` +
    '</div>'
  );
}

function addressText(address: AddressDto): string {
  const state = address.state_name
    ? `${address.state_name}${address.state_code ? ` (${address.state_code})` : ''}`
    : '';
  return [address.line, state].filter((part) => part.trim() !== '').join(', ');
}

function partyBox(
  label: string,
  name: string,
  gstin: string,
  phone: string,
  address: AddressDto,
): string {
  return (
    `<div><div class="label">${esc(label)}</div>` +
    `<div><strong>${esc(name)}</strong></div>` +
    `<div>${esc(addressText(address))}</div>` +
    (gstin ? `<div>GSTIN: ${esc(gstin)}</div>` : '') +
    (phone ? `<div>Phone: ${esc(phone)}</div>` : '') +
    '</div>'
  );
}

function metaBox(rows: readonly (readonly [string, string])[]): string {
  const filled = rows.filter(([, value]) => value.trim() !== '');
  return (
    '<div>' +
    filled
      .map(([label, value]) => `<div><span class="label">${esc(label)}</span> ${esc(value)}</div>`)
      .join('') +
    '</div>'
  );
}

function placeText(place: { state_name: string; state_code: string }): string {
  if (!place.state_name && !place.state_code) return '';
  return `${place.state_name} (${place.state_code})`;
}

interface PreviewLine {
  description: string;
  hsn_sac: string;
  quantity: string;
  unit: string;
  rate: string;
  discount_percent: string;
  taxable_amount: string | null;
}

function linesTable(lines: readonly PreviewLine[]): string {
  const rows = lines
    .map(
      (l, i) =>
        `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td>${esc(l.hsn_sac)}</td>` +
        `<td class="num">${esc(formatQuantity(l.quantity || '0'))} ${esc(l.unit)}</td>` +
        `<td class="num">${money(l.rate)}</td><td class="num">${esc(l.discount_percent || '0')}%</td>` +
        `<td class="num">${money(l.taxable_amount)}</td></tr>`,
    )
    .join('');
  return (
    '<table class="lines"><thead><tr><th>#</th><th>Description of goods / services</th><th>HSN/SAC</th>' +
    '<th class="num">Quantity</th><th class="num">Rate</th><th class="num">Disc.</th>' +
    `<th class="num">Taxable value (${RUPEE})</th></tr></thead><tbody>${rows}</tbody></table>`
  );
}

function taxTable(rows: readonly TaxSummaryRowDto[]): string {
  if (rows.length === 0) return '';
  const body = rows
    .map(
      (r) =>
        `<tr><td>${esc(r.hsn_sac)}</td><td class="num">${money(r.taxable_value)}</td>` +
        `<td class="num">${esc(r.tax_rate)}%</td><td class="num">${money(r.cgst_amount)}</td>` +
        `<td class="num">${money(r.sgst_amount)}</td><td class="num">${money(r.igst_amount)}</td>` +
        `<td class="num">${money(r.total_tax)}</td></tr>`,
    )
    .join('');
  return (
    '<table class="tax"><thead><tr><th>HSN/SAC</th><th class="num">Taxable value</th>' +
    '<th class="num">Rate</th><th class="num">CGST</th><th class="num">SGST</th>' +
    `<th class="num">IGST</th><th class="num">Total tax</th></tr></thead><tbody>${body}</tbody></table>`
  );
}

function totalsTable(totals: InvoiceTotalsDto): string {
  const row = (label: string, value: string) =>
    `<tr><td>${esc(label)}</td><td class="num">${rupees(value)}</td></tr>`;
  return (
    '<table class="totals"><tbody>' +
    row('Taxable value', totals.total_taxable) +
    row('CGST', totals.total_cgst) +
    row('SGST', totals.total_sgst) +
    row('IGST', totals.total_igst) +
    row('Round off', totals.round_off) +
    `<tr class="grand"><td>Grand total</td><td class="num">${rupees(totals.grand_total)}</td></tr>` +
    '</tbody></table>'
  );
}

function wordsBox(amountWords: string, taxWords: string): string {
  return (
    `<div class="words"><div class="label">Amount in words</div><div><strong>${esc(amountWords)}</strong></div>` +
    (taxWords
      ? `<div class="label" style="margin-top:1mm">Tax amount in words</div><div>${esc(taxWords)}</div>`
      : '') +
    '</div>'
  );
}

function bankBlock(seller: CompanyDto): string {
  if (!seller.bank_name && !seller.account_number) return '';
  return (
    '<div class="notes"><div class="label">Bank details</div>' +
    `<div>${esc(seller.bank_name)} &nbsp; A/c ${esc(seller.account_number)} &nbsp; IFSC ${esc(seller.ifsc)} &nbsp; ${esc(seller.branch)}</div>` +
    (seller.upi_id ? `<div>UPI: ${esc(seller.upi_id)}</div>` : '') +
    '</div>'
  );
}

function notesBlock(notes: string, terms: string, declaration: string): string {
  const part = (label: string, text: string) =>
    text.trim() === ''
      ? ''
      : `<div style="margin-top:1.5mm"><div class="label">${esc(label)}</div><div>${multiline(text)}</div></div>`;
  return (
    '<div class="notes">' +
    part('Notes', notes) +
    part('Terms and conditions', terms) +
    part('Declaration', declaration) +
    '</div>'
  );
}

function signatureBlock(seller: CompanyDto): string {
  return (
    `<div class="sign">For <strong>${esc(seller.name)}</strong><br><br><br>` +
    `${esc(seller.authorized_signatory)}<br><span class="label">Authorised signatory</span></div>`
  );
}

// --- Invoice ---

export interface InvoicePreviewInput {
  invoice: InvoiceDto;
  lines: readonly InvoiceLineDto[];
  seller: CompanyDto;
  partyName: string;
  partyGstin: string;
  partyPhone: string;
  billTo: AddressDto;
  shipTo: AddressDto;
  totals: InvoiceTotalsDto;
  taxSummary: readonly TaxSummaryRowDto[];
  amountWords: string;
  taxWords: string;
  copyLabel: string;
  isDraft: boolean;
}

export function buildInvoiceHtml(input: InvoicePreviewInput): string {
  const { invoice } = input;
  const title = INVOICE_KIND_TITLE[invoice.kind];
  const partyLabel = invoice.kind === 'PURCHASE' ? 'Supplier' : 'Bill to';
  const refs = invoice.references;
  const body =
    `<div class="copy">${esc(input.copyLabel)}</div><div class="title">${esc(title)}</div>` +
    sellerBlock(input.seller) +
    '<div class="box grid">' +
    metaBox([
      ['Invoice no.', invoice.invoice_number ?? '(draft)'],
      ['Date', invoice.invoice_date],
      ['Due date', invoice.due_date],
      ['Supplier bill no.', invoice.supplier_bill_number],
      ['Supplier bill date', invoice.supplier_bill_date],
      ['Payment terms', invoice.payment_terms],
    ]) +
    metaBox([
      ["Buyer's order no.", refs.buyer_order_number],
      ['Dispatched through', refs.dispatched_through],
      ['Vehicle no.', refs.vehicle_number],
      ['Place of supply', placeText(invoice.place_of_supply)],
    ]) +
    '</div><div class="box grid">' +
    partyBox(partyLabel, input.partyName, input.partyGstin, input.partyPhone, input.billTo) +
    partyBox('Ship to', input.partyName, '', '', input.shipTo) +
    '</div>' +
    linesTable(input.lines) +
    taxTable(input.taxSummary) +
    totalsTable(input.totals) +
    wordsBox(input.amountWords, input.taxWords) +
    bankBlock(input.seller) +
    notesBlock(invoice.notes, invoice.terms, invoice.declaration) +
    signatureBlock(input.seller);
  return documentShell(`${title} ${invoice.invoice_number ?? ''}`.trim(), body, input.isDraft);
}

// --- Delivery challan ---

export interface ChallanPreviewInput {
  challan: ChallanDto;
  lines: readonly ChallanLineDto[];
  seller: CompanyDto;
  totals: InvoiceTotalsDto;
  taxSummary: readonly TaxSummaryRowDto[];
  amountWords: string;
  taxWords: string;
  isDraft: boolean;
}

export function buildChallanHtml(input: ChallanPreviewInput): string {
  const { challan } = input;
  const body =
    '<div class="title">DELIVERY CHALLAN</div>' +
    sellerBlock(input.seller) +
    '<div class="box grid">' +
    metaBox([
      ['Challan no.', challan.challan_number ?? '(draft)'],
      ['Date', challan.challan_date],
      ['Direction', CHALLAN_DIRECTION_LABEL[challan.direction]],
      ['Type', CHALLAN_TYPE_LABEL[challan.challan_type]],
    ]) +
    metaBox([
      ['Source order', challan.source_order_number],
      ['Vehicle no.', challan.vehicle_no],
      ['Delivery mode', challan.delivery_mode],
      ['Place of supply', placeText(challan.place_of_supply)],
    ]) +
    '</div><div class="box grid">' +
    partyBox(
      challan.direction === 'INWARD' ? 'Received from' : 'Deliver to',
      challan.party.name,
      challan.party.gstin,
      challan.party.phone,
      challan.party.address,
    ) +
    partyBox('Ship to', challan.party.name, '', '', challan.ship_to) +
    '</div>' +
    linesTable(input.lines) +
    taxTable(input.taxSummary) +
    totalsTable(input.totals) +
    wordsBox(input.amountWords, input.taxWords) +
    notesBlock(challan.notes, challan.terms, challan.document_note) +
    signatureBlock(input.seller);
  return documentShell(
    `Delivery challan ${challan.challan_number ?? ''}`.trim(),
    body,
    input.isDraft,
  );
}

// --- Order ---

export interface OrderPreviewInput {
  order: OrderDto;
  lines: readonly OrderLineDto[];
  seller: CompanyDto;
  totals: InvoiceTotalsDto;
  taxSummary: readonly TaxSummaryRowDto[];
  amountWords: string;
  taxWords: string;
  isDraft: boolean;
}

export function buildOrderHtml(input: OrderPreviewInput): string {
  const { order } = input;
  const title = ORDER_TYPE_LABEL[order.order_type].toUpperCase();
  const body =
    `<div class="title">${esc(title)}</div>` +
    sellerBlock(input.seller) +
    '<div class="box grid">' +
    metaBox([
      ['Order no.', order.order_number ?? '(draft)'],
      ['Date', order.order_date],
      ['Status', order.status],
    ]) +
    metaBox([
      ['Delivery mode', order.delivery_mode],
      ['Place of supply', placeText(order.place_of_supply)],
    ]) +
    '</div><div class="box grid">' +
    partyBox(
      order.order_type === 'PURCHASE_ORDER' ? 'Vendor' : 'Customer',
      order.party.name,
      order.party.gstin,
      order.party.phone,
      order.party.address,
    ) +
    partyBox('Ship to', order.party.name, '', '', order.ship_to) +
    '</div>' +
    linesTable(input.lines) +
    taxTable(input.taxSummary) +
    totalsTable(input.totals) +
    wordsBox(input.amountWords, input.taxWords) +
    notesBlock(order.notes, order.terms, order.document_note) +
    signatureBlock(input.seller);
  return documentShell(
    `${ORDER_TYPE_LABEL[order.order_type]} ${order.order_number ?? ''}`.trim(),
    body,
    input.isDraft,
  );
}

// --- Receipt / payment voucher ---

export interface VoucherPreviewInput {
  payment: PaymentDto;
  seller: CompanyDto;
  amountWords: string;
  isDraft: boolean;
}

export function buildVoucherHtml(input: VoucherPreviewInput): string {
  const { payment } = input;
  const allocations = payment.allocations.filter((a) => a.status === 'CONFIRMED');
  const allocationRows = allocations
    .map(
      (a) => `<tr><td>${esc(a.invoice_number)}</td><td class="num">${rupees(a.amount)}</td></tr>`,
    )
    .join('');
  const body =
    `<div class="title">${esc(VOUCHER_TITLE[payment.direction])}</div>` +
    sellerBlock(input.seller) +
    '<div class="box grid">' +
    metaBox([
      ['Voucher no.', payment.payment_number ?? '(draft)'],
      ['Date', payment.payment_date],
      ['Mode', PAYMENT_MODE_LABEL[payment.mode]],
      ['Reference', payment.reference_no],
    ]) +
    partyBox(
      VOUCHER_PARTY_LABEL[payment.direction],
      payment.party.name,
      payment.party.gstin,
      payment.party.phone,
      payment.party.address,
    ) +
    '</div>' +
    `<div class="words"><div class="label">Amount</div><div style="font-size:16px"><strong>${rupees(payment.amount)}</strong></div>` +
    `<div class="label" style="margin-top:1mm">Amount in words</div><div>${esc(input.amountWords)}</div></div>` +
    (allocations.length > 0
      ? '<table class="lines"><thead><tr><th>Settled against invoice</th>' +
        `<th class="num">Amount (${RUPEE})</th></tr></thead><tbody>${allocationRows}</tbody></table>`
      : '') +
    notesBlock(payment.remarks, '', '') +
    signatureBlock(input.seller);
  return documentShell(
    `${VOUCHER_TITLE[payment.direction]} ${payment.payment_number ?? ''}`.trim(),
    body,
    input.isDraft,
  );
}
