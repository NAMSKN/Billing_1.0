import { describe, it, expect } from 'vitest';
import { isNonZero, thermalReceiptFromInvoice, trimQuantity } from './thermalReceipt';
import { emptyInvoiceDto } from './invoiceDraft';
import type { InvoiceDto } from '@shared/dto';

function ids(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

/** Golden invoice 043 aggregates with one discounted line (synthetic line values). */
function finalized(over: Partial<InvoiceDto> = {}): InvoiceDto {
  const base = emptyInvoiceDto(undefined, ids(), '2026-08-10');
  return {
    ...base,
    status: 'FINALIZED',
    invoice_number: 'SE/26-27/043',
    party_name: 'DI-TECH MOULDS',
    terms: 'Payment within 30 days',
    seller: {
      name: 'Sri Engineering',
      address: 'Plot 12, KIADB',
      gstin: '29ABCDE1234F1Z5',
      phone: '',
    },
    lines: [
      {
        ...base.lines[0],
        description: 'Core insert machining',
        quantity: '2.000',
        rate: '6400.00',
        discount_percent: '4.06',
        taxable_amount: '12280.00',
        cgst_amount: '1105.20',
        sgst_amount: '1105.20',
        igst_amount: '0.00',
      },
    ],
    totals: {
      total_taxable: '12280.00',
      total_cgst: '1105.20',
      total_sgst: '1105.20',
      total_igst: '0.00',
      raw_total: '14490.40',
      round_off: '-0.40',
      grand_total: '14490.00',
    },
    ...over,
  };
}

describe('thermalReceiptFromInvoice', () => {
  it('uses the snapshot seller, engine line amounts and exact totals', () => {
    const r = thermalReceiptFromInvoice(finalized());
    if (!r.ok) throw new Error(r.error);
    expect(r.data).toMatchObject({
      companyName: 'Sri Engineering',
      companyAddress: 'Plot 12, KIADB',
      companyGstin: '29ABCDE1234F1Z5',
      companyPhone: undefined,
      invoiceNumber: 'SE/26-27/043',
      customerName: 'DI-TECH MOULDS',
      subtotal: '12280.00',
      cgst: '1105.20',
      igst: '0.00',
      roundOff: '-0.40',
      total: '14490.00',
      terms: 'Payment within 30 days',
    });
    expect(r.data.lines).toEqual([
      {
        name: 'Core insert machining',
        quantity: '2',
        unit: 'nos',
        rate: '6400.00',
        discountPercent: '4.06',
        amount: '12280.00',
      },
    ]);
  });

  it('prefers the frozen snapshot lines over the live lines', () => {
    const inv = finalized();
    const r = thermalReceiptFromInvoice({
      ...inv,
      snapshot_lines: [{ ...inv.lines[0], description: 'As finalized' }],
    });
    expect(r.ok && r.data.lines[0].name).toBe('As finalized');
  });

  it('refuses drafts and invoices without computed amounts', () => {
    expect(thermalReceiptFromInvoice(finalized({ invoice_number: null })).ok).toBe(false);
    expect(thermalReceiptFromInvoice(finalized({ seller: undefined })).ok).toBe(false);
    const inv = finalized();
    expect(
      thermalReceiptFromInvoice({ ...inv, lines: [{ ...inv.lines[0], taxable_amount: null }] }).ok,
    ).toBe(false);
  });
});

describe('helpers', () => {
  it('detects zero decimal strings', () => {
    expect(isNonZero('0.00')).toBe(false);
    expect(isNonZero('-0.0')).toBe(false);
    expect(isNonZero('')).toBe(false);
    expect(isNonZero('-0.40')).toBe(true);
    expect(isNonZero('0.01')).toBe(true);
  });

  it('trims trailing quantity zeros for display', () => {
    expect(trimQuantity('2.000')).toBe('2');
    expect(trimQuantity('2.500')).toBe('2.5');
    expect(trimQuantity('12')).toBe('12');
  });
});
