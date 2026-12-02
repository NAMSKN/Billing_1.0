import type { IpcResult, IpcError } from '@shared/ipc';

/**
 * Thin wrapper that unwraps the IpcResult envelope from window.api calls,
 * throwing a typed ApiError on failure so screens can use async/await and
 * try/catch naturally. Field-level issues (validation) are preserved.
 */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly issues?: IpcError['issues'],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * User-facing text for a caught error. ApiError messages come from the main
 * process envelope; anything else gets the fallback so raw internals are not shown.
 */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.message ? err.message : fallback;
}

/**
 * Returns the data of a successful result. The data type comes from the
 * channel's IpcContract entry via window.api; an explicit `unwrap<T>` is only
 * accepted when T is compatible with that type.
 */
export async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise;
  if (result.ok) return result.data;
  throw new ApiError(result.error.code, result.error.message, result.error.issues);
}

/**
 * Like unwrap, for `get` channels that answer null when the record does not
 * exist (e.g. deleted meanwhile): null becomes a NOT_FOUND ApiError.
 */
export async function unwrapFound<T>(
  promise: Promise<IpcResult<T | null>>,
  what: string,
): Promise<T> {
  const data = await unwrap(promise);
  if (data === null) throw new ApiError('NOT_FOUND', `${what} was not found.`);
  return data;
}
