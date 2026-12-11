import { InvoiceKind, PaymentStatus, TaxTreatment } from '@shared/domain/enums';
import { emptyReferences } from '@shared/domain/models';
import {
  OrderLineItemType,
  OrderStatus,
  OrderType,
  canTransition,
  emptyOrderParty,
  orderPartyIsVendor,
} from '@shared/domain/order';
import { isCustomerType, isVendorType } from '@shared/domain/party';
import type { InvoiceDto, InvoiceLineDto } from '@shared/dto';
import type { OrderDto } from '@shared/orderDto';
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
import { buildOrderHtml } from '../preview/documents';
import { showPreviewOverlay } from '../preview/overlay';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';
import { blankInvoice } from './invoices';

const ORDER_PREFIX: Record<OrderType, string> = {
  SALES_ORDER: 'SO',
  PURCHASE_ORDER: 'PO',
  SERVICE_REQUEST: 'SR',
};
const ORDER_TYPES = Object.values(OrderType);
const TEMPLATE_VERSION = 1;
const PREVIEW_HANDLE = 'demo://preview';

/** A new, empty order draft of the given type, dated today. */
export function blankOrder(store: DemoStore, id: string, type: OrderType): OrderDto {
  return {
    id,
    order_number: null,
    order_type: type,
    status: OrderStatus.DRAFT,
    order_date: store.today(),
    company_id: null,
    party_id: null,
    party: emptyOrderParty(),
    ship_to: { line: '', state_name: '', state_code: '', godown: '' },
    place_of_supply: { state_name: '', state_code: '' },
    reverse_charge: false,
    delivery_mode: '',
    lines: [],
    totals: null,
    notes: '',
    terms: '',
    document_note: '',
    template_version: null,
    converted_invoice_id: null,
    cancelled_at: '',
    cancel_reason: '',
  };
}

export function createOrderDraft(store: DemoStore): OrderDto {
  const draft = blankOrder(store, store.newId(), OrderType.SALES_ORDER);
  store.orders.set(draft.id, draft);
  return clone(draft);
}

export function saveOrderDraft(store: DemoStore, payload: OrderDto): OrderDto {
  if (typeof payload.id !== 'string' || payload.id.trim() === '') {
    throw new DemoError('VALIDATION', 'Order id is required.');
  }
  if (!ORDER_TYPES.includes(payload.order_type)) {
    throw new DemoError('VALIDATION', 'Order type is invalid.');
  }
  if (!Array.isArray(payload.lines)) throw new DemoError('VALIDATION', 'Order lines are invalid.');
  checkLineNumbers(payload.lines);
  const existing = store.orders.get(payload.id);
  if (existing && existing.status !== OrderStatus.DRAFT) {
    throw new DemoError('ORDER_NOT_DRAFT', 'Only a draft order can be saved.');
  }
  const stored: OrderDto = clone({
    ...payload,
    status: OrderStatus.DRAFT,
    order_number: null,
    totals: null,
    template_version: null,
    converted_invoice_id: existing?.converted_invoice_id ?? null,
    cancelled_at: '',
    cancel_reason: '',
    lines: payload.lines.map((line, i) => ({ ...line, sequence: i })),
  });
  delete stored.grand_total_words;
  delete stored.tax_summary;
  store.orders.set(stored.id, stored);
  return clone(stored);
}

function requireOrder(store: DemoStore, id: string): OrderDto {
  const order = store.orders.get(id);
  if (!order) throw new DemoError('NOT_FOUND', 'Order not found.');
  return order;
}

