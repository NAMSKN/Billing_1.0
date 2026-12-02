import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { errorMessage } from './api';

export interface AsyncData<T> {
  data: T | undefined;
  /** User-facing message for the last failed load, else null. */
  error: string | null;
  /** True until the first load finishes, and while a reload is running. */
  loading: boolean;
  /** Load again with the current inputs. */
  reload: () => Promise<void>;
}

/**
 * Shared data-loading hook for screens.
 *
 * - Runs `load` on mount and whenever `deps` change.
 * - Only the latest request may update state: a slow earlier response (e.g.
 *   from a previous search term) can never overwrite a newer one.
 * - Nothing is set after the component unmounts.
 * - Failures become a user-facing `error` instead of an unhandled rejection.
 *
 * `load` may change every render; the latest one is always used, so callers
 * don't need useCallback. Pass the values it reads in `deps`.
 */
export function useAsyncData<T>(
  load: () => Promise<T>,
  deps: DependencyList,
  fallbackError = 'Data could not be loaded.',
): AsyncData<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRef = useRef(load);
  loadRef.current = load;
  const fallbackRef = useRef(fallbackError);
  fallbackRef.current = fallbackError;
  const requestId = useRef(0);
  const mounted = useRef(true);

  const run = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await loadRef.current();
      if (!mounted.current || id !== requestId.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (!mounted.current || id !== requestId.current) return;
      setError(errorMessage(err, fallbackRef.current));
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    void run();
    // `deps` is the caller's list of inputs; `run` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload: run };
}
