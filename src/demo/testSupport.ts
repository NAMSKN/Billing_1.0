import type { IpcResult } from '@shared/ipc';
import { fixedClock, seededIdGenerator } from './ids';
import { buildDemoApi, type DemoApi } from './mockApi';

/** A fixed "today" so tests never depend on the wall clock. */
export const TEST_NOW = '2026-06-15T10:00:00.000Z';
export const TEST_TODAY = '2026-06-15';

export function testDemo(options: { withSeedData?: boolean } = {}): DemoApi {
  return buildDemoApi({
    clock: fixedClock(TEST_NOW),
    ids: seededIdGenerator(777),
    withSeedData: options.withSeedData,
  });
}

/** Unwraps a successful result; a failure throws with the error code and message. */
export async function data<T>(result: Promise<IpcResult<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

/** The error of a failed result; a success throws. */
export async function failure<T>(result: Promise<IpcResult<T>>) {
  const r = await result;
  if (r.ok) throw new Error('expected a failed result');
  return r.error;
}
