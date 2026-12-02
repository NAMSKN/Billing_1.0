import { describe as suite, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileLogger, describe } from './logger';

let dir: string;
const fixed = () => new Date(Date.UTC(2026, 7, 1, 9, 30, 0));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'logger-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

suite('createFileLogger', () => {
  it('appends timestamped lines with the error stack indented', () => {
    const log = createFileLogger(join(dir, 'logs'), { now: fixed });
    log.info('App started');
    log.error('Backup failed', new Error('disk full'));
    const text = readFileSync(join(dir, 'logs', 'app.log'), 'utf8');
    expect(text).toMatch(/^2026-08-01T09:30:00\.000Z INFO App started\n/);
    expect(text).toContain('2026-08-01T09:30:00.000Z ERROR Backup failed\n  Error: disk full');
  });

  it('rotates to app.log.1 when the file passes the size limit', () => {
    const log = createFileLogger(dir, { now: fixed, maxBytes: 100 });
    for (let i = 0; i < 5; i++) log.info(`line ${i} ${'x'.repeat(40)}`);
    expect(existsSync(join(dir, 'app.log.1'))).toBe(true);
    expect(readFileSync(join(dir, 'app.log'), 'utf8').length).toBeLessThan(200);
  });

  it('never throws, even when the folder cannot be created', () => {
    createFileLogger(dir, { now: fixed }).info('x'); // app.log is now a file
    // A logs "folder" under a file path can't be created.
    const log = createFileLogger(join(dir, 'app.log', 'nested'));
    expect(() => log.error('cannot write', new Error('e'))).not.toThrow();
  });
});

suite('describe', () => {
  it('formats errors, strings and objects, and caps the length', () => {
    expect(describe(undefined)).toBe('');
    expect(describe('plain')).toBe('plain');
    expect(describe({ a: 1 })).toBe('{"a":1}');
    expect(describe('y'.repeat(5000))).toHaveLength(4000);
  });
});
