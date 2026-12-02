import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, toPageFilter } from './listPage';

describe('toPageFilter', () => {
  it('applies defaults', () => {
    expect(toPageFilter({})).toEqual({
      search: null,
      status: null,
      offset: 0,
      limit: DEFAULT_PAGE_SIZE,
    });
  });

  it('trims and lower-cases the search; blank means none', () => {
    expect(toPageFilter({ search: '  DI-Tech ' }).search).toBe('di-tech');
    expect(toPageFilter({ search: '   ' }).search).toBeNull();
    expect(toPageFilter({ search: 'x'.repeat(500) }).search).toHaveLength(MAX_SEARCH_LENGTH);
  });

  it('treats an empty status as all statuses', () => {
    expect(toPageFilter({ status: '' }).status).toBeNull();
    expect(toPageFilter({ status: 'DRAFT' }).status).toBe('DRAFT');
  });

  it('clamps offset and limit', () => {
    expect(toPageFilter({ offset: -5 }).offset).toBe(0);
    expect(toPageFilter({ offset: 7.9 }).offset).toBe(7);
    expect(toPageFilter({ limit: 0 }).limit).toBe(1);
    expect(toPageFilter({ limit: 10_000 }).limit).toBe(MAX_PAGE_SIZE);
  });
});
