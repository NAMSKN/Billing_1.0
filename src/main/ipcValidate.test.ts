import { describe, expect, it } from 'vitest';
import {
  GENERIC_ERROR_MESSAGE,
  IpcValidationError,
  bool,
  dateText,
  decimalText,
  finiteNumber,
  id,
  list,
  oneOf,
  optionalBool,
  optionalDateText,
  optionalId,
  optionalInteger,
  optionalOneOf,
  optionalRecord,
  optionalText,
  publicErrorMessage,
  quantity,
  record,
  requiredText,
  text,
} from './ipcValidate';

function rejects(fn: () => unknown, message?: RegExp): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(IpcValidationError);
  expect((caught as IpcValidationError).code).toBe('VALIDATION');
  if (message) expect((caught as Error).message).toMatch(message);
}

describe('record', () => {
  it('accepts plain objects', () => {
    expect(record({ a: 1 })).toEqual({ a: 1 });
  });
  it('rejects null, arrays, strings and undefined', () => {
    for (const v of [null, [], 'x', undefined, 3]) rejects(() => record(v, 'Invoice'), /Invoice/);
  });
  it('optionalRecord treats a missing payload as empty', () => {
    expect(optionalRecord(undefined)).toEqual({});
    expect(optionalRecord(null)).toEqual({});
    rejects(() => optionalRecord('x'));
  });
});

describe('id', () => {
  it('accepts UUIDs and app-made ids', () => {
    expect(id('3f2b1c4e-8a9d-4b7e-9c1a-2d3e4f5a6b7c', 'Id')).toBe(
      '3f2b1c4e-8a9d-4b7e-9c1a-2d3e4f5a6b7c',
    );
    expect(id('mfg_1700000000000', 'Id')).toBe('mfg_1700000000000');
  });
  it('rejects empty, non-strings, odd characters and very long values', () => {
    for (const v of ['', 5, null, undefined, '../etc', 'a b', "1' OR '1", 'x'.repeat(129)]) {
      rejects(() => id(v, 'Invoice id'), /Invoice id is invalid/);
    }
  });
  it('optionalId maps missing values to null', () => {
    expect(optionalId(undefined, 'Id')).toBeNull();
    expect(optionalId(null, 'Id')).toBeNull();
    expect(optionalId('', 'Id')).toBeNull();
    expect(optionalId('abc', 'Id')).toBe('abc');
    rejects(() => optionalId(7, 'Id'));
  });
});

describe('text', () => {
  it('accepts strings within the limit', () => {
    expect(text('hello', 'Note', 5)).toBe('hello');
    expect(text('', 'Note')).toBe('');
  });
  it('rejects non-strings and over-long strings', () => {
    rejects(() => text(1, 'Note'));
    rejects(() => text('abcdef', 'Note', 5), /too long/);
  });
  it('optionalText passes undefined through', () => {
    expect(optionalText(undefined, 'Note')).toBeUndefined();
    expect(optionalText(null, 'Note')).toBeUndefined();
  });
  it('requiredText rejects blank strings', () => {
    expect(requiredText('Damaged', 'Reason')).toBe('Damaged');
    rejects(() => requiredText('   ', 'Reason'), /Reason is required/);
  });
});

describe('dateText', () => {
  it('accepts calendar dates and ISO timestamps', () => {
    expect(dateText('2026-11-30', 'Date')).toBe('2026-11-30');
    expect(dateText('2026-11-30T10:00:00.000Z', 'Date')).toBe('2026-11-30T10:00:00.000Z');
  });
  it('rejects junk', () => {
    for (const v of ['', 'tomorrow', 20261130, null, 'x'.repeat(41)]) {
      rejects(() => dateText(v, 'Invoice date'), /not a valid date/);
    }
  });
  it('optionalDateText treats empty as none', () => {
    expect(optionalDateText('', 'From')).toBeUndefined();
    expect(optionalDateText(undefined, 'From')).toBeUndefined();
    rejects(() => optionalDateText('nope', 'From'));
  });
});

describe('oneOf', () => {
  const statuses = ['UNPAID', 'PARTIAL', 'PAID'] as const;
  it('accepts listed values only', () => {
    expect(oneOf('PAID', statuses, 'Status')).toBe('PAID');
    rejects(() => oneOf('paid', statuses, 'Status'));
    rejects(() => oneOf(undefined, statuses, 'Status'));
  });
  it('optionalOneOf passes missing values through', () => {
    expect(optionalOneOf(undefined, statuses, 'Status')).toBeUndefined();
    rejects(() => optionalOneOf('X', statuses, 'Status'));
  });
});

