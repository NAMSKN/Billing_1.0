import { describe, expect, it } from 'vitest';
import { cellText } from './excelCell';

describe('cellText', () => {
  it('trims strings', () => {
    expect(cellText('  DI-TECH  ')).toBe('DI-TECH');
  });

  it('prints numbers and booleans as written', () => {
    expect(cellText(12.5)).toBe('12.5');
    expect(cellText(0)).toBe('0');
    expect(cellText(true)).toBe('true');
  });

  it('treats empty and object values as an empty cell', () => {
    expect(cellText(null)).toBe('');
    expect(cellText(undefined)).toBe('');
    expect(cellText({ a: 1 })).toBe('');
    expect(cellText(['x'])).toBe('');
  });
});
