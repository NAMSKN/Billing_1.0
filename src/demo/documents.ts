import { Money } from '@shared/domain/money';
import {
  financialYearFor,
  formatFinancialYear,
  formatInvoiceNumber,
} from '@shared/domain/numbering';
import type { Issue } from '@shared/domain/validation';
import type { ChallanPartyDto } from '@shared/challanDto';
import type { AddressDto, CalcPreviewResponse, InvoiceDto } from '@shared/dto';
import type { ValidationIssue } from '@shared/ipc';
import { toPageFilter, type ListPage, type ListPageRequest } from '@shared/listPage';
import type { PartyDto } from '@shared/partyDto';
import { computeDocument } from './compute';
import { shiftDays } from './ids';
import { customerFromParty } from './partyModel';
import { DemoError } from './result';
import type { DemoStore } from './store';

/** Helpers shared by the invoice, challan, order and voucher handlers. */

/** A deep copy of a plain JSON DTO, so callers never alias the store. */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() === Number(m[2]) - 1 &&
    d.getUTCDate() === Number(m[3])
  );
}

/** A yyyy-mm-dd string as a local-calendar Date (so financial-year maths ignores the time zone). */
export function dateFromIso(value: string, label: string): Date {
  const m = ISO_DATE.exec(value);
  if (!m || !isIsoDate(value)) throw new DemoError('VALIDATION', `${label} is not a valid date.`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** yyyy-mm-dd shifted by whole days. */
export function shiftIso(value: string, days: number): string {
  return shiftDays(new Date(`${value}T00:00:00.000Z`), days);
}

const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;

/** A decimal string from user input; blank means 0, anything else non-numeric is rejected. */
export function decimalText(value: string | null | undefined, label: string): string {
  const text = (value ?? '').trim();
  if (text === '') return '0';
  if (!DECIMAL_TEXT.test(text)) throw new DemoError('VALIDATION', `${label} must be a number.`);
  return text;
}

/** The text of a required reason, trimmed and limited to 500 characters. */
export function requiredReason(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') throw new DemoError('VALIDATION', 'Cancellation reason is required.');
  if (text.length > 500) {
    throw new DemoError('VALIDATION', 'Cancellation reason must be at most 500 characters.');
  }
  return text;
}

/**
 * Issues the next document number of `PREFIX/FY/NNN` for a numbering scope.
 * Call it only after every validation has passed: the high-water mark never moves
 * back, so a number issued here is never issued again.
 */
export function issueNumber(store: DemoStore, prefix: string, isoDate: string): string {
  const config = store.settings.numbering;
  const fyLabel = formatFinancialYear(
    financialYearFor(dateFromIso(isoDate, 'Document date'), config.fy_scheme),
  );
  const scope = `${prefix}/${fyLabel}`;
  const floor = Math.max(config.start_value, 1) - 1;
  if ((store.sequences.get(scope) ?? 0) < floor) store.sequences.set(scope, floor);
  const sequence = store.allocateSequence(scope);
  return formatInvoiceNumber({ ...config, prefix }, fyLabel, sequence);
}

/** Engine-validation issues in the IPC shape. */
export function toIssues(issues: readonly Issue[]): ValidationIssue[] {
  return issues.map((i) => ({
    field: i.field,
    message: i.message,
    severity: i.severity === 'BLOCKING' ? 'blocking' : 'warning',
  }));
}

/** Plain-message blocking issues (the challan, order and voucher rules). */
export function messageIssues(messages: readonly string[]): ValidationIssue[] {
  return messages.map((message) => ({ field: '', message, severity: 'blocking' as const }));
}

/** Newest first by date; among equal dates the most recently created record comes first. */
export function newestFirst<T>(rows: readonly T[], dateOf: (row: T) => string): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => dateOf(b.row).localeCompare(dateOf(a.row)) || b.index - a.index)
    .map((entry) => entry.row);
}

/** Applies search (over the given haystack fields) and status, then returns one page. */
export function pageOf<T extends { status: string }>(
  rows: readonly T[],
  request: ListPageRequest,
  haystack: (row: T) => readonly string[],
): ListPage<T> {
  const filter = toPageFilter(request);
  const matching = rows.filter((row) => {
    if (filter.status && row.status !== filter.status) return false;
    if (filter.search === null) return true;
    const needle = filter.search;
    return haystack(row).some((field) => field.toLowerCase().includes(needle));
  });
  return {
    rows: matching.slice(filter.offset, filter.offset + filter.limit),
    total: matching.length,
    offset: filter.offset,
    limit: filter.limit,
  };
}

