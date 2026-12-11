import { describe, it, expect } from 'vitest';
import { ageInDays, buildCollectionReport, type CollectionInvoiceFact } from './collection';

const TODAY = '2026-12-12';

function fact(over: Partial<CollectionInvoiceFact>): CollectionInvoiceFact {
  return {
    isSale: true,
    status: 'FINALIZED',
    invoiceDate: '2026-12-12',
    grandTotal: '1000.00',
    openAmount: '1000.00',
    partyName: 'A',
    invoiceNumber: 'SE/26-27/001',
    ...over,
  };
}

describe('ageInDays', () => {
  it('counts whole calendar days and never goes negative', () => {
    expect(ageInDays('2026-12-02', TODAY)).toBe(10);
    expect(ageInDays('2026-12-12', TODAY)).toBe(0);
    expect(ageInDays('2027-01-01', TODAY)).toBe(0);
  });
});

describe('buildCollectionReport', () => {
  it('is all zero with no invoices', () => {
    const r = buildCollectionReport([], TODAY);
    expect(r.avg_age_days).toBe(0);
    expect(r.outstanding_total).toBe('0.00');
    expect(r.customers_owing).toBe(0);
    expect(r.past_due.map((p) => p.amount)).toEqual(['0.00', '0.00', '0.00']);
  });

  it('weights the average age by the unpaid amount', () => {
    const r = buildCollectionReport(
      [
        fact({ invoiceDate: '2026-12-02', openAmount: '3000.00' }), // 10 days
        fact({ invoiceDate: '2026-11-12', openAmount: '1000.00', partyName: 'B' }), // 30 days
      ],
      TODAY,
    );
    expect(r.outstanding_total).toBe('4000.00');
    expect(r.avg_age_days).toBe(15); // (3000*10 + 1000*30) / 4000
    expect(r.customers_owing).toBe(2);
  });

  it('rounds the average half up', () => {
    const r = buildCollectionReport(
      [
        fact({ invoiceDate: '2026-12-11', openAmount: '1.00' }), // 1 day
        fact({ invoiceDate: '2026-12-10', openAmount: '1.00' }), // 2 days
      ],
      TODAY,
    );
    expect(r.avg_age_days).toBe(2); // 1.5 -> 2
  });

  it('counts past-due strictly older than each terms setting', () => {
    const r = buildCollectionReport(
      [
        fact({ invoiceDate: '2026-11-12', openAmount: '100.00' }), // 30 days: on terms
        fact({ invoiceDate: '2026-11-11', openAmount: '200.00' }), // 31 days
        fact({ invoiceDate: '2026-09-12', openAmount: '400.00' }), // 91 days
      ],
      TODAY,
    );
    expect(r.past_due).toEqual([
      { terms_days: 30, amount: '600.00' },
      { terms_days: 60, amount: '400.00' },
      { terms_days: 90, amount: '400.00' },
    ]);
  });

  it('ignores paid, cancelled, draft and purchase documents for the unpaid money', () => {
    const r = buildCollectionReport(
      [
        fact({ openAmount: '0.00' }),
        fact({ status: 'CANCELLED', openAmount: '500.00' }),
        fact({ status: 'DRAFT', grandTotal: null, openAmount: '0.00' }),
        fact({ isSale: false, openAmount: '700.00' }),
      ],
      TODAY,
    );
    expect(r.outstanding_total).toBe('0.00');
  });

  it('fills the day slip: invoiced today, finalized today, drafts waiting', () => {
    const r = buildCollectionReport(
      [
        fact({ grandTotal: '1180.00', openAmount: '0.00' }),
        fact({ grandTotal: '820.00', openAmount: '0.00' }),
        fact({ invoiceDate: '2026-12-01', grandTotal: '9999.00', openAmount: '0.00' }),
        fact({ status: 'DRAFT', grandTotal: null, openAmount: '0.00' }),
      ],
      TODAY,
    );
    expect(r.invoiced_today).toBe('2000.00');
    expect(r.finalized_today).toBe(2);
    expect(r.drafts_waiting).toBe(1);
  });

  it('ranks who owes you, biggest first, with invoices oldest first', () => {
    const r = buildCollectionReport(
      [
        fact({ partyName: 'Small', invoiceDate: '2026-10-01', openAmount: '100.00' }),
        fact({
          partyName: 'Big',
          invoiceDate: '2026-11-20',
          invoiceNumber: 'B2',
          openAmount: '700.00',
        }),
        fact({
          partyName: 'Big',
          invoiceDate: '2026-08-01',
          invoiceNumber: 'B1',
          openAmount: '300.00',
        }),
      ],
      TODAY,
    );
    expect(r.owing.all.map((c) => [c.name, c.total])).toEqual([
      ['Big', '1000.00'],
      ['Small', '100.00'],
    ]);
    expect(r.owing.all[0]?.invoices.map((i) => i.invoice_number)).toEqual(['B1', 'B2']);
  });

  it('limits the overdue view to invoices older than the terms', () => {
    const r = buildCollectionReport(
      [
        fact({ partyName: 'A', invoiceDate: '2026-12-01', openAmount: '50.00' }), // 11 days
        fact({ partyName: 'A', invoiceDate: '2026-10-01', openAmount: '200.00' }), // 72 days
        fact({ partyName: 'B', invoiceDate: '2026-11-25', openAmount: '900.00' }), // 17 days
      ],
      TODAY,
    );
    const at = (d: number) => r.owing.overdue.find((o) => o.terms_days === d)?.customers ?? [];
    expect(at(30).map((c) => [c.name, c.total])).toEqual([['A', '200.00']]);
    expect(at(60).map((c) => c.total)).toEqual(['200.00']);
    expect(at(90)).toEqual([]);
  });
});
