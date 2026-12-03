import type Database from 'better-sqlite3';
import { toCanonicalUuid } from './mappers';

/**
 * Row shape of the `cost_centres` table (migration 13): id, name, code,
 * is_archived, created_at. There is no description column.
 */
export interface CostCentreRow {
  id: string;
  name: string;
  code: string;
  is_archived: number; // 1 or 0
  created_at: string;
}

/** Thrown when an active cost centre with the same name already exists. */
export class DuplicateCostCentreError extends Error {
  constructor(name: string) {
    super(`A cost centre named '${name}' already exists.`);
    this.name = 'DuplicateCostCentreError';
  }
}

export class CostCentreRepository {
  constructor(private readonly db: Database.Database) {}

  /** Insert or rename. Archive state is changed only through archive(). */
  save(row: Pick<CostCentreRow, 'id' | 'name' | 'code' | 'created_at'>): void {
    const stmt = this.db.prepare(
      `INSERT INTO cost_centres (id, name, code, is_archived, created_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         code = excluded.code`,
    );
    try {
      stmt.run(toCanonicalUuid(row.id), row.name, row.code, row.created_at);
    } catch (err) {
      // ux_cost_centres_name: one active centre per name.
      if (
        err instanceof Error &&
        /UNIQUE constraint failed: cost_centres\.name/.test(err.message)
      ) {
        throw new DuplicateCostCentreError(row.name);
      }
      throw err;
    }
  }

  listAll(): CostCentreRow[] {
    const stmt = this.db.prepare('SELECT * FROM cost_centres ORDER BY name ASC');
    return stmt.all() as CostCentreRow[];
  }

  archive(id: string): boolean {
    const stmt = this.db.prepare('UPDATE cost_centres SET is_archived = 1 WHERE id = ?');
    return stmt.run(toCanonicalUuid(id)).changes > 0;
  }
}
