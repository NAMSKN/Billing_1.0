import type Database from 'better-sqlite3';
import type { HeaderPage, PageFilter } from '@shared/listPage';

export interface PageSql {
  /** Columns to select, e.g. "i.*, x AS resolved_party_name". */
  select: string;
  /** FROM clause body with any joins, e.g. "invoices i LEFT JOIN ...". */
  from: string;
  /** AND-ed conditions; each may use the named parameters in `params`. */
  where: string[];
  params: Record<string, unknown>;
  orderBy: string;
}

/**
 * Runs one page and the matching total count with the same filters.
 * All values are bound as parameters; only fixed SQL fragments written in the
 * repositories are concatenated here.
 */
export function runPage<Row>(
  db: Database.Database,
  sql: PageSql,
  filter: PageFilter,
): HeaderPage<Row> {
  const where = sql.where.length > 0 ? `WHERE ${sql.where.join(' AND ')}` : '';
  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM ${sql.from} ${where}`).get(sql.params) as { n: number }
  ).n;
  const rows = db
    .prepare(
      `SELECT ${sql.select} FROM ${sql.from} ${where} ORDER BY ${sql.orderBy} LIMIT @limit OFFSET @offset`,
    )
    .all({ ...sql.params, limit: filter.limit, offset: filter.offset }) as Row[];
  return { rows, total };
}

/**
 * Adds the shared status and search conditions. The search matches when the
 * number column or the name expression contains the text. `lower()` folds ASCII
 * letters only, which covers document numbers and most party names.
 */
export function addCommonFilters(
  sql: PageSql,
  filter: PageFilter,
  columns: { status: string; number: string; name: string },
): PageSql {
  const where = [...sql.where];
  const params = { ...sql.params };
  if (filter.status) {
    where.push(`${columns.status} = @status`);
    params.status = filter.status;
  }
  if (filter.search) {
    where.push(
      `(instr(lower(coalesce(${columns.number}, '')), @search) > 0 OR instr(lower(${columns.name}), @search) > 0)`,
    );
    params.search = filter.search;
  }
  return { ...sql, where, params };
}
