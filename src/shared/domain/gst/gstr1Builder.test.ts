import { describe, it, expect } from 'vitest';
import { buildGstr1, returnPeriodOf, uqcForUnit, type Gstr1SourceInvoice } from './gstr1Builder';

/**
 * Fixtures reproduce the golden AGGREGATES for invoices 043 and 089 (see
 * testing rules). The source line items are not available (OPEN_QUESTIONS
 * Q-013), so each invoice uses ONE synthetic line whose taxable value equals
 * the golden taxable. These are not the real line items.
 */
const FILER = '29ABCDE1234F1Z5';

function golden043(over: Partial<Gstr1SourceInvoice> = {}): Gstr1SourceInvoice {
  return {
    kind: 'SALES',
    status: 'FINALIZED',
    invoice_number: 'SE/0043',
    invoice_date: '2026-08-10',
    party_name: 'Buyer One',
    party_gstin: '29ABCDE9999F1Z5',
    place_of_supply: { state_code: '29' },
    totals: {
      total_taxable: '12280.00',
      total_cgst: '1105.20',
      total_sgst: '1105.20',
      total_igst: '0.00',
      grand_total: '14490.00',
    },
    tax_summary: [
      {
        tax_rate: '18.00',
        taxable_value: '12280.00',
        cgst_amount: '1105.20',
        sgst_amount: '1105.20',
        igst_amount: '0.00',
      },
    ],
    snapshot_lines: [
      {
        hsn_sac: '8480',
        description: 'Mould machining',
        quantity: '1.000',
        unit: 'nos',
        tax_rate: '18.00',
        taxable_amount: '12280.00',
        cgst_amount: '1105.20',
        sgst_amount: '1105.20',
        igst_amount: '0.00',
      },
    ],
    ...over,
  };
}

function golden089(over: Partial<Gstr1SourceInvoice> = {}): Gstr1SourceInvoice {
  return {
    ...golden043(),
    invoice_number: 'SE/0089',
    invoice_date: '2026-08-20',
    party_name: 'Walk-in',
    party_gstin: '',
    totals: {
      total_taxable: '8332.00',
      total_cgst: '749.88',
      total_sgst: '749.88',
      total_igst: '0.00',
      grand_total: '9832.00',
    },
    tax_summary: [
      {
        tax_rate: '18.00',
        taxable_value: '8332.00',
        cgst_amount: '749.88',
        sgst_amount: '749.88',
        igst_amount: '0.00',
      },
    ],
    snapshot_lines: [
      {
        hsn_sac: '8480',
        description: 'Mould machining',
        quantity: '1.000',
        unit: 'nos',
        tax_rate: '18.00',
        taxable_amount: '8332.00',
        cgst_amount: '749.88',
        sgst_amount: '749.88',
        igst_amount: '0.00',
      },
    ],
    ...over,
  };
}

const opts = { filerGstin: FILER, fp: '082026' };