/** DRAFT -> CONFIRMED: validates, numbers, calculates and freezes the order. */
export function confirmOrder(store: DemoStore, args: { id: string; orderDate: string }): OrderDto {
  const draft = requireOrder(store, args.id);
  if (!canTransition(draft.status, OrderStatus.CONFIRMED)) {
    throw new DemoError(
      'ORDER_TRANSITION_INVALID',
      `cannot confirm an order in status ${draft.status}`,
    );
  }
  dateFromIso(args.orderDate, 'Order date');
  if (!draft.party_id) throw new DemoError('VALIDATION', 'order has no party selected');
  const party = store.parties.get(draft.party_id);
  if (!party) throw new DemoError('VALIDATION', 'selected party does not exist');

  const issues: string[] = [];
  if (!party.company_name.trim()) issues.push('Party name is required.');
  if (orderPartyIsVendor(draft.order_type)) {
    if (!isVendorType(party.company_type)) issues.push('A purchase order requires a vendor party.');
  } else if (!isCustomerType(party.company_type)) {
    issues.push('This order type requires a customer party.');
  }
  if (!draft.place_of_supply.state_code.trim()) issues.push('Place of supply is required.');
  if (!hasAnyLine(draft.lines)) issues.push('At least one line item is required.');
  if (
    draft.order_type === OrderType.SERVICE_REQUEST &&
    !draft.lines.every((l) => l.item_type === OrderLineItemType.SERVICE)
  ) {
    issues.push('A service request may contain service items only.');
  }
  if (issues.length > 0) {
    throw new DemoError(
      'ORDER_CONFIRM_BLOCKED',
      'order failed confirmation validation',
      messageIssues(issues),
    );
  }

  const calc = computeFor(store, draft.lines, draft.place_of_supply.state_code);
  const lines = withComputedAmounts(store, draft.lines, calc).map((line) => ({
    ...line,
    tax_treatment: TaxTreatment.TAXABLE,
  }));
  const shipTo = documentShipTo(draft.ship_to, party);
  const number = issueNumber(store, ORDER_PREFIX[draft.order_type], args.orderDate);

  const confirmed: OrderDto = {
    ...draft,
    status: OrderStatus.CONFIRMED,
    order_number: number,
    order_date: args.orderDate,
    company_id: store.company.id,
    party: documentParty(party),
    ship_to: shipTo,
    lines,
    totals: calc.totals,
    template_version: TEMPLATE_VERSION,
    grand_total_words: calc.grand_total_words,
    tax_summary: calc.tax_summary,
  };
  store.orders.set(confirmed.id, confirmed);
  store.frozen.set(confirmed.id, {
    company: clone(store.company),
    bill_to: confirmed.party.address,
    ship_to: shipTo,
    party_phone: party.contact_no,
    tax_amount_words: calc.tax_amount_words,
  });
  return clone(confirmed);
}

export function completeOrder(store: DemoStore, id: string): OrderDto {
  const order = requireOrder(store, id);
  if (!canTransition(order.status, OrderStatus.COMPLETED)) {
    throw new DemoError(
      'ORDER_TRANSITION_INVALID',
      `cannot complete an order in status ${order.status}`,
    );
  }
  const completed: OrderDto = { ...order, status: OrderStatus.COMPLETED };
  store.orders.set(id, completed);
  return clone(completed);
}

export function cancelOrder(store: DemoStore, id: string, reason: unknown): OrderDto {
  const order = requireOrder(store, id);
  const text = requiredReason(reason);
  if (!canTransition(order.status, OrderStatus.CANCELLED)) {
    throw new DemoError(
      'ORDER_TRANSITION_INVALID',
      `cannot cancel an order in status ${order.status}`,
    );
  }
  const cancelled: OrderDto = {
    ...order,
    status: OrderStatus.CANCELLED,
    cancelled_at: store.today(),
    cancel_reason: text,
  };
  store.orders.set(id, cancelled);
  return clone(cancelled);
}

export function duplicateOrder(store: DemoStore, id: string): OrderDto {
  const source = requireOrder(store, id);
  const copy: OrderDto = {
    ...blankOrder(store, store.newId(), source.order_type),
    company_id: source.company_id,
    party_id: source.party_id,
    party: clone(source.party),
    ship_to: { ...source.ship_to },
    place_of_supply: { ...source.place_of_supply },
    reverse_charge: source.reverse_charge,
    delivery_mode: source.delivery_mode,
    lines: source.lines.map((line) => ({ ...clearedAmounts(line), id: store.newId() })),
    notes: source.notes,
    terms: source.terms,
    document_note: source.document_note,
  };
  store.orders.set(copy.id, copy);
  return clone(copy);
}

