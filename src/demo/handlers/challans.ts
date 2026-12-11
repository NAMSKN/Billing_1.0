import type { ChallanDto } from '@shared/challanDto';
import { ChallanDirection, ChallanType, emptyChallanParty } from '@shared/domain/challan';
import { InvoiceStatus, TaxTreatment } from '@shared/domain/enums';
import type { RendererApi } from '../../preload';
import {
  checkLineNumbers,
  clearedAmounts,
  clone,
  computeFor,
  dateFromIso,
  documentParty,
  documentShipTo,
  hasAnyLine,
  issueNumber,
  messageIssues,
  newestFirst,
  pageOf,
  requiredReason,
  withComputedAmounts,
} from '../documents';
import { buildChallanHtml } from '../preview/documents';
import { showPreviewOverlay } from '../preview/overlay';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';

const CHALLAN_PREFIX = 'DC';
const TEMPLATE_VERSION = 1;
const PREVIEW_HANDLE = 'demo://preview';

/** A new, empty outward challan draft dated today. */
export function blankChallan(store: DemoStore, id: string): ChallanDto {
  return {
    id,
    challan_number: null,
    status: InvoiceStatus.DRAFT,
    direction: ChallanDirection.OUTWARD,
    challan_type: ChallanType.OTHER,
    challan_date: store.today(),
    company_id: null,
    party_id: null,
    party: emptyChallanParty(),
    ship_to: { line: '', state_name: '', state_code: '', godown: '' },
    place_of_supply: { state_name: '', state_code: '' },
    reverse_charge: false,
    reason_for_eway: '',
    delivery_mode: '',
    vehicle_no: '',
    source_order_number: '',
    source_order_id: null,
    lines: [],
    totals: null,
    notes: '',
    terms: '',
    document_note: '',
    template_version: null,
    cancelled_at: '',
    cancel_reason: '',
  };
}

export function createChallanDraft(store: DemoStore): ChallanDto {
  const draft = blankChallan(store, store.newId());
  store.challans.set(draft.id, draft);
  return clone(draft);
}

export function saveChallanDraft(store: DemoStore, payload: ChallanDto): ChallanDto {
  if (typeof payload.id !== 'string' || payload.id.trim() === '') {
    throw new DemoError('VALIDATION', 'Challan id is required.');
  }
  if (!Array.isArray(payload.lines))
    throw new DemoError('VALIDATION', 'Challan lines are invalid.');
  checkLineNumbers(payload.lines);
  const existing = store.challans.get(payload.id);
  if (existing && existing.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('CHALLAN_NOT_DRAFT', 'Only a draft challan can be saved.');
  }
  const stored: ChallanDto = clone({
    ...payload,
    status: InvoiceStatus.DRAFT,
    challan_number: null,
    totals: null,
    template_version: null,
    cancelled_at: '',
    cancel_reason: '',
    lines: payload.lines.map((line, i) => ({ ...line, sequence: i })),
  });
  delete stored.grand_total_words;
  delete stored.tax_summary;
  store.challans.set(stored.id, stored);
  return clone(stored);
}

export function finalizeChallan(
  store: DemoStore,
  args: { id: string; challanDate: string },
): ChallanDto {
  const draft = store.challans.get(args.id);
  if (!draft) throw new DemoError('NOT_FOUND', 'Challan not found.');
  if (draft.status !== InvoiceStatus.DRAFT) {
    throw new DemoError('CHALLAN_NOT_DRAFT', 'Only a DRAFT challan can be finalized.');
  }
  dateFromIso(args.challanDate, 'Challan date');
  const party = draft.party_id ? store.parties.get(draft.party_id) : undefined;
  if (!draft.party_id) throw new DemoError('VALIDATION', 'challan has no party selected');
  if (!party) throw new DemoError('VALIDATION', 'selected party does not exist');

  const issues: string[] = [];
  if (!party.company_name.trim()) issues.push('Party name is required.');
  if (!draft.place_of_supply.state_code.trim()) issues.push('Place of supply is required.');
  if (!hasAnyLine(draft.lines)) issues.push('At least one line item is required.');
  if (issues.length > 0) {
    throw new DemoError(
      'CHALLAN_FINALIZATION_BLOCKED',
      'challan failed finalization validation',
      messageIssues(issues),
    );
  }

  const calc = computeFor(store, draft.lines, draft.place_of_supply.state_code);
  const lines = withComputedAmounts(store, draft.lines, calc).map((line) => ({
    ...line,
    tax_treatment: TaxTreatment.TAXABLE,
  }));
  const shipTo = documentShipTo(draft.ship_to, party);
  const number = issueNumber(store, CHALLAN_PREFIX, args.challanDate);

  const finalized: ChallanDto = {
    ...draft,
    status: InvoiceStatus.FINALIZED,
    challan_number: number,
    challan_date: args.challanDate,
    company_id: store.company.id,
    party: documentParty(party),
    ship_to: shipTo,
    lines,
    totals: calc.totals,
    template_version: TEMPLATE_VERSION,
    grand_total_words: calc.grand_total_words,
    tax_summary: calc.tax_summary,
  };
  store.challans.set(finalized.id, finalized);
  store.frozen.set(finalized.id, {
    company: clone(store.company),
    bill_to: finalized.party.address,
    ship_to: shipTo,
    party_phone: party.contact_no,
    tax_amount_words: calc.tax_amount_words,
  });
  return clone(finalized);
}