/** The editable line fields every document line shares. */
export interface ComputableLine {
  hsn_sac: string;
  quantity: string;
  rate: string;
  discount_percent: string;
  tax_rate: string;
  taxable_amount: string | null;
  cgst_amount: string | null;
  sgst_amount: string | null;
  igst_amount: string | null;
}

/** Validates the numeric text of every line so the engine never sees garbage. */
export function checkLineNumbers(lines: readonly ComputableLine[]): void {
  lines.forEach((line, i) => {
    const row = `Line ${i + 1}`;
    decimalText(line.quantity, `${row} quantity`);
    decimalText(line.rate, `${row} rate`);
    decimalText(line.discount_percent, `${row} discount`);
  });
}

/** Runs the one calculation engine over a document's lines with the company/settings of the store. */
export function computeFor(
  store: DemoStore,
  lines: readonly ComputableLine[],
  placeOfSupplyStateCode: string,
): CalcPreviewResponse {
  checkLineNumbers(lines);
  return computeDocument(
    lines.map((l) => ({
      hsn_sac: l.hsn_sac,
      quantity: decimalText(l.quantity, 'Quantity'),
      rate: decimalText(l.rate, 'Rate'),
      discount_percent: decimalText(l.discount_percent, 'Discount'),
    })),
    store.company.address.state_code,
    placeOfSupplyStateCode,
    store.settings.tax,
  );
}

/** Copies of the lines with the engine's amounts and the configured tax rate applied. */
export function withComputedAmounts<L extends ComputableLine>(
  store: DemoStore,
  lines: readonly L[],
  calc: CalcPreviewResponse,
): L[] {
  const rate = new Money(store.settings.tax.total_rate || '0').toFixed(2);
  return lines.map((line, i) => {
    const amounts = calc.lines[i];
    if (!amounts) throw new DemoError('HANDLER_ERROR', 'Calculation did not cover every line.');
    return {
      ...line,
      tax_rate: rate,
      taxable_amount: amounts.taxable,
      cgst_amount: amounts.cgst,
      sgst_amount: amounts.sgst,
      igst_amount: amounts.igst,
    };
  });
}

/** A line with its derived amounts cleared (a duplicate or a draft save). */
export function clearedAmounts<L extends ComputableLine>(line: L): L {
  return { ...line, taxable_amount: null, cgst_amount: null, sgst_amount: null, igst_amount: null };
}

/** The counterparty block of a challan or order, built from a party master record. */
export function documentParty(party: PartyDto): ChallanPartyDto {
  return {
    party_id: party.id,
    name: party.company_name,
    gstin: party.gstin,
    pan: party.pan,
    phone: party.contact_no,
    contact_person: party.contact_person,
    address: customerFromParty(party).bill_to,
  };
}

/** Ship-to: the draft's own address when it has one, else the party's shipping (or billing) address. */
export function documentShipTo(draftShipTo: AddressDto, party: PartyDto): AddressDto {
  if (draftShipTo.line.trim() || draftShipTo.state_code.trim()) return { ...draftShipTo };
  return customerFromParty(party).ship_to;
}

/** True when some line carries a description, a quantity or a rate (the challan/order rule). */
export function hasAnyLine(lines: readonly (ComputableLine & { description: string })[]): boolean {
  return lines.some(
    (l) =>
      l.description.trim() !== '' ||
      new Money(decimalText(l.quantity, 'Quantity')).greaterThan(0) ||
      new Money(decimalText(l.rate, 'Rate')).greaterThan(0),
  );
}

/** A copy of an invoice without the fields the service derives (never stored from a client). */
export function withoutDerived(invoice: InvoiceDto): InvoiceDto {
  const copy = clone(invoice);
  delete copy.grand_total_words;
  delete copy.tax_summary;
  delete copy.party_name;
  delete copy.outstanding;
  delete copy.seller;
  delete copy.party_gstin;
  delete copy.snapshot_lines;
  return copy;
}
