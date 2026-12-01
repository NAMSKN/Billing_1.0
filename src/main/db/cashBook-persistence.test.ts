import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { connectMemory } from './connection';
import { CashBookRepository } from './cashBookRepository';
import { parseCashEntryInput } from '@shared/domain/cashBook';

const ID = '33333333-3333-4333-8333-333333333333';
const CREATED = '2026-08-01T10:00:00.000Z';

function request(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ID,
    type: 'out',
    amount_paise: 45050,
    entry_date: '2026-08-01',
    name: ' Ravi ',
    note: 'Diesel for delivery',
    category: 'Transport',
    created_at: CREATED,
    ...over,
  };
}

let db: Database.Database;
let repo: CashBookRepository;

beforeEach(() => {
  db = connectMemory();
  repo = new CashBookRepository(db);
});
afterEach(() => db.close());

describe('parseCashEntryInput', () => {
  it('accepts a valid entry, trimming text and keeping integer paise', () => {
    const r = parseCashEntryInput(request());
    expect(r).toEqual({
      ok: true,
      value: {
        id: ID,
        type: 'out',
        amount_paise: 45050,
        entry_date: '2026-08-01',
        name: 'Ravi',
        note: 'Diesel for delivery',
        category: 'Transport',
        created_at: CREATED,
      },
    });
  });

  it.each([
    ['bad id', { id: 'x' }],
    ['bad type', { type: 'refund' }],
    ['zero amount', { amount_paise: 0 }],
    ['negative amount', { amount_paise: -100 }],
    ['fractional paise', { amount_paise: 100.5 }],
    ['amount as string', { amount_paise: '100' }],
    ['amount over Rs 1 crore', { amount_paise: 1_000_000_001 }],
    ['impossible date', { entry_date: '2026-02-30' }],
    ['unknown category', { category: 'Bribes' }],
    ['long note', { note: 'x'.repeat(201) }],
    ['bad created date', { created_at: 'today' }],
  ])('rejects %s', (_label, over) => {
    expect(parseCashEntryInput(request(over)).ok).toBe(false);
  });

  it('rejects a non-object payload', () => {
    expect(parseCashEntryInput(null).ok).toBe(false);
  });
});

describe('cash book persistence', () => {
  it('saves, updates, lists and deletes an entry with exact paise', () => {
    const input = parseCashEntryInput(request());
    if (!input.ok) throw new Error(input.error);
    repo.save(input.value);
    repo.save({ ...input.value, amount_paise: 45051 });
    expect(repo.listAll()).toEqual([{ ...input.value, amount_paise: 45051 }]);
    expect(repo.delete(ID)).toBe(true);
    expect(repo.listAll()).toEqual([]);
  });

  it('rejects malformed ids at the repository boundary', () => {
    expect(() => repo.delete('1 OR 1=1')).toThrow(/invalid UUID/);
  });
});
