import { describe, it, expect } from 'vitest';
import { purchaseDraftFromOcr } from './invoiceDraft';
import type { ParsedBill } from '@shared/domain/purchaseOcr';
import type { PartyDto } from '@shared/partyDto';

function ids(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

const VENDOR = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  company_name: 'Tool Steel Co',
  gstin: '27ABCDE1234F1Z5',
  billing_address: { state_code: '27', state: 'Maharashtra' },
} as unknown as PartyDto;

function bill(over: Partial<ParsedBill> = {}): ParsedBill {
  return {
    supplierGstin: '27abcde1234f1z5',
    supplierName: 'Tool Steel Co',
    invoiceNumber: 'TS/2026/481',
    date: '2026-08-10',
    grandTotal: 11800,
    taxBreakdown: { taxableValue: 10000, cgst: 0, sgst: 0, igst: 1800, cess: 0, roundOff: 0 },
    items: [
      {
        name: 'EN-31 round bar',
        hsn: '7228',
        quantity: 2,
        rate: 5000,
        amount: 10000,
        taxPercent: 18,
      },
    ],
    rawText: '',
    ...over,
  };
}

describe('purchaseDraftFromOcr', () => {
  it('builds a complete PURCHASE draft with the supplier bill and matched vendor', () => {
    const { draft, notes } = purchaseDraftFromOcr(bill(), [VENDOR], ids(), '2026-08-12');
    expect(notes).toEqual([]);
    expect(draft.kind).toBe('PURCHASE');
    expect(draft.status).toBe('DRAFT');
    expect(draft.invoice_number).toBeNull();
    expect(draft.invoice_date).toBe('2026-08-12');
    expect(draft.supplier_bill_number).toBe('TS/2026/481');
    expect(draft.supplier_bill_date).toBe('2026-08-10');
    expect(draft.party_id).toBe(VENDOR.id);
    expect(draft.place_of_supply).toEqual({ state_code: '27', state_name: 'Maharashtra' });
    expect(draft.references.reference_number).toBe('');
    expect(draft.lines).toHaveLength(1);
    expect(draft.lines[0]).toMatchObject({
      description: 'EN-31 round bar',
      hsn_sac: '7228',
      quantity: '2.000',
      rate: '5000.00',
      tax_rate: '18.00',
      unit: 'nos',
      taxable_amount: null,
    });
  });

  it('does not invent a vendor when the GSTIN is unknown or unread', () => {
    const unknown = purchaseDraftFromOcr(
      bill({ supplierGstin: '29ZZZZZ9999Z1Z5' }),
      [VENDOR],
      ids(),
    );
    expect(unknown.draft.party_id).toBeNull();
    expect(unknown.notes.join(' ')).toMatch(/No vendor with GSTIN 29ZZZZZ9999Z1Z5/);

    const unread = purchaseDraftFromOcr(bill({ supplierGstin: '' }), [VENDOR], ids());
    expect(unread.draft.party_id).toBeNull();
    expect(unread.notes.join(' ')).toMatch(/GSTIN wasn't read/);
  });

  it('flags a missing bill number or date instead of filling them in', () => {
    const { draft, notes } = purchaseDraftFromOcr(
      bill({ invoiceNumber: '', date: '' }),
      [VENDOR],
      ids(),
    );
    expect(draft.supplier_bill_number).toBe('');
    expect(draft.supplier_bill_date).toBe('');
    expect(notes).toHaveLength(2);
  });

  it('drops unreadable lines and keeps one blank line when nothing was read', () => {
    const partial = purchaseDraftFromOcr(
      bill({
        items: [
          { name: 'Good', hsn: '', quantity: 1, rate: 10, amount: 10, taxPercent: 0 },
          { name: 'Bad', hsn: '', quantity: 0, rate: 10, amount: 0, taxPercent: 18 },
        ],
      }),
      [VENDOR],
      ids(),
    );
    expect(partial.draft.lines).toHaveLength(1);
    expect(partial.draft.lines[0].hsn_sac).toBe('998898');
    expect(partial.notes.join(' ')).toMatch(/1 line\(s\)/);

    const none = purchaseDraftFromOcr(bill({ items: [] }), [VENDOR], ids());
    expect(none.draft.lines).toHaveLength(1);
    expect(none.notes.join(' ')).toMatch(/No line items/);
  });
});
