import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { connect } from '../db/connection';
import { BackupService, localIsoDate } from './backupService';

let workDir: string;
let backupsDir: string;
let db: Database.Database;
let service: BackupService;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'rolling-backup-'));
  backupsDir = join(workDir, 'backups');
  mkdirSync(backupsDir);
  db = connect(join(workDir, 'billing.sqlite3'));
  service = new BackupService('1.0.0', backupsDir);
});

afterEach(() => {
  db.close();
  rmSync(workDir, { recursive: true, force: true });
});

describe('localIsoDate', () => {
  it('uses the local calendar day', () => {
    expect(localIsoDate(new Date(2026, 7, 1, 0, 30))).toBe('2026-08-01');
    expect(localIsoDate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('runDailyRollingBackup', () => {
  it('names the backup by the local day and writes a valid package', async () => {
    // 00:30 local: toISOString() would give the previous day in IST.
    const dir = await service.runDailyRollingBackup(db, 30, new Date(2026, 7, 1, 0, 30));
    expect(dir).toBe(join(backupsDir, 'daily-2026-08-01'));
    const manifest = await service.validate(dir);
    expect(manifest.databaseFile).toBe('billing.sqlite3');
  });

  it('keeps only the newest maxDays daily backups and leaves manual backups alone', async () => {
    for (const name of [
      'daily-2026-07-29',
      'daily-2026-07-30',
      'daily-2026-07-31',
      'backup-manual',
    ]) {
      mkdirSync(join(backupsDir, name));
    }
    await service.runDailyRollingBackup(db, 2, new Date(2026, 7, 1, 9, 0));
    expect(readdirSync(backupsDir).sort()).toEqual([
      'backup-manual',
      'daily-2026-07-31',
      'daily-2026-08-01',
    ]);
  });
});
