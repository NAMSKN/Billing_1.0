import { describe, it, expect } from 'vitest';
import { checkAllocations, sumAmounts } from './allocationCheck';

const outstanding = new Map([
  ['a', '14490.00'],
  ['b', '9832.00'],
]);

describe('checkAllocations', () => {
  it('allows allocating exactly the voucher amount, with exact sums', () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floats.
    const r = checkAllocations('0.30', { a: '0.1', b: '0.2' }, outstanding);
    expect(r).toEqual({
      enteredTotal: '0.30',
      overBy: '0.00',
      overAllocated: false,
      lineExceeded: false,
      invalidLine: false,
      canSave: true,
    });
  });

  it('flags allocating more than the voucher, by the exact amount', () => {
    const r = checkAllocations('20000.00', { a: '14490.00', b: '5510.01' }, outstanding);
    expect(r.overAllocated).toBe(true);
    expect(r.overBy).toBe('0.01');
    expect(r.canSave).toBe(false);
  });

  it('flags a line above its outstanding balance', () => {
    const r = checkAllocations('20000.00', { b: '9832.01' }, outstanding);
    expect(r.lineExceeded).toBe(true);
    expect(r.canSave).toBe(false);
  });

  it('flags negative or non-numeric lines and ignores blanks', () => {
    expect(checkAllocations('100', { a: '-1' }, outstanding).invalidLine).toBe(true);
    expect(checkAllocations('100', { a: '12abc' }, outstanding).invalidLine).toBe(true);
    expect(checkAllocations('100', { a: '' }, outstanding)).toMatchObject({
      enteredTotal: '0.00',
      canSave: true,
    });
  });
});

describe('sumAmounts', () => {
  it('sums decimal strings exactly', () => {
    expect(sumAmounts(['0.10', '0.20', '1105.20'])).toBe('1105.50');
    expect(sumAmounts([])).toBe('0.00');
  });
});
