import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { useAsyncData } from './useAsyncData';

/** A promise the test resolves or rejects by hand, to control ordering. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useAsyncData', () => {
  it('loads on mount and reports loading until it settles', async () => {
    const d = deferred<string[]>();
    const { result } = renderHook(() => useAsyncData(() => d.promise, []));
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeUndefined();

    await act(async () => d.resolve(['A', 'B']));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual(['A', 'B']);
    expect(result.current.error).toBeNull();
  });

  it('ignores a slow earlier response once the inputs changed', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const calls = { n: 0 };
    const { result, rerender } = renderHook(
      ({ search }: { search: string }) =>
        useAsyncData(() => (++calls.n === 1 ? first.promise : second.promise), [search]),
      { initialProps: { search: 'di' } },
    );

    rerender({ search: 'di-tech' });
    await act(async () => second.resolve('newer'));
    expect(result.current.data).toBe('newer');

    // The first request finishes last; it must not overwrite the newer result.
    await act(async () => first.resolve('older'));
    expect(result.current.data).toBe('newer');
    expect(result.current.loading).toBe(false);
  });

  it('turns a failure into a user-facing message and keeps the last data', async () => {
    let fail = false;
    const { result } = renderHook(() =>
      useAsyncData(
        () =>
          fail
            ? Promise.reject(new ApiError('HANDLER_ERROR', 'Database is busy'))
            : Promise.resolve(1),
        [],
        'Could not load.',
      ),
    );
    await waitFor(() => expect(result.current.data).toBe(1));

    fail = true;
    act(() => {
      void result.current.reload();
    });
    await waitFor(() => expect(result.current.error).toBe('Database is busy'));
    expect(result.current.data).toBe(1);
  });

  it('uses the fallback message for errors not written for users', async () => {
    const { result } = renderHook(() =>
      useAsyncData(() => Promise.reject(new TypeError('x is undefined')), [], 'Could not load.'),
    );
    await waitFor(() => expect(result.current.error).toBe('Could not load.'));
  });

  it('reload runs the latest loader and resolves when it has finished', async () => {
    let value = 'first';
    const { result } = renderHook(() => useAsyncData(() => Promise.resolve(value), []));
    await waitFor(() => expect(result.current.data).toBe('first'));

    value = 'second';
    let finished = false;
    // Not awaited inside act: act holds effects back until its callback settles,
    // and reload's promise settles only after the reload effect has run.
    act(() => {
      void result.current.reload().then(() => {
        finished = true;
      });
    });
    await waitFor(() => expect(finished).toBe(true));
    expect(result.current.data).toBe('second');
    expect(result.current.loading).toBe(false);
  });
});
