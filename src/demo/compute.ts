import { Money } from '@shared/domain/money';
import { TaxTreatment } from '@shared/domain/enums';
import {
  buildTaxSummary,
  calculateInvoiceTotals,
  calculateLine,
  calculateLineTax,
  determineTaxType,
  type TaxLineInput,
} from '@shared/domain/calculation';
import { amountInWords } from '@shared/domain/amountWords';
import type { TaxRateConfig } from '@shared/domain/models';
import type {
  CalcPreviewRequest,
  CalcPreviewResponse,
  TaxRateConfigDto,
  TaxSummaryRowDto,
} from '@shared/dto';

export type ComputeLineInput = CalcPreviewRequest['lines'][number];

export function taxConfigFromDto(dto: TaxRateConfigDto): TaxRateConfig {
  return {
    total_rate: new Money(dto.total_rate || '0'),
    cgst_rate: new Money(dto.cgst_rate || '0'),
    sgst_rate: new Money(dto.sgst_rate || '0'),
    igst_rate: new Money(dto.igst_rate || '0'),
  };
}

/**
 * The one calculation path of the demo (same engine as finalization in the real
 * app): line amounts, tax split by place of supply, tax summary, totals with
 * round-off and amount in words. Used by calcPreview and by document handlers.
 */
export function computeDocument(
  lines: readonly ComputeLineInput[],
  companyStateCode: string,
  placeOfSupplyStateCode: string,
  taxConfig: TaxRateConfigDto,
): CalcPreviewResponse {
  const config = taxConfigFromDto(taxConfig);
  const taxType = determineTaxType(companyStateCode, placeOfSupplyStateCode);

  const inputs: TaxLineInput[] = [];
  const lineResults: CalcPreviewResponse['lines'] = [];

  for (const line of lines) {
    const amounts = calculateLine(
      new Money(line.quantity || '0'),
      new Money(line.rate || '0'),
      new Money(line.discount_percent || '0'),
    );
    const tax = calculateLineTax(amounts.taxable, taxType, config);
    inputs.push({
      hsn_sac: line.hsn_sac,
      tax_treatment: TaxTreatment.TAXABLE,
      tax_type: taxType,
      tax_rate: config.total_rate,
      taxable: amounts.taxable,
      cgst: tax.cgst,
      sgst: tax.sgst,
      igst: tax.igst,
    });
    lineResults.push({
      gross: amounts.gross.toFixed(2),
      discount: amounts.discount.toFixed(2),
      taxable: amounts.taxable.toFixed(2),
      cgst: tax.cgst.toFixed(2),
      sgst: tax.sgst.toFixed(2),
      igst: tax.igst.toFixed(2),
      amount: amounts.taxable.plus(tax.cgst).plus(tax.sgst).plus(tax.igst).toFixed(2),
    });
  }

  const totals = calculateInvoiceTotals(inputs);
  const summary: TaxSummaryRowDto[] = buildTaxSummary(inputs).map((r) => ({
    hsn_sac: r.hsn_sac,
    tax_treatment: r.tax_treatment,
    tax_type: r.tax_type,
    tax_rate: r.tax_rate.toFixed(2),
    taxable_value: r.taxable_value.toFixed(2),
    cgst_amount: r.cgst_amount.toFixed(2),
    sgst_amount: r.sgst_amount.toFixed(2),
    igst_amount: r.igst_amount.toFixed(2),
    total_tax: r.total_tax.toFixed(2),
  }));

  return {
    tax_type: taxType,
    lines: lineResults,
    totals: {
      total_taxable: totals.total_taxable.toFixed(2),
      total_cgst: totals.total_cgst.toFixed(2),
      total_sgst: totals.total_sgst.toFixed(2),
      total_igst: totals.total_igst.toFixed(2),
      raw_total: totals.raw_total.toFixed(2),
      round_off: totals.round_off.toFixed(2),
      grand_total: totals.grand_total.toFixed(2),
    },
    tax_summary: summary,
    grand_total_words: amountInWords(totals.grand_total),
    tax_amount_words: amountInWords(
      totals.total_cgst.plus(totals.total_sgst).plus(totals.total_igst),
    ),
  };
}

/** calcPreview request form of computeDocument. */
export function computePreview(req: CalcPreviewRequest): CalcPreviewResponse {
  return computeDocument(
    req.lines,
    req.companyStateCode,
    req.placeOfSupplyStateCode,
    req.taxConfig,
  );
}
