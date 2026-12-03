/**
 * Report inputs derived from invoice list DTOs, shared by the Purchase Bills,
 * Party Aging and Cost Centre screens.
 *
 * Pure. Money is summed with Decimal and returned as 2-dp strings for display.
 * Per-entry figures handed to the existing number-based engines
 * (partyOutstanding, costCentres) are converted once, from exact decimals.
 * Only FINALIZED invoices count towards money; drafts and cancelled invoices
 * never do.
 */
import { Money, type MoneyValue } from './money';
import type { OutstandingEntry } from './partyOutstanding';

export interface ReportInvoice {
  id: string;
  kind: string;
  status: string;
  invoice_date: string;
  party_name?: string;
  outstanding?: string;
  cost_centre_id?: string | null;
  totals: {
    total_taxable: string;
    total_cgst: string;
    total_sgst: string;
    total_igst: string;
    grand_total: string;
  } | null;
}

function m(v: string | null | undefined): MoneyValue {
  return new Money(v && v.trim() !== '' ? v : '0');
}

function isFinalized(inv: ReportInvoice): boolean {
  return inv.status === 'FINALIZED' && inv.totals !== null;
}

export function isPurchase(inv: Pick<ReportInvoice, 'kind'>): boolean {
  return inv.kind === 'PURCHASE';
}

/** Total GST (CGST + SGST + IGST) of one invoice, as a 2-dp string. */
export function invoiceTax(inv: ReportInvoice): string {
  if (!inv.totals) return '0.00';
  const t = inv.totals;
  return m(t.total_cgst).plus(m(t.total_sgst)).plus(m(t.total_igst)).toFixed(2);
}

export interface PurchaseSummary {
  /** Finalized purchase bills (drafts and cancelled excluded). */
  count: number;
  total: string;
  tax: string;
  /** Still owed to suppliers (confirmed payment allocations deducted). */
  unpaid: string;
}

export function purchaseSummary(invoices: readonly ReportInvoice[]): PurchaseSummary {
  let count = 0;
  let total = new Money(0);
  let tax = new Money(0);
  let unpaid = new Money(0);
  for (const inv of invoices) {
    if (!isPurchase(inv) || !isFinalized(inv)) continue;
    count += 1;
    total = total.plus(m(inv.totals!.grand_total));
    tax = tax.plus(m(invoiceTax(inv)));
    unpaid = unpaid.plus(m(inv.outstanding));
  }
  return { count, total: total.toFixed(2), tax: tax.toFixed(2), unpaid: unpaid.toFixed(2) };
}

/**
 * Open balances for the aging matrix. Receivables are sales, job-work and custom
 * invoices; payables are purchase bills. Fully settled invoices are left out.
 */
export function outstandingEntries(
  invoices: readonly ReportInvoice[],
  side: 'receivable' | 'payable',
): OutstandingEntry[] {
  const out: OutstandingEntry[] = [];
  for (const inv of invoices) {
    if (!isFinalized(inv)) continue;
    if ((side === 'payable') !== isPurchase(inv)) continue;
    const due = m(inv.outstanding);
    if (due.lessThanOrEqualTo(0)) continue;
    out.push({
      partyName: (inv.party_name ?? '').trim() || 'Unknown Party',
      invoiceDate: inv.invoice_date,
      dueAmount: due.toNumber(),
    });
  }
  return out;
}

export interface CostCentreSources {
  bills: Array<{
    costCentreId: string | null;
    taxable: number;
    tax: number;
    total: number;
    date: string;
  }>;
  purchases: Array<{ costCentreId: string | null; taxable: number; date: string }>;
}

/** Inputs for the cost centre report, grouped by each invoice's tag (null = untagged). */
export function costCentreSources(invoices: readonly ReportInvoice[]): CostCentreSources {
  const bills: CostCentreSources['bills'] = [];
  const purchases: CostCentreSources['purchases'] = [];
  for (const inv of invoices) {
    if (!isFinalized(inv)) continue;
    const t = inv.totals!;
    const tag = inv.cost_centre_id ?? null;
    if (isPurchase(inv)) {
      purchases.push({
        costCentreId: tag,
        taxable: m(t.total_taxable).toNumber(),
        date: inv.invoice_date,
      });
    } else {
      bills.push({
        costCentreId: tag,
        taxable: m(t.total_taxable).toNumber(),
        tax: m(invoiceTax(inv)).toNumber(),
        total: m(t.grand_total).toNumber(),
        date: inv.invoice_date,
      });
    }
  }
  return { bills, purchases };
}
