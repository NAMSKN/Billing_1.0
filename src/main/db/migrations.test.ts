import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { applyPending, DatabaseNewerThanAppError, LATEST_SCHEMA_VERSION } from './migrations';

function versions(db: Database.Database): number[] {
  return (
    db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as {
      version: number;
    }[]
  ).map((r) => r.version);
}

describe('applyPending', () => {
  it('brings a new database to the latest schema and is safe to run again', () => {
    const db = new Database(':memory:');
    applyPending(db);
    expect(Math.max(...versions(db))).toBe(LATEST_SCHEMA_VERSION);
    const before = versions(db);
    applyPending(db);
    expect(versions(db)).toEqual(before);
    db.close();
  });

  it('refuses a database written by a newer app and leaves it unchanged', () => {
    const db = new Database(':memory:');
    applyPending(db);
    const newer = LATEST_SCHEMA_VERSION + 1;
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
      newer,
      'from a newer app',
      '2027-01-01T00:00:00.000Z',
    );
    const before = versions(db);
    expect(() => applyPending(db)).toThrow(DatabaseNewerThanAppError);
    try {
      applyPending(db);
    } catch (err) {
      expect(err).toMatchObject({ databaseVersion: newer, appVersion: LATEST_SCHEMA_VERSION });
    }
    expect(versions(db)).toEqual(before);
    db.close();
  });
});
