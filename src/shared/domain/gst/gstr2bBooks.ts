/**
 * Builds the "books" side of GSTR-2B reconciliation from finalized purchase
 * bills. Each record uses the supplier's own bill number and date (what the
 * supplier reported to GSTN), never this app's PB number.
 *
 * Pure. Bills that cannot be matched (missing supplier GSTIN or bill number)
 * are reported in `skipped` instead of being dropped silently.
 */
import { Money } from '../money';
import { round2 } from './gstr1';
import { returnPeriodOf } from './gstr1Builder';
import type { PurchaseRecord } from './gstr2b';

export interface Gstr2bBookSource {
  id: string;
  kind: string;
  status: string;
  invoice_number: string | null;
  invoice_date: string;
  supplier_bill_number?: string;
  supplier_bill_date?: string;
  party_name?: string;
  party_gstin?: string;
  totals: {
    total_taxable: string;
    total_cgst: string;
    total_sgst: string;
    total_igst: string;
    grand_total: string;
  } | null;
}

export interface Gstr2bBooks {
  records: PurchaseRecord[];
  /** One message per purchase bill in the period that could not be included. */
  skipped: string[];
}

function amount(v: string | undefined): number {
  return round2(new Money(v && v.trim() !== '' ? v : '0').toNumber());
}

/**
 * Finalized PURCHASE bills whose supplier bill date (or, when missing, entry
 * date) falls in return period `fp` (MMYYYY).
 */
export function purchaseBooksForPeriod(
  invoices: readonly Gstr2bBookSource[],
  fp: string,
): Gstr2bBooks {
  const records: PurchaseRecord[] = [];
  const skipped: string[] = [];

  for (const inv of invoices) {
    if (inv.kind !== 'PURCHASE' || inv.status !== 'FINALIZED') continue;
    const billDate = (inv.supplier_bill_date ?? '').trim();
    const periodDate = billDate || inv.invoice_date;
    if (returnPeriodOf(periodDate) !== fp) continue;

    const label = inv.invoice_number ?? inv.id;
    const billNo = (inv.supplier_bill_number ?? '').trim();
    const gstin = (inv.party_gstin ?? '').trim().toUpperCase();
    if (!billNo) {
      skipped.push(`Purchase ${label}: supplier bill number is missing.`);
      continue;
    }
    if (!gstin) {
      skipped.push(`Purchase ${label}: supplier GSTIN is missing (unregistered supplier).`);
      continue;
    }
    if (!inv.totals) {
      skipped.push(`Purchase ${label}: totals are missing.`);
      continue;
    }

    records.push({
      id: inv.id,
      supplierGstin: gstin,
      supplierName: inv.party_name ?? '',
      invoiceNumber: billNo,
      invoiceDate: billDate || inv.invoice_date,
      taxableValue: amount(inv.totals.total_taxable),
      igst: amount(inv.totals.total_igst),
      cgst: amount(inv.totals.total_cgst),
      sgst: amount(inv.totals.total_sgst),
      cess: 0,
      total: amount(inv.totals.grand_total),
    });
  }

  return { records, skipped };
}
