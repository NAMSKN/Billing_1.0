/**
 * Small, dependency-free checks for IPC payloads. The renderer is treated as
 * untrusted input: every handler checks the shape of what it receives before
 * calling a service, and a failed check becomes a VALIDATION error with a
 * plain message instead of a TypeError deep inside a service.
 *
 * Full DTOs (invoice, challan, order, party, product, company, customer) are
 * only checked to be objects here; their field rules live in the DTO mappers
 * and services, which already validate business data.
 */

/** A payload failed a shape check. Reported to the renderer as code VALIDATION. */
export class IpcValidationError extends Error {
  readonly code = 'VALIDATION';
}

function fail(message: string): never {
  throw new IpcValidationError(message);
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const DECIMAL_PATTERN = /^-?\d{1,15}(\.\d{1,6})?$/;

/** The payload must be a plain object; returns it as a record. */
export function record(value: unknown, what = 'Request'): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${what} is invalid.`);
  }
  return value as Record<string, unknown>;
}

/** Like record(), but a missing payload (undefined or null) becomes an empty object. */
export function optionalRecord(value: unknown, what = 'Request'): Record<string, unknown> {
  return value === undefined || value === null ? {} : record(value, what);
}

/** An entity id or token: letters, digits, '-' and '_', at most 128 characters. */
export function id(value: unknown, what: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) fail(`${what} is invalid.`);
  return value;
}

/** An optional id: undefined, null and '' all mean "none". */
export function optionalId(value: unknown, what: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  return id(value, what);
}

/** A string of at most `max` characters. */
export function text(value: unknown, what: string, max = 1000): string {
  if (typeof value !== 'string') fail(`${what} is invalid.`);
  if (value.length > max) fail(`${what} is too long (at most ${max} characters).`);
  return value;
}

/** An optional string: undefined and null become undefined. */
export function optionalText(value: unknown, what: string, max = 1000): string | undefined {
  if (value === undefined || value === null) return undefined;
  return text(value, what, max);
}

/** A non-empty, non-blank string of at most `max` characters. */
export function requiredText(value: unknown, what: string, max = 1000): string {
  const s = text(value, what, max);
  if (s.trim() === '') fail(`${what} is required.`);
  return s;
}

/** A date string that JavaScript can parse (e.g. 2026-11-30 or a full ISO timestamp). */
export function dateText(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length > 40 || Number.isNaN(Date.parse(value))) {
    fail(`${what} is not a valid date.`);
  }
  return value;
}

/** An optional date string: undefined, null and '' all mean "none". */
export function optionalDateText(value: unknown, what: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return dateText(value, what);
}

/** One of a fixed set of string values. */
export function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    fail(`${what} is invalid.`);
  }
  return value as T;
}

/** An optional value from a fixed set: undefined and null become undefined. */
export function optionalOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  what: string,
): T | undefined {
  if (value === undefined || value === null) return undefined;
  return oneOf(value, allowed, what);
}

/** A boolean. */
export function bool(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') fail(`${what} must be on or off.`);
  return value;
}

/** An optional boolean: undefined and null become `fallback`. */
export function optionalBool(value: unknown, what: string, fallback = false): boolean {
  if (value === undefined || value === null) return fallback;
  return bool(value, what);
}

/** An array of at most `max` items. */
export function list(value: unknown, what: string, max = 10_000): unknown[] {
  if (!Array.isArray(value)) fail(`${what} is invalid.`);
  if (value.length > max) fail(`${what} has too many entries (at most ${max}).`);
  return value;
}

/**
 * A plain decimal string such as "12.5" or "-3". Empty means `emptyAs` when
 * given, otherwise it is rejected. Never parsed to a float here.
 */
export function decimalText(value: unknown, what: string, emptyAs?: string): string {
  if (value === '' && emptyAs !== undefined) return emptyAs;
  if (typeof value !== 'string' || !DECIMAL_PATTERN.test(value.trim())) {
    fail(`${what} must be a number.`);
  }
  return value.trim();
}

/** A finite number. */
export function finiteNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${what} must be a number.`);
  return value;
}

/** An optional whole number within [min, max]: undefined and null become undefined. */
export function optionalInteger(
  value: unknown,
  what: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`${what} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

/** A finite number, or a decimal string (BOM quantities arrive as either). */
export function quantity(value: unknown, what: string): string | number {
  if (typeof value === 'number') return finiteNumber(value, what);
  return decimalText(value, what);
}

/** Shown when an internal error's own text should not reach the user. */
export const GENERIC_ERROR_MESSAGE =
  'Something went wrong. The details were saved to the app log.';

const INTERNAL_ERROR_NAMES = new Set([
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'EvalError',
  'URIError',
  'SqliteError',
]);

/**
 * The message to send to the renderer for an unexpected handler error.
 * Messages written for users (plain Error and the app's own error classes)
 * pass through. JavaScript runtime errors, SQLite errors and Node system errors
 * (ENOENT and similar) carry internals such as SQL, file paths or stack
 * details, so they are replaced by a generic message; the full error is logged.
 */
export function publicErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return GENERIC_ERROR_MESSAGE;
  if (INTERNAL_ERROR_NAMES.has(err.name) || INTERNAL_ERROR_NAMES.has(err.constructor.name)) {
    return GENERIC_ERROR_MESSAGE;
  }
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && (/^E[A-Z]+$/.test(code) || code.startsWith('SQLITE_'))) {
    return GENERIC_ERROR_MESSAGE;
  }
  return err.message || GENERIC_ERROR_MESSAGE;
}