export function cancelChallan(store: DemoStore, id: string, reason: unknown): ChallanDto {
  const challan = store.challans.get(id);
  if (!challan) throw new DemoError('NOT_FOUND', 'Challan not found.');
  const text = requiredReason(reason);
  if (challan.status !== InvoiceStatus.FINALIZED) {
    throw new DemoError('CHALLAN_NOT_FINALIZED', 'Only a FINALIZED challan can be cancelled.');
  }
  const cancelled: ChallanDto = {
    ...challan,
    status: InvoiceStatus.CANCELLED,
    cancelled_at: store.today(),
    cancel_reason: text,
  };
  store.challans.set(id, cancelled);
  return clone(cancelled);
}

export function duplicateChallan(store: DemoStore, id: string): ChallanDto {
  const source = store.challans.get(id);
  if (!source) throw new DemoError('NOT_FOUND', 'Challan not found.');
  const copy: ChallanDto = {
    ...blankChallan(store, store.newId()),
    direction: source.direction,
    challan_type: source.challan_type,
    company_id: source.company_id,
    party_id: source.party_id,
    party: clone(source.party),
    ship_to: { ...source.ship_to },
    place_of_supply: { ...source.place_of_supply },
    reverse_charge: source.reverse_charge,
    reason_for_eway: source.reason_for_eway,
    delivery_mode: source.delivery_mode,
    vehicle_no: source.vehicle_no,
    source_order_number: source.source_order_number,
    source_order_id: source.source_order_id,
    lines: source.lines.map((line) => ({ ...clearedAmounts(line), id: store.newId() })),
    notes: source.notes,
    terms: source.terms,
    document_note: source.document_note,
  };
  store.challans.set(copy.id, copy);
  return clone(copy);
}

/** The challan document as HTML: a finalized one from its frozen fields, a draft from live data. */
export function challanPreviewHtml(store: DemoStore, id: string): string {
  const challan = store.challans.get(id);
  if (!challan) throw new DemoError('NOT_FOUND', 'challan not found');
  const frozen = store.frozen.get(id);
  if (challan.status !== InvoiceStatus.DRAFT && challan.totals && frozen) {
    return buildChallanHtml({
      challan,
      lines: challan.lines,
      seller: frozen.company,
      totals: challan.totals,
      taxSummary: challan.tax_summary ?? [],
      amountWords: challan.grand_total_words ?? '',
      taxWords: frozen.tax_amount_words,
      isDraft: false,
    });
  }
  const calc = computeFor(store, challan.lines, challan.place_of_supply.state_code);
  return buildChallanHtml({
    challan,
    lines: withComputedAmounts(store, challan.lines, calc),
    seller: store.company,
    totals: calc.totals,
    taxSummary: calc.tax_summary,
    amountWords: calc.grand_total_words,
    taxWords: calc.tax_amount_words,
    isDraft: true,
  });
}

export function challansApi(store: DemoStore): RendererApi['challans'] {
  const sorted = () => newestFirst([...store.challans.values()], (c) => c.challan_date);
  return {
    createDraft: () => wrap(() => createChallanDraft(store)),
    saveDraft: (challan) => wrap(() => ({ challan: saveChallanDraft(store, challan) })),
    get: (id) =>
      wrap(() => {
        const challan = store.challans.get(id);
        return challan ? clone(challan) : null;
      }),
    listSummaries: () => wrap(() => sorted().map((c) => clone(c))),
    listPage: (request) =>
      wrap(() =>
        pageOf(
          sorted().map((c) => clone(c)),
          request,
          (c) => [c.challan_number ?? '', c.party.name],
        ),
      ),
    finalize: (request) => wrap(() => finalizeChallan(store, request)),
    cancel: (request) => wrap(() => cancelChallan(store, request.id, request.reason)),
    duplicate: (id) => wrap(() => duplicateChallan(store, id)),
    deleteDraft: (id) =>
      wrap(() => {
        const challan = store.challans.get(id);
        if (!challan) return true;
        if (challan.status !== InvoiceStatus.DRAFT) {
          throw new DemoError('CHALLAN_NOT_DRAFT', 'Only a draft challan can be deleted.');
        }
        store.challans.delete(id);
        return true;
      }),
    pdfPreview: (id) =>
      wrap(() => {
        showPreviewOverlay(challanPreviewHtml(store, id), 'Delivery challan preview');
        return PREVIEW_HANDLE;
      }),
    pdfExport: (request) =>
      wrap(() => {
        const challan = store.challans.get(request.id);
        if (!challan) throw new DemoError('NOT_FOUND', 'challan not found');
        if (!challan.challan_number) {
          throw new DemoError('NOT_FINALIZED', 'only finalized challans can be exported');
        }
        return `Demo - not saved (${challan.challan_number.replace(/\//g, '-')}.pdf)`;
      }),
  };
}
