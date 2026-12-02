import type { InvoiceDto } from '@shared/dto';

/** Thermal receipt content. Money and quantities are exact decimal strings. */
export interface ThermalReceiptData {
  companyName: string;
  companyAddress?: string;
  companyGstin?: string;
  companyPhone?: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  lines: Array<{
    name: string;
    quantity: string;
    unit?: string;
    rate: string;
    /** Discount percent when non-zero, else undefined. */
    discountPercent?: string;
    /** Taxable value of the line as computed by the engine (after discount). */
    amount: string;
  }>;
  subtotal: string;
  cgst: string;
  sgst: string;
  igst: string;
  roundOff: string;
  total: string;
  upiQrUrl?: string;
  terms?: string;
}

/** True for decimal strings that are not zero ("0", "0.00", "-0.0" are zero). */
export function isNonZero(value: string | null | undefined): boolean {
  return !!value && !/^-?0*(\.0*)?$/.test(value.trim());
}

/** "2.000" -> "2", "2.500" -> "2.5". Display only. */
export function trimQuantity(q: string): string {
  return q.includes('.') ? q.replace(/0+$/, '').replace(/\.$/, '') : q;
}

/**
 * Builds a thermal receipt from a FINALIZED invoice, using only its frozen
 * snapshot data (seller, party, lines, totals), like the PDF. Nothing is
 * recalculated and nothing is filled in from defaults. Returns an error
 * message instead when the invoice is not finalized.
 */
export function thermalReceiptFromInvoice(
  invoice: InvoiceDto,
): { ok: true; data: ThermalReceiptData } | { ok: false; error: string } {
  if (!invoice.invoice_number || !invoice.totals || !invoice.seller) {
    return { ok: false, error: 'Only finalized invoices can be printed as a receipt.' };
  }
  const lines = invoice.snapshot_lines ?? invoice.lines;
  if (lines.some((l) => l.taxable_amount === null)) {
    return { ok: false, error: 'This invoice has no computed line amounts.' };
  }
  const t = invoice.totals;
  return {
    ok: true,
    data: {
      companyName: invoice.seller.name,
      companyAddress: invoice.seller.address || undefined,
      companyGstin: invoice.seller.gstin || undefined,
      companyPhone: invoice.seller.phone || undefined,
      invoiceNumber: invoice.invoice_number,
      invoiceDate: invoice.invoice_date,
      customerName: invoice.party_name || '',
      lines: lines.map((l) => ({
        name: l.description || l.operation || l.component_or_part || 'Item',
        quantity: trimQuantity(l.quantity),
        unit: l.unit,
        rate: l.rate,
        discountPercent: isNonZero(l.discount_percent) ? l.discount_percent : undefined,
        amount: l.taxable_amount as string,
      })),
      subtotal: t.total_taxable,
      cgst: t.total_cgst,
      sgst: t.total_sgst,
      igst: t.total_igst,
      roundOff: t.round_off,
      total: t.grand_total,
      terms: invoice.terms || undefined,
    },
  };
}
