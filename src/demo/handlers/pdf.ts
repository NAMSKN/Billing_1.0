import { INVOICE_COPY_LABEL, InvoiceCopyType, InvoiceStatus } from '@shared/domain/enums';
import type { RendererApi } from '../../preload';
import { computeFor, withComputedAmounts } from '../documents';
import { buildInvoiceHtml } from '../preview/documents';
import { showPreviewOverlay } from '../preview/overlay';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';
import { resolveInvoiceParty } from './invoices';

const COPY_TYPES = Object.values(InvoiceCopyType);
const PREVIEW_HANDLE = 'demo://preview';

function copyOf(value: unknown): InvoiceCopyType {
  if (value === undefined || value === null) return InvoiceCopyType.ORIGINAL;
  const copy = COPY_TYPES.find((c) => c === value);
  if (!copy) throw new DemoError('VALIDATION', 'Copy type is invalid.');
  return copy;
}

/** The invoice as HTML: a finalized one from its frozen fields only, a draft from live data. */
export function invoicePreviewHtml(
  store: DemoStore,
  id: string,
  copyType: InvoiceCopyType = InvoiceCopyType.ORIGINAL,
): string {
  const invoice = store.invoices.get(id);
  if (!invoice) throw new DemoError('NOT_FOUND', 'invoice not found');
  const copyLabel = INVOICE_COPY_LABEL[copyType];
  const frozen = store.frozen.get(id);

  if (invoice.status !== InvoiceStatus.DRAFT && invoice.totals && frozen) {
    return buildInvoiceHtml({
      invoice,
      lines: invoice.snapshot_lines ?? invoice.lines,
      seller: frozen.company,
      partyName: invoice.party_name ?? '',
      partyGstin: invoice.party_gstin ?? '',
      partyPhone: frozen.party_phone,
      billTo: frozen.bill_to,
      shipTo: frozen.ship_to,
      totals: invoice.totals,
      taxSummary: invoice.tax_summary ?? [],
      amountWords: invoice.grand_total_words ?? '',
      taxWords: frozen.tax_amount_words,
      copyLabel,
      isDraft: false,
    });
  }

  const party = resolveInvoiceParty(store, invoice);
  const calc = computeFor(store, invoice.lines, invoice.place_of_supply.state_code);
  return buildInvoiceHtml({
    invoice,
    lines: withComputedAmounts(store, invoice.lines, calc),
    seller: store.company,
    partyName: party.name,
    partyGstin: party.gstin,
    partyPhone: party.phone,
    billTo: party.bill_to,
    shipTo: party.ship_to,
    totals: calc.totals,
    taxSummary: calc.tax_summary,
    amountWords: calc.grand_total_words,
    taxWords: calc.tax_amount_words,
    copyLabel,
    isDraft: true,
  });
}

export function pdfApi(store: DemoStore): RendererApi['pdf'] {
  return {
    preview: (request) =>
      wrap(() => {
        const id = typeof request === 'string' ? request : request.id;
        const copyType = copyOf(typeof request === 'string' ? undefined : request.copyType);
        showPreviewOverlay(invoicePreviewHtml(store, id, copyType), 'Invoice preview');
        return PREVIEW_HANDLE;
      }),
    export: (request) =>
      wrap(() => {
        const invoice = store.invoices.get(request.id);
        if (!invoice) throw new DemoError('NOT_FOUND', 'invoice not found');
        if (!invoice.invoice_number) {
          throw new DemoError('NOT_FINALIZED', 'only finalized invoices can be exported');
        }
        return `Demo - not saved (${invoice.invoice_number.replace(/\//g, '-')}.pdf)`;
      }),
  };
}
