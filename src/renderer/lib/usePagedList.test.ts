import { renderHook, waitFor, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ListPage } from '@shared/listPage';
import { usePagedList } from './usePagedList';

/** A fake server holding `total` rows named r0, r1, ... */
function server(totalRef: { total: number }) {
  return vi.fn((offset: number, limit: number): Promise<ListPage<string>> => {
    const rows: string[] = [];
    for (let i = offset; i < Math.min(offset + limit, totalRef.total); i++) rows.push(`r${i}`);
    return Promise.resolve({ rows, total: totalRef.total, offset, limit });
  });
}

describe('usePagedList', () => {
  it('loads the first page with the total', async () => {
    const fetchPage = server({ total: 25 });
    const { result } = renderHook(() => usePagedList(fetchPage, [], 'failed', 10));
    await waitFor(() => expect(result.current.rows).toHaveLength(10));
    expect(result.current.total).toBe(25);
    expect(fetchPage).toHaveBeenLastCalledWith(0, 10);
  });

  it('fetches the page for a new offset', async () => {
    const fetchPage = server({ total: 25 });
    const { result } = renderHook(() => usePagedList(fetchPage, [], 'failed', 10));
    await waitFor(() => expect(result.current.rows).toHaveLength(10));
    act(() => result.current.setOffset(20));
    await waitFor(() => expect(result.current.rows).toEqual(['r20', 'r21', 'r22', 'r23', 'r24']));
  });

  it('goes back to the first page when a filter changes', async () => {
    const fetchPage = server({ total: 25 });
    const { result, rerender } = renderHook(
      ({ status }: { status: string }) => usePagedList(fetchPage, [status], 'failed', 10),
      { initialProps: { status: 'ALL' } },
    );
    await waitFor(() => expect(result.current.rows).toHaveLength(10));
    act(() => result.current.setOffset(10));
    await waitFor(() => expect(result.current.offset).toBe(10));

    rerender({ status: 'DRAFT' });
    expect(result.current.offset).toBe(0);
    await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(0, 10));
  });

  it('steps back to the last page with rows when the current page empties', async () => {
    const data = { total: 21 };
    const fetchPage = server(data);
    const { result } = renderHook(() => usePagedList(fetchPage, [], 'failed', 10));
    await waitFor(() => expect(result.current.rows).toHaveLength(10));
    act(() => result.current.setOffset(20));
    await waitFor(() => expect(result.current.rows).toEqual(['r20']));

    // The only row on page 3 is deleted elsewhere, then the list reloads.
    data.total = 20;
    act(() => {
      void result.current.reload();
    });
    await waitFor(() => expect(result.current.offset).toBe(10));
    await waitFor(() => expect(result.current.rows).toHaveLength(10));
  });
});
