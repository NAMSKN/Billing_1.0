import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { connectMemory } from './connection';
import { CostCentreRepository, DuplicateCostCentreError } from './costCentreRepository';
import { parseCostCentreInput } from '@shared/domain/costCentres';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const CREATED = '2026-08-01T10:00:00.000Z';

let db: Database.Database;
let repo: CostCentreRepository;

beforeEach(() => {
  db = connectMemory();
  repo = new CostCentreRepository(db);
});
afterEach(() => db.close());

describe('cost centre persistence (migration 13 schema)', () => {
  it('saves, lists and renames a cost centre', () => {
    repo.save({ id: ID_A, name: 'VMC 850', code: 'VMC1', created_at: CREATED });
    expect(repo.listAll()).toEqual([
      { id: ID_A, name: 'VMC 850', code: 'VMC1', is_archived: 0, created_at: CREATED },
    ]);
    repo.save({ id: ID_A, name: 'VMC 850 (Bay 2)', code: 'VMC1', created_at: CREATED });
    expect(repo.listAll()[0].name).toBe('VMC 850 (Bay 2)');
  });

  it('archives a cost centre', () => {
    repo.save({ id: ID_A, name: 'Lathe-02', code: 'LAT02', created_at: CREATED });
    expect(repo.archive(ID_A)).toBe(true);
    expect(repo.listAll()[0].is_archived).toBe(1);
    expect(repo.archive(ID_B)).toBe(false);
  });

  it('rejects a second active centre with the same name, but allows it once archived', () => {
    repo.save({ id: ID_A, name: 'Gun Drilling', code: 'GUND', created_at: CREATED });
    expect(() =>
      repo.save({ id: ID_B, name: 'Gun Drilling', code: 'GUN2', created_at: CREATED }),
    ).toThrow(DuplicateCostCentreError);
    repo.archive(ID_A);
    repo.save({ id: ID_B, name: 'Gun Drilling', code: 'GUN2', created_at: CREATED });
    expect(repo.listAll()).toHaveLength(2);
  });

  it('rejects a malformed id at the repository boundary', () => {
    expect(() =>
      repo.save({ id: 'not-a-uuid', name: 'X', code: 'X', created_at: CREATED }),
    ).toThrow(/invalid UUID/);
  });
});

describe('parseCostCentreInput', () => {
  it('accepts a valid request and defaults the code from the name', () => {
    expect(
      parseCostCentreInput({
        id: ID_A.toUpperCase(),
        name: '  vmc 850 ',
        code: '',
        created_at: CREATED,
      }),
    ).toEqual({
      ok: true,
      value: { id: ID_A, name: 'vmc 850', code: 'VMC8', created_at: CREATED },
    });
  });

  it('rejects missing name, bad id, long code and bad date', () => {
    const base = { id: ID_A, name: 'VMC', code: 'V', created_at: CREATED };
    expect(parseCostCentreInput({ ...base, name: ' ' }).ok).toBe(false);
    expect(parseCostCentreInput({ ...base, id: 'x' }).ok).toBe(false);
    expect(parseCostCentreInput({ ...base, code: 'ABCDEFGHIJKLM' }).ok).toBe(false);
    expect(parseCostCentreInput({ ...base, created_at: 'yesterday' }).ok).toBe(false);
    expect(parseCostCentreInput(null).ok).toBe(false);
  });
});
