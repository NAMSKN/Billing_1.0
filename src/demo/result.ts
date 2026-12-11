import type { IpcResult, ValidationIssue } from '@shared/ipc';

/** A domain/application failure that becomes an `{ ok: false }` IpcResult. */
export class DemoError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly issues?: ValidationIssue[],
  ) {
    super(message);
    this.name = 'DemoError';
  }
}

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

export function fail(code: string, message: string, issues?: ValidationIssue[]): IpcResult<never> {
  return { ok: false, error: issues ? { code, message, issues } : { code, message } };
}

/** Runs a handler body and always resolves: a thrown error becomes a failed result. */
export async function wrap<T>(body: () => T | Promise<T>): Promise<IpcResult<T>> {
  try {
    return ok(await body());
  } catch (err) {
    if (err instanceof DemoError) return fail(err.code, err.message, err.issues);
    return fail('HANDLER_ERROR', err instanceof Error ? err.message : 'Something went wrong.');
  }
}

/** Blocking validation messages as field-less issues. */
export function blockingIssues(messages: string[]): ValidationIssue[] {
  return messages.map((message) => ({ field: '', message, severity: 'blocking' as const }));
}

/** A feature the demo does not implement (file dialogs, restore, Excel). */
export function unavailable(message: string): Promise<IpcResult<never>> {
  return Promise.resolve(fail('DEMO_UNAVAILABLE', message));
}
