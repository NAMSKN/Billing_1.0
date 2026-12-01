import { describe, it, expect } from 'vitest';
import {
  costCentreSources,
  invoiceTax,
  outstandingEntries,
  purchaseSummary,
  type ReportInvoice,
} from './invoiceReports';
import { costCentreReport } from './costCentres';

function inv(over: Partial<ReportInvoice> = {}): ReportInvoice {
  return {
    id: 'i1',
    kind: 'SALES',
    status: 'FINALIZED',
    invoice_date: '2026-08-10',
    party_name: 'DI-TECH MOULDS',
    outstanding: '14490.00',
    // Golden invoice 043 aggregates.
    totals: {
      total_taxable: '12280.00',
      total_cgst: '1105.20',
      total_sgst: '1105.20',
      total_igst: '0.00',
      grand_total: '14490.00',
    },
    ...over,
  };
}

const purchase = (over: Partial<ReportInvoice> = {}) =>
  inv({ kind: 'PURCHASE', party_name: 'Tool Steel Co', ...over });

describe('invoiceTax', () => {
  it('adds the three GST components exactly', () => {
    expect(invoiceTax(inv())).toBe('2210.40');
    expect(invoiceTax(inv({ totals: null }))).toBe('0.00');
  });
});

describe('purchaseSummary', () => {
  it('sums finalized purchase bills only, with exact money', () => {
    const s = purchaseSummary([
      purchase({ id: 'a', outstanding: '4490.00' }),
      purchase({ id: 'b', outstanding: '0.00' }),
      purchase({ id: 'd', status: 'DRAFT', totals: null, outstanding: undefined }),
      purchase({ id: 'c', status: 'CANCELLED' }),
      inv({ id: 's' }),
    ]);
    expect(s).toEqual({ count: 2, total: '28980.00', tax: '4420.80', unpaid: '4490.00' });
  });

  it('is zero for no bills', () => {
    expect(purchaseSummary([])).toEqual({ count: 0, total: '0.00', tax: '0.00', unpaid: '0.00' });
  });
});

describe('outstandingEntries', () => {
  const list = [
    inv({ id: 'r1', outstanding: '1000.50' }),
    inv({ id: 'r2', outstanding: '0.00' }),
    inv({ id: 'r3', status: 'CANCELLED' }),
    purchase({ id: 'p1', outstanding: '250.00' }),
  ];

  it('lists open receivables, skipping settled and cancelled invoices', () => {
    expect(outstandingEntries(list, 'receivable')).toEqual([
      { partyName: 'DI-TECH MOULDS', invoiceDate: '2026-08-10', dueAmount: 1000.5 },
    ]);
  });

  it('lists open payables from purchase bills', () => {
    expect(outstandingEntries(list, 'payable')).toEqual([
      { partyName: 'Tool Steel Co', invoiceDate: '2026-08-10', dueAmount: 250 },
    ]);
  });
});

describe('costCentreSources', () => {
  it('feeds finalized documents into the report as untagged', () => {
    const src = costCentreSources([
      inv(),
      inv({ id: 'd', status: 'DRAFT' }),
      purchase({ totals: { ...inv().totals!, total_taxable: '8332.00' } }),
    ]);
    const report = costCentreReport({ centres: [], ...src });
    expect(report.total.salesTaxable).toBe(12280);
    expect(report.total.salesTax).toBe(2210.4);
    expect(report.total.purchases).toBe(8332);
    expect(report.total.profit).toBe(3948);
    expect(report.rows.map((r) => r.id)).toEqual(['__untagged']);
  });
});