describe('buildGstr1', () => {
  it('reproduces golden invoice 043 as a B2B entry with exact amounts', () => {
    const r = buildGstr1([golden043()], opts);
    expect(r.blocked).toEqual([]);
    const inv = r.payload!.b2b![0].inv[0];
    expect(r.payload!.gstin).toBe(FILER);
    expect(r.payload!.b2b![0].ctin).toBe('29ABCDE9999F1Z5');
    expect(inv).toMatchObject({
      inum: 'SE/0043',
      idt: '10-08-2026',
      val: 14490,
      pos: '29',
      rchrg: 'N',
      inv_typ: 'R',
    });
    expect(inv.itms[0].itm_det).toEqual({
      rt: 18,
      txval: 12280,
      iamt: 0,
      camt: 1105.2,
      samt: 1105.2,
      csamt: 0,
    });
  });

  it('reproduces golden invoice 089 as B2CS because the buyer has no GSTIN', () => {
    const r = buildGstr1([golden089()], opts);
    expect(r.blocked).toEqual([]);
    expect(r.payload!.b2b).toBeUndefined();
    expect(r.payload!.b2cs).toEqual([
      {
        sply_ty: 'INTRA',
        pos: '29',
        typ: 'OE',
        rt: 18,
        txval: 8332,
        iamt: 0,
        camt: 749.88,
        samt: 749.88,
        csamt: 0,
      },
    ]);
  });

  it('sums both golden invoices exactly', () => {
    const r = buildGstr1([golden043(), golden089()], opts);
    expect(r.summary).toEqual({
      invoiceCount: 2,
      b2bCount: 1,
      b2csCount: 1,
      taxable: '20612.00',
      cgst: '1855.08',
      sgst: '1855.08',
      igst: '0.00',
      cgstSgst: '3710.16',
      totalTax: '3710.16',
      grandTotal: '24322.00',
    });
    expect(r.outward).toEqual({ txval: 20612, iamt: 0, camt: 1855.08, samt: 1855.08, csamt: 0 });
  });

  it('never emits placeholder values for missing data', () => {
    const r = buildGstr1([golden043(), golden089()], opts);
    const json = JSON.stringify(r.payload);
    expect(json).not.toContain('INV-001');
    expect(json).not.toContain('29AABCU9603R1ZM');
    expect(json).not.toContain('UNREGISTERED');
  });

  it('blocks when the company GSTIN is missing or malformed', () => {
    expect(buildGstr1([golden043()], { ...opts, filerGstin: '' }).payload).toBeNull();
    const r = buildGstr1([golden043()], { ...opts, filerGstin: '29ABC' });
    expect(r.payload).toBeNull();
    expect(r.blocked[0]).toMatch(/GSTIN/);
  });

  it('blocks on an invalid buyer GSTIN instead of guessing', () => {
    const r = buildGstr1([golden043({ party_gstin: '29XYZ' })], opts);
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/buyer GSTIN/);
  });

  it('blocks when place of supply is missing', () => {
    const r = buildGstr1([golden043({ place_of_supply: { state_code: '' } })], opts);
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/place of supply/);
  });

  it('blocks when a line has no HSN/SAC', () => {
    const base = golden043();
    const r = buildGstr1(
      [{ ...base, snapshot_lines: [{ ...base.snapshot_lines![0], hsn_sac: '' }] }],
      opts,
    );
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/HSN/);
  });

  it('blocks when line values do not reconcile to the invoice totals', () => {
    const base = golden043();
    const r = buildGstr1(
      [{ ...base, snapshot_lines: [{ ...base.snapshot_lines![0], taxable_amount: '12000.00' }] }],
      opts,
    );
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/do not match/);
  });

  it('blocks when tax amounts do not match the stated rate', () => {
    const base = golden043();
    const r = buildGstr1(
      [{ ...base, tax_summary: [{ ...base.tax_summary![0], tax_rate: '12.00' }] }],
      opts,
    );
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/rate/);
  });

  it('blocks IGST on an intra-state place of supply', () => {
    const r = buildGstr1(
      [
        golden043({
          totals: {
            ...golden043().totals!,
            total_cgst: '0.00',
            total_sgst: '0.00',
            total_igst: '2210.40',
          },
        }),
      ],
      opts,
    );
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/place of supply/);
  });

  it('blocks inter-state sales above Rs 2.5 lakh to unregistered buyers (B2CL)', () => {
    const base = golden089();
    const r = buildGstr1(
      [
        {
          ...base,
          place_of_supply: { state_code: '27' },
          totals: {
            total_taxable: '300000.00',
            total_cgst: '0.00',
            total_sgst: '0.00',
            total_igst: '54000.00',
            grand_total: '354000.00',
          },
          tax_summary: [
            {
              tax_rate: '18.00',
              taxable_value: '300000.00',
              cgst_amount: '0.00',
              sgst_amount: '0.00',
              igst_amount: '54000.00',
            },
          ],
          snapshot_lines: [
            {
              ...base.snapshot_lines![0],
              taxable_amount: '300000.00',
              cgst_amount: '0.00',
              sgst_amount: '0.00',
              igst_amount: '54000.00',
            },
          ],
        },
      ],
      opts,
    );
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/B2CL/);
  });

  it('excludes purchase invoices, drafts and other periods', () => {
    const r = buildGstr1(
      [
        golden043(),
        golden043({ kind: 'PURCHASE', invoice_number: 'PB/1' }),
        golden043({ status: 'DRAFT', invoice_number: null }),
        golden043({ invoice_date: '2026-07-31', invoice_number: 'SE/0001' }),
      ],
      opts,
    );
    expect(r.blocked).toEqual([]);
    expect(r.summary.invoiceCount).toBe(1);
    expect(r.summary.taxable).toBe('12280.00');
  });

  it('treats a walk-in (CUSTOM) sales invoice as an outward supply, not an unsupported kind', () => {
    const r = buildGstr1(
      [golden043(), golden043({ kind: 'CUSTOM', invoice_number: 'SE/0002' })],
      opts,
    );
    expect(r.blocked).toEqual([]);
    expect(r.summary.invoiceCount).toBe(2);
    expect(r.summary.taxable).toBe('24560.00');
  });
  it('still blocks a kind that is neither outward nor a purchase', () => {
    const r = buildGstr1(
      [golden043(), golden043({ kind: 'MYSTERY', invoice_number: 'X/1' })],
      opts,
    );
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/kind MYSTERY/);
  });
  it('reports no data instead of an empty return', () => {
    const r = buildGstr1([], opts);
    expect(r.payload).toBeNull();
    expect(r.blocked.join(' ')).toMatch(/No finalized outward invoices/);
  });

  it('counts cancelled invoices in the document series', () => {
    const r = buildGstr1(
      [
        golden043(),
        golden043({ status: 'CANCELLED', invoice_number: 'SE/0044', invoice_date: '2026-08-11' }),
      ],
      opts,
    );
    expect(r.payload!.doc_issue!.doc_det[0].docs[0]).toEqual({
      num: 1,
      from: 'SE/0043',
      to: 'SE/0044',
      totnum: 2,
      canc: 1,
      net_issue: 1,
    });
  });

  it('splits HSN into b2b and b2c tables from May 2025', () => {
    const r = buildGstr1([golden043(), golden089()], opts);
    expect(r.payload!.hsn!.hsn_b2b).toHaveLength(1);
    expect(r.payload!.hsn!.hsn_b2c).toHaveLength(1);
    expect(r.payload!.hsn!.hsn_b2b![0]).toMatchObject({
      hsn_sc: '8480',
      uqc: 'NOS',
      qty: 1,
      rt: 18,
      txval: 12280,
    });
  });

  it('uses one combined HSN table before May 2025 and sums shared rows', () => {
    const early = (i: Partial<Gstr1SourceInvoice>) =>
      ({ ...i, invoice_date: '2025-03-10' }) as Gstr1SourceInvoice;
    const r = buildGstr1([early(golden043()), early(golden089())], {
      filerGstin: FILER,
      fp: '032025',
    });
    expect(r.payload!.hsn!.data).toHaveLength(1);
    expect(r.payload!.hsn!.data![0]).toMatchObject({ qty: 2, txval: 20612 });
  });
});

describe('helpers', () => {
  it('derives the return period from the date string without timezone effects', () => {
    expect(returnPeriodOf('2026-08-01')).toBe('082026');
    expect(returnPeriodOf('2026-08-31T23:59:59Z')).toBe('082026');
    expect(returnPeriodOf('')).toBeNull();
  });

  it('maps units to UQC', () => {
    expect(uqcForUnit('nos')).toBe('NOS');
    expect(uqcForUnit('cm')).toBe('CMS');
    expect(uqcForUnit('mm')).toBe('OTH');
  });
});
