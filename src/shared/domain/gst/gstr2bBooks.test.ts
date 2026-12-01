import { describe, it, expect } from 'vitest';
import { purchaseBooksForPeriod, type Gstr2bBookSource } from './gstr2bBooks';
import { reconcileGstr2b, type TwoBItem } from './gstr2b';

const SUPPLIER = '27ABCDE1234F1Z5';

function purchase(over: Partial<Gstr2bBookSource> = {}): Gstr2bBookSource {
  return {
    id: 'p1',
    kind: 'PURCHASE',
    status: 'FINALIZED',
    invoice_number: 'PB/0001',
    invoice_date: '2026-08-12',
    supplier_bill_number: 'TS/2026/481',
    supplier_bill_date: '2026-08-10',
    party_name: 'Tool Steel Co',
    party_gstin: SUPPLIER,
    totals: {
      total_taxable: '10000.00',
      total_cgst: '0.00',
      total_sgst: '0.00',
      total_igst: '1800.00',
      grand_total: '11800.00',
    },
    ...over,
  };
}

describe('purchaseBooksForPeriod', () => {
  it("uses the supplier's bill number and date, not the app's PB number", () => {
    const { records, skipped } = purchaseBooksForPeriod([purchase()], '082026');
    expect(skipped).toEqual([]);
    expect(records).toEqual([
      {
        id: 'p1',
        supplierGstin: SUPPLIER,
        supplierName: 'Tool Steel Co',
        invoiceNumber: 'TS/2026/481',
        invoiceDate: '2026-08-10',
        taxableValue: 10000,
        igst: 1800,
        cgst: 0,
        sgst: 0,
        cess: 0,
        total: 11800,
      },
    ]);
  });

  it('assigns the period by supplier bill date when it differs from the entry date', () => {
    const p = purchase({ supplier_bill_date: '2026-07-30', invoice_date: '2026-08-02' });
    expect(purchaseBooksForPeriod([p], '082026').records).toHaveLength(0);
    expect(purchaseBooksForPeriod([p], '072026').records).toHaveLength(1);
  });

  it('falls back to the entry date when the bill date is missing', () => {
    const p = purchase({ supplier_bill_date: '' });
    expect(purchaseBooksForPeriod([p], '082026').records[0].invoiceDate).toBe('2026-08-12');
  });

  it('skips and reports bills without a supplier bill number or GSTIN', () => {
    const { records, skipped } = purchaseBooksForPeriod(
      [
        purchase({ id: 'a', invoice_number: 'PB/1', supplier_bill_number: '' }),
        purchase({ id: 'b', invoice_number: 'PB/2', party_gstin: '' }),
      ],
      '082026',
    );
    expect(records).toEqual([]);
    expect(skipped).toEqual([
      'Purchase PB/1: supplier bill number is missing.',
      'Purchase PB/2: supplier GSTIN is missing (unregistered supplier).',
    ]);
  });

  it('ignores sales invoices, drafts and cancelled purchases', () => {
    const { records } = purchaseBooksForPeriod(
      [
        purchase({ id: 's', kind: 'SALES' }),
        purchase({ id: 'd', status: 'DRAFT' }),
        purchase({ id: 'c', status: 'CANCELLED' }),
      ],
      '082026',
    );
    expect(records).toEqual([]);
  });

  it('matches a GSTR-2B entry on supplier GSTIN and bill number', () => {
    const twoB: TwoBItem = {
      ctin: SUPPLIER,
      inum: 'TS-2026-481',
      idt: '10-08-2026',
      val: 11800,
      txval: 10000,
      igst: 1800,
      cgst: 0,
      sgst: 0,
      cess: 0,
      itcavl: 'Y',
    };
    const result = reconcileGstr2b(purchaseBooksForPeriod([purchase()], '082026').records, [twoB]);
    expect(result.summary.matchedCount).toBe(1);
    expect(result.summary.booksOnlyCount).toBe(0);
  });
});
