import { describe, expect, it } from 'vitest';
import { toCsvLine } from './download';

describe('toCsvLine', () => {
  it('quotes every cell and separates them with commas', () => {
    expect(toCsvLine(['SE/26-27/043', 12280, true])).toBe('"SE/26-27/043","12280","true"');
  });

  it('doubles embedded quotes so a cell cannot break out of its field', () => {
    expect(toCsvLine(['Mould "A" & Sons'])).toBe('"Mould ""A"" & Sons"');
  });

  it('writes null and undefined as empty cells', () => {
    expect(toCsvLine([null, undefined, 'x'])).toBe('"","","x"');
  });

  it('keeps commas and line breaks inside the quoted cell', () => {
    expect(toCsvLine(['a,b', 'c\nd'])).toBe('"a,b","c\nd"');
  });
});
