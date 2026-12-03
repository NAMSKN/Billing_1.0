import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type DependencyList,
} from 'react';
import { errorMessage } from './api';

export interface AsyncData<T> {
  data: T | undefined;
  /** User-facing message for the last failed load, else null. */
  error: string | null;
  /** True until the first load finishes, and while a reload is running. */
  loading: boolean;
  /** Load again with the current inputs; resolves when that load has finished. */
  reload: () => Promise<void>;
}

interface Settled<T> {
  /** The inputs (plus reload count) this result was loaded for. */
  key: readonly unknown[];
  data: T | undefined;
  error: string | null;
}

function sameKey(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/**
 * Shared data-loading hook for screens.
 *
 * - Runs `load` on mount and whenever `deps` change.
 * - Only the latest request may update state: a slow earlier response (e.g.
 *   from a previous search term) is ignored, and nothing is set after unmount.
 * - Failures become a user-facing `error`; the last good `data` is kept.
 * - `loading` is derived (the stored result is for older inputs), so no state
 *   is set synchronously inside the effect.
 *
 * `load` may change every render; the latest one is always used, so callers
 * don't need useCallback. Pass the values it reads in `deps`.
 */
export function useAsyncData<T>(
  load: () => Promise<T>,
  deps: DependencyList,
  fallbackError = 'Data could not be loaded.',
): AsyncData<T> {
  const [reloads, setReloads] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const waiters = useRef<(() => void)[]>([]);

  const key = [...deps, reloads];
  const runLoad = useEffectEvent(() => load());
  const toMessage = useEffectEvent((err: unknown) => errorMessage(err, fallbackError));

  useEffect(() => {
    let cancelled = false;
    const forKey = key;
    const finish = (next: (prev: Settled<T> | null) => Settled<T>) => {
      if (cancelled) return;
      setSettled(next);
      const done = waiters.current.splice(0);
      done.forEach((resolve) => resolve());
    };
    runLoad().then(
      (data) => finish(() => ({ key: forKey, data, error: null })),
      (err: unknown) => {
        // Resolve the message here: state updaters run during render, where an
        // effect event may not be called.
        const error = toMessage(err);
        finish((prev) => ({ key: forKey, data: prev?.data, error }));
      },
    );
    return () => {
      cancelled = true;
    };
    // `key` is the caller's dependency list plus the reload count; the hook
    // cannot list the caller's values statically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, key);

  const reload = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiters.current.push(resolve);
        setReloads((n) => n + 1);
      }),
    [],
  );

  const current = settled !== null && sameKey(settled.key, key);
  return {
    data: settled?.data,
    // Like the data, the last error stays visible until the next load settles.
    error: settled?.error ?? null,
    loading: !current,
    reload,
  };
}
