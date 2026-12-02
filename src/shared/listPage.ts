/**
 * Paged list requests for the History screens. Filtering, search and paging
 * run in SQLite so a screen only receives one page of headers.
 */

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;
export const MAX_SEARCH_LENGTH = 200;

export interface ListPageRequest {
  /** Matches the document number or the party name (case-insensitive, ASCII). */
  search?: string;
  /** A document status (DRAFT, FINALIZED, ...); omitted means all. */
  status?: string;
  /** Rows to skip; default 0. */
  offset?: number;
  /** Rows to return; default DEFAULT_PAGE_SIZE, at most MAX_PAGE_SIZE. */
  limit?: number;
}

export interface OrderListPageRequest extends ListPageRequest {
  /** SALES_ORDER, PURCHASE_ORDER or SERVICE_REQUEST; omitted means all. */
  orderType?: string;
}

export interface PaymentListPageRequest extends ListPageRequest {
  /** RECEIPT or PAYMENT. */
  direction: string;
}

/** A normalized page filter as the repositories receive it. */
export interface PageFilter {
  /** Lower-cased, trimmed search text; null when there is none. */
  search: string | null;
  status: string | null;
  offset: number;
  limit: number;
}

/** One page of headers from a repository plus the total matching count. */
export interface HeaderPage<T> {
  rows: T[];
  total: number;
}

/** Clamp and normalize raw paging inputs (already type-checked at the IPC boundary). */
export function toPageFilter(input: ListPageRequest): PageFilter {
  const search = (input.search ?? '').trim().slice(0, MAX_SEARCH_LENGTH).toLowerCase();
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(input.limit ?? DEFAULT_PAGE_SIZE)));
  return { search: search === '' ? null : search, status: input.status || null, offset, limit };
}

export interface ListPage<T> {
  rows: T[];
  /** Rows matching the filters across all pages. */
  total: number;
  offset: number;
  limit: number;
}
