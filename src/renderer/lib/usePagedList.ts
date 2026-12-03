import { useEffect, useMemo, useState, type DependencyList } from 'react';
import { DEFAULT_PAGE_SIZE, type ListPage } from '@shared/listPage';
import { useAsyncData } from './useAsyncData';

/** `value`, updated only after it has stopped changing for `delayMs`. */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export interface PagedList<T> {
  rows: T[];
  total: number;
  offset: number;
  limit: number;
  error: string | null;
  loading: boolean;
  setOffset: (offset: number) => void;
  reload: () => Promise<void>;
}

/**
 * One page of a server-side filtered list (see shared/listPage.ts).
 *
 * - Goes back to the first page whenever `filters` change.
 * - If the current page becomes empty (e.g. its last row was deleted), steps
 *   back to the last page that has rows.
 * - Stale responses are ignored (useAsyncData).
 */
export function usePagedList<T>(
  fetchPage: (offset: number, limit: number) => Promise<ListPage<T>>,
  filters: DependencyList,
  fallbackError: string,
  pageSize = DEFAULT_PAGE_SIZE,
): PagedList<T> {
  const [offset, setOffset] = useState(0);
  const filterKey = JSON.stringify(filters);
  const [appliedKey, setAppliedKey] = useState(filterKey);
  if (filterKey !== appliedKey) {
    // Adjusting state during render (React's documented pattern for resetting
    // state when an input changes) avoids loading the old page first.
    setAppliedKey(filterKey);
    setOffset(0);
  }

  const { data, error, loading, reload } = useAsyncData(
    () => fetchPage(offset, pageSize),
    [filterKey, offset, pageSize],
    fallbackError,
  );

  // The settled page for the current offset came back empty while rows still
  // exist (e.g. its last row was deleted): step back to the last page with
  // rows. Adjusted during render; `loading` turns true at once, so this runs once.
  if (!loading && data && data.rows.length === 0 && data.total > 0 && offset > 0) {
    setOffset(Math.floor((data.total - 1) / pageSize) * pageSize);
  }

  const rows = useMemo(() => data?.rows ?? [], [data]);
  return {
    rows,
    total: data?.total ?? 0,
    offset,
    limit: pageSize,
    error,
    loading,
    setOffset,
    reload,
  };
}
