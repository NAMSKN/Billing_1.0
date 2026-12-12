import * as v from '../ipcValidate';
import type { Application } from '../app/composition';
import { InvoiceCopyType, InvoiceStatus } from '@shared/domain/enums';
import { OrderStatus, OrderType } from '@shared/domain/order';
import { MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, toPageFilter, type PageFilter } from '@shared/listPage';
import type { InvoiceDto } from '@shared/dto';
import type { AllocationInputDto, PaymentDraftInputDto } from '@shared/paymentDto';
import { PaymentMode, VoucherDirection } from '@shared/domain/payment';
import type { ExportRequest, ImportAsDto } from '@shared/partyDto';
import { PartyType } from '@shared/domain/party';
import { Money, type MoneyValue } from '@shared/domain/money';
import type { ProductExportRequest, ProductImportAsDto } from '@shared/productDto';
import { ItemType } from '@shared/domain/product';

// --- Payload shapes (see ipcValidate.ts) ---

export const COPY_TYPES = Object.values(InvoiceCopyType);
export const DIRECTIONS = Object.values(VoucherDirection);
export const PAYMENT_MODES = Object.values(PaymentMode);
export const PARTY_ROLES = ['ALL', ...Object.values(PartyType)] as const;
export const PARTY_IMPORT_AS: readonly ImportAsDto[] = [
  'FILE',
  'CUSTOMER',
  'VENDOR',
  'CUSTOMER_VENDOR',
];
export const PARTY_EXPORT_SCOPES: readonly ExportRequest['scope'][] = [
  'CUSTOMERS',
  'VENDORS',
  'BOTH',
];
export const ITEM_TYPE_FILTERS = ['ALL', ...Object.values(ItemType)] as const;
export const PRODUCT_IMPORT_AS: readonly ProductImportAsDto[] = [
  'FILE',
  'PRODUCT',
  'SERVICE',
  'ADDITIONAL_CHARGES',
];
export const PRODUCT_EXPORT_SCOPES: readonly ProductExportRequest['scope'][] = [
  'PRODUCTS',
  'SERVICES',
  'ADDITIONAL_CHARGES',
  'ALL',
];

export const DOCUMENT_STATUSES = Object.values(InvoiceStatus);
export const ORDER_STATUSES = Object.values(OrderStatus);
export const ORDER_TYPES = Object.values(OrderType);

/** Shape-check a paged list request and normalize it (see shared/listPage.ts). */
export function pageFilter(payload: unknown, statuses: readonly string[]): PageFilter {
  const p = v.optionalRecord(payload);
  return toPageFilter({
    search: v.optionalText(p.search, 'Search', MAX_SEARCH_LENGTH),
    status: v.optionalOneOf(p.status, statuses, 'Status'),
    offset: v.optionalInteger(p.offset, 'Offset', 0, 1_000_000),
    limit: v.optionalInteger(p.limit, 'Page size', 1, MAX_PAGE_SIZE),
  });
}

export function pageMeta(
  filter: PageFilter,
  total: number,
): { total: number; offset: number; limit: number } {
  return { total, offset: filter.offset, limit: filter.limit };
}

/** An invoice DTO must at least be an object; field rules live in invoiceFromDto and the service. */
export function invoiceDto(value: unknown): InvoiceDto {
  const dto = v.record(value, 'Invoice') as unknown as InvoiceDto;
  v.id(dto.id, 'Invoice id');
  return dto;
}

export function paymentDraftInput(value: unknown): PaymentDraftInputDto {
  const p = v.record(value, 'Voucher');
  return {
    direction: v.oneOf(p.direction, DIRECTIONS, 'Voucher type'),
    party_id: v.optionalId(p.party_id, 'Party'),
    payment_date: v.text(p.payment_date ?? '', 'Payment date', 40),
    amount: v.text(p.amount ?? '', 'Amount', 30),
    mode: v.oneOf(p.mode, PAYMENT_MODES, 'Payment mode'),
    reference_no: v.text(p.reference_no ?? '', 'Reference no.', 100),
    remarks: v.text(p.remarks ?? '', 'Remarks', 1000),
  };
}

export function allocationInputs(value: unknown): AllocationInputDto[] {
  return v.list(value, 'Allocations', 1000).map((item) => {
    const a = v.record(item, 'Allocation');
    return {
      invoice_id: v.id(a.invoice_id, 'Allocated invoice'),
      amount: v.text(a.amount, 'Allocated amount', 30),
    };
  });
}

export function stockAdjustment(value: unknown): {
  productId: string;
  finalQty: MoneyValue;
  remarks: string;
} {
  const e = v.record(value, 'Stock entry');
  return {
    productId: v.id(e.product_id, 'Product id'),
    finalQty: new Money(v.decimalText(e.final_qty ?? '', 'Final quantity', '0')),
    remarks: v.text(e.remarks ?? '', 'Remarks', 500),
  };
}

export function stockLogRequest(value: unknown): {
  product_id: string;
  from?: string;
  to?: string;
} {
  const p = v.record(value);
  return {
    product_id: v.id(p.product_id, 'Product id'),
    from: v.optionalDateText(p.from, 'From date'),
    to: v.optionalDateText(p.to, 'To date'),
  };
}

/** Render integer millis as a trimmed decimal-3 string (for stock in/out cells). */
export function fromMillisString(millis: number): string {
  const neg = millis < 0;
  const abs = Math.abs(millis);
  const whole = Math.floor(abs / 1000);
  const frac = abs % 1000;
  let s = String(whole);
  if (frac > 0) s += '.' + String(frac).padStart(3, '0').replace(/0+$/, '');
  return neg ? `-${s}` : s;
}

/** Product group id -> name, for labelling products and stock rows. */
export function groupNames(
  productGroupService: Application['productGroupService'],
): Map<string, string> {
  return new Map(productGroupService.listGroups(true).map((g) => [g.id, g.name]));
}
