/**
 * Text of a spreadsheet cell value, trimmed. SheetJS cell values are strings,
 * numbers, booleans or Dates; anything else (null, undefined, objects) is
 * treated as an empty cell rather than printed as "[object Object]".
 */
export function cellText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value).trim();
  }
  if (value instanceof Date) return String(value).trim();
  return '';
}
