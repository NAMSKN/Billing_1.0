import { describe, expect, it } from 'vitest';
import type { TaxRateConfigDto } from '@shared/dto';
import { computeDocument } from './compute';
import { data, testDemo } from './testSupport';

const GST_18: TaxRateConfigDto = {
  total_rate: '18',
  cgst_rate: '9',
  sgst_rate: '9',
  igst_rate: '18',
};

const line = (quantity: string, rate: string, discount = '0', hsn = '8480') => ({
  hsn_sac: hsn,
  quantity,
  rate,
  discount_percent: discount,
});

describe('computeDocument', () => {
  it('splits intra-state tax into CGST and SGST', () => {
    const r = computeDocument([line('10', '1000')], '27', '27', GST_18);
    expect(r.tax_type).toBe('INTRA_STATE');
    expect(r.totals).toEqual({
      total_taxable: '10000.00',
      total_cgst: '900.00',
      total_sgst: '900.00',
      total_igst: '0.00',
      raw_total: '11800.00',
      round_off: '0.00',
      grand_total: '11800.00',
    });
    expect(r.grand_total_words).toBe('INR Eleven Thousand Eight Hundred Only');
  });

  it('charges IGST only on an inter-state supply', () => {
    const r = computeDocument([line('10', '1000')], '27', '24', GST_18);
    expect(r.tax_type).toBe('INTER_STATE');
    expect(r.totals.total_cgst).toBe('0.00');
    expect(r.totals.total_sgst).toBe('0.00');
    expect(r.totals.total_igst).toBe('1800.00');
    expect(r.totals.grand_total).toBe('11800.00');
  });

  it('applies the discount before tax', () => {
    const r = computeDocument([line('2', '1000', '10')], '27', '27', GST_18);
    expect(r.lines[0]).toMatchObject({ gross: '2000.00', discount: '200.00', taxable: '1800.00' });
    expect(r.totals.total_taxable).toBe('1800.00');
    expect(r.totals.total_cgst).toBe('162.00');
  });

  it('rounds the grand total up to the rupee with a positive round-off', () => {
    // 3 x 333.33 = 999.99; CGST and SGST are 90.00 each; raw 1179.99.
    const r = computeDocument([line('3', '333.33')], '27', '27', GST_18);
    expect(r.totals.raw_total).toBe('1179.99');
    expect(r.totals.round_off).toBe('0.01');
    expect(r.totals.grand_total).toBe('1180.00');
  });

  it('rounds the grand total down with a negative round-off', () => {
    // 1001 + 90.09 + 90.09 = 1181.18 -> 1181.00.
    const r = computeDocument([line('1', '1001')], '27', '27', GST_18);
    expect(r.totals.raw_total).toBe('1181.18');
    expect(r.totals.round_off).toBe('-0.18');
    expect(r.totals.grand_total).toBe('1181.00');
  });

  it('groups the tax summary by HSN/SAC and rate', () => {
    const r = computeDocument(
      [
        line('1', '1000', '0', '8480'),
        line('1', '500', '0', '8480'),
        line('1', '200', '0', '9988'),
      ],
      '27',
      '27',
      GST_18,
    );
    expect(r.tax_summary.map((row) => [row.hsn_sac, row.taxable_value])).toEqual([
      ['8480', '1500.00'],
      ['9988', '200.00'],
    ]);
  });

  it('treats blank quantity and rate as zero', () => {
    const r = computeDocument([line('', '')], '27', '27', GST_18);
    expect(r.totals.grand_total).toBe('0.00');
  });
});

describe('calcPreview through window.api', () => {
  it('returns the same figures as computeDocument', async () => {
    const { api } = testDemo({ withSeedData: false });
    const request = {
      companyStateCode: '27',
      placeOfSupplyStateCode: '27',
      taxConfig: GST_18,
      lines: [line('4', '250.50', '5')],
    };
    const viaApi = await data(api.calcPreview(request));
    expect(viaApi).toEqual(computeDocument(request.lines, '27', '27', GST_18));
  });
});