/** A confirmed or completed order becomes a NEW invoice draft; the order is linked to it. */
export function convertOrderToInvoice(store: DemoStore, id: string): { invoiceId: string } {
  const order = requireOrder(store, id);
  if (order.status !== OrderStatus.CONFIRMED && order.status !== OrderStatus.COMPLETED) {
    throw new DemoError(
      'ORDER_CONVERT_BLOCKED',
      'only a confirmed or completed order can be converted',
    );
  }
  if (!order.party_id) {
    throw new DemoError('ORDER_CONVERT_BLOCKED', 'order has no party to carry to the invoice');
  }
  const isPurchase = order.order_type === OrderType.PURCHASE_ORDER;
  const kind =
    order.order_type === OrderType.SALES_ORDER
      ? InvoiceKind.SALES
      : order.order_type === OrderType.SERVICE_REQUEST
        ? InvoiceKind.JOB_WORK
        : InvoiceKind.PURCHASE;

  const lines: InvoiceLineDto[] = order.lines.map((line, i) => ({
    id: store.newId(),
    sequence: i,
    item_type: line.item_type,
    product_id: line.product_id,
    job_or_mould_reference: '',
    component_or_part: '',
    operation: '',
    description: line.description,
    specification: '',
    hsn_sac: line.hsn_sac,
    quantity: line.quantity,
    unit: line.unit,
    rate: line.rate,
    discount_percent: line.discount_percent,
    tax_treatment: line.tax_treatment,
    tax_rate: line.tax_rate,
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  }));

  const invoice: InvoiceDto = {
    ...blankInvoice(store, store.newId()),
    kind,
    payment_status: PaymentStatus.UNPAID,
    customer_id: isPurchase ? null : order.party_id,
    party_id: isPurchase ? order.party_id : null,
    place_of_supply: { ...order.place_of_supply },
    references: {
      ...emptyReferences(),
      reference_number: order.order_number ?? '',
      reference_date: order.order_date,
      buyer_order_number: order.order_number ?? '',
      buyer_order_date: order.order_date,
      terms_of_delivery: order.delivery_mode,
    },
    lines,
    notes: order.notes,
    terms: order.terms,
    source_document_type: order.order_type,
    source_document_number: order.order_number ?? '',
    source_document_id: order.id,
  };
  store.invoices.set(invoice.id, invoice);
  store.orders.set(order.id, { ...order, converted_invoice_id: invoice.id });
  return { invoiceId: invoice.id };
}

/** The order document as HTML: a confirmed one from its frozen fields, a draft from live data. */
export function orderPreviewHtml(store: DemoStore, id: string): string {
  const order = requireOrder(store, id);
  const frozen = store.frozen.get(id);
  if (order.status !== OrderStatus.DRAFT && order.totals && frozen) {
    return buildOrderHtml({
      order,
      lines: order.lines,
      seller: frozen.company,
      totals: order.totals,
      taxSummary: order.tax_summary ?? [],
      amountWords: order.grand_total_words ?? '',
      taxWords: frozen.tax_amount_words,
      isDraft: false,
    });
  }
  const calc = computeFor(store, order.lines, order.place_of_supply.state_code);
  return buildOrderHtml({
    order,
    lines: withComputedAmounts(store, order.lines, calc),
    seller: store.company,
    totals: calc.totals,
    taxSummary: calc.tax_summary,
    amountWords: calc.grand_total_words,
    taxWords: calc.tax_amount_words,
    isDraft: true,
  });
}

export function ordersApi(store: DemoStore): RendererApi['orders'] {
  const sorted = () => newestFirst([...store.orders.values()], (o) => o.order_date);
  return {
    createDraft: () => wrap(() => createOrderDraft(store)),
    saveDraft: (order) => wrap(() => ({ order: saveOrderDraft(store, order) })),
    get: (id) =>
      wrap(() => {
        const order = store.orders.get(id);
        return order ? clone(order) : null;
      }),
    listSummaries: () => wrap(() => sorted().map((o) => clone(o))),
    listPage: (request) =>
      wrap(() => {
        const type = request.orderType;
        if (type && !ORDER_TYPES.some((t) => t === type)) {
          throw new DemoError('VALIDATION', 'Order type is invalid.');
        }
        const rows = sorted()
          .filter((o) => !type || o.order_type === type)
          .map((o) => clone(o));
        return pageOf(rows, request, (o) => [o.order_number ?? '', o.party.name]);
      }),
    confirm: (request) => wrap(() => confirmOrder(store, request)),
    complete: (id) => wrap(() => completeOrder(store, id)),
    cancel: (request) => wrap(() => cancelOrder(store, request.id, request.reason)),
    duplicate: (id) => wrap(() => duplicateOrder(store, id)),
    deleteDraft: (id) =>
      wrap(() => {
        const order = store.orders.get(id);
        if (!order) return true;
        if (order.status !== OrderStatus.DRAFT) {
          throw new DemoError('ORDER_NOT_DRAFT', 'Only a draft order can be deleted.');
        }
        store.orders.delete(id);
        return true;
      }),
    convertToInvoice: (id) => wrap(() => convertOrderToInvoice(store, id)),
    pdfPreview: (id) =>
      wrap(() => {
        showPreviewOverlay(orderPreviewHtml(store, id), 'Order preview');
        return PREVIEW_HANDLE;
      }),
    pdfExport: (request) =>
      wrap(() => {
        const order = requireOrder(store, request.id);
        if (!order.order_number) {
          throw new DemoError('NOT_FINALIZED', 'only confirmed orders can be exported');
        }
        return `Demo - not saved (${order.order_number.replace(/\//g, '-')}.pdf)`;
      }),
  };
}