describe('bool', () => {
  it('accepts booleans only', () => {
    expect(bool(true, 'Flag')).toBe(true);
    rejects(() => bool('true', 'Flag'));
    rejects(() => bool(1, 'Flag'));
  });
  it('optionalBool falls back when missing', () => {
    expect(optionalBool(undefined, 'Flag')).toBe(false);
    expect(optionalBool(null, 'Flag', true)).toBe(true);
    rejects(() => optionalBool('yes', 'Flag'));
  });
});

describe('list', () => {
  it('accepts arrays within the limit', () => {
    expect(list([1, 2], 'Lines', 2)).toEqual([1, 2]);
  });
  it('rejects non-arrays and over-long arrays', () => {
    rejects(() => list({}, 'Lines'));
    rejects(() => list([1, 2, 3], 'Lines', 2), /too many/);
  });
});

describe('decimalText and quantities', () => {
  it('accepts plain decimal strings without converting them', () => {
    expect(decimalText('12.50', 'Qty')).toBe('12.50');
    expect(decimalText('-3', 'Qty')).toBe('-3');
    expect(decimalText(' 7 ', 'Qty')).toBe('7');
  });
  it('maps empty to the given default', () => {
    expect(decimalText('', 'Qty', '0')).toBe('0');
    rejects(() => decimalText('', 'Qty'));
  });
  it('rejects floats as numbers, exponents and junk', () => {
    for (const v of [1.5, '1e3', 'abc', '1.2.3', null, '1.1234567']) {
      rejects(() => decimalText(v, 'Qty'), /must be a number/);
    }
  });
  it('finiteNumber rejects NaN and Infinity', () => {
    expect(finiteNumber(2, 'Qty')).toBe(2);
    rejects(() => finiteNumber(Number.NaN, 'Qty'));
    rejects(() => finiteNumber(Number.POSITIVE_INFINITY, 'Qty'));
    rejects(() => finiteNumber('2', 'Qty'));
  });
  it('quantity accepts a finite number or a decimal string', () => {
    expect(quantity(2.5, 'Qty')).toBe(2.5);
    expect(quantity('2.5', 'Qty')).toBe('2.5');
    rejects(() => quantity('two', 'Qty'));
  });
});

describe('optionalInteger', () => {
  it('accepts whole numbers in range and passes missing values through', () => {
    expect(optionalInteger(50, 'Page size', 1, 200)).toBe(50);
    expect(optionalInteger(undefined, 'Page size', 1, 200)).toBeUndefined();
    expect(optionalInteger(null, 'Page size', 1, 200)).toBeUndefined();
  });
  it('rejects fractions, out-of-range values and strings', () => {
    for (const value of [1.5, 0, 201, '50', Number.NaN]) {
      rejects(() => optionalInteger(value, 'Page size', 1, 200), /whole number/);
    }
  });
});

describe('publicErrorMessage', () => {
  it('passes messages written for users', () => {
    expect(publicErrorMessage(new Error('invoice not found'))).toBe('invoice not found');
    class DomainError extends Error {}
    expect(publicErrorMessage(new DomainError('Party is archived'))).toBe('Party is archived');
  });
  it('hides JavaScript runtime errors', () => {
    expect(
      publicErrorMessage(new TypeError("Cannot read properties of undefined (reading 'x')")),
    ).toBe(GENERIC_ERROR_MESSAGE);
    expect(publicErrorMessage(new RangeError('Invalid time value'))).toBe(GENERIC_ERROR_MESSAGE);
  });
  it('hides SQLite and Node system errors', () => {
    const sqlite = Object.assign(new Error('UNIQUE constraint failed: invoices.invoice_number'), {
      code: 'SQLITE_CONSTRAINT_UNIQUE',
    });
    sqlite.name = 'SqliteError';
    expect(publicErrorMessage(sqlite)).toBe(GENERIC_ERROR_MESSAGE);
    const fsError = Object.assign(new Error("ENOENT: no such file, open 'C:\\Users\\x'"), {
      code: 'ENOENT',
    });
    expect(publicErrorMessage(fsError)).toBe(GENERIC_ERROR_MESSAGE);
  });
  it('hides non-Error throws and empty messages', () => {
    expect(publicErrorMessage('boom')).toBe(GENERIC_ERROR_MESSAGE);
    expect(publicErrorMessage(new Error(''))).toBe(GENERIC_ERROR_MESSAGE);
  });
});
