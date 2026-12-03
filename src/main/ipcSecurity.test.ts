import { describe, it, expect } from 'vitest';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { isChannelAllowed, isInsideDir, isTrustedSenderUrl } from './ipcSecurity';
import { IpcChannel } from '@shared/ipc';

describe('isChannelAllowed (App Lock gate)', () => {
  it('allows only the lock screen channels while locked', () => {
    expect(isChannelAllowed(IpcChannel.AppLockGetStatus, true)).toBe(true);
    expect(isChannelAllowed(IpcChannel.AppLockVerifyPin, true)).toBe(true);
    expect(isChannelAllowed(IpcChannel.AppLockDisable, true)).toBe(false);
    expect(isChannelAllowed(IpcChannel.AppLockSetPin, true)).toBe(false);
    expect(isChannelAllowed(IpcChannel.InvoiceListSummaries, true)).toBe(false);
    expect(isChannelAllowed(IpcChannel.BackupRestore, true)).toBe(false);
  });

  it('allows every channel when unlocked', () => {
    for (const channel of Object.values(IpcChannel)) {
      expect(isChannelAllowed(channel, false)).toBe(true);
    }
  });
});

const root = resolve('/apps/Moulder Billing/resources/app.asar');
const indexHtmlPath = join(root, 'dist', 'index.html');
const prod = { indexHtmlPath, caseInsensitive: false };

describe('isTrustedSenderUrl', () => {
  it('accepts the packaged index.html, including encoded spaces and a hash', () => {
    const url = pathToFileURL(indexHtmlPath).href;
    expect(url).toContain('%20');
    expect(isTrustedSenderUrl(url, prod)).toBe(true);
    expect(isTrustedSenderUrl(`${url}#/settings`, prod)).toBe(true);
  });

  it('accepts a different letter case only when comparison is case-insensitive', () => {
    const url = pathToFileURL(indexHtmlPath.toUpperCase()).href;
    expect(isTrustedSenderUrl(url, prod)).toBe(false);
    expect(isTrustedSenderUrl(url, { ...prod, caseInsensitive: true })).toBe(true);
  });

  it('rejects other local files, remote pages and missing urls', () => {
    expect(isTrustedSenderUrl(pathToFileURL(join(root, 'dist', 'evil.html')).href, prod)).toBe(
      false,
    );
    expect(isTrustedSenderUrl('https://example.com/', prod)).toBe(false);
    expect(isTrustedSenderUrl('about:blank', prod)).toBe(false);
    expect(isTrustedSenderUrl(undefined, prod)).toBe(false);
    expect(isTrustedSenderUrl('not a url', prod)).toBe(false);
  });

  it('accepts only the dev server origin in development', () => {
    const dev = { ...prod, devServerUrl: 'http://localhost:5173/' };
    expect(isTrustedSenderUrl('http://localhost:5173/', dev)).toBe(true);
    expect(isTrustedSenderUrl('http://localhost:5173/src/x?y=1', dev)).toBe(true);
    expect(isTrustedSenderUrl('http://localhost:5174/', dev)).toBe(false);
    expect(isTrustedSenderUrl(pathToFileURL(indexHtmlPath).href, dev)).toBe(false);
  });
});

describe('isInsideDir', () => {
  const backups = resolve('/data/MoulderBilling/backups');

  it('accepts the folder and paths inside it', () => {
    expect(isInsideDir(backups, backups, false)).toBe(true);
    expect(isInsideDir(join(backups, 'backup-1'), backups, false)).toBe(true);
  });

  it('rejects traversal, sibling prefixes and other folders', () => {
    expect(isInsideDir(join(backups, '..', 'billing.sqlite3'), backups, false)).toBe(false);
    expect(isInsideDir(`${backups}-evil`, backups, false)).toBe(false);
    expect(isInsideDir(resolve('/windows/system32'), backups, false)).toBe(false);
  });

  it('accepts a different letter case when comparison is case-insensitive', () => {
    expect(isInsideDir(join(backups.toUpperCase(), 'b'), backups, true)).toBe(true);
  });

  // path.relative is already case-insensitive on win32, so this only holds elsewhere.
  it.skipIf(process.platform === 'win32')(
    'rejects a different letter case when case-sensitive',
    () => {
      expect(isInsideDir(join(backups.toUpperCase(), 'b'), backups, false)).toBe(false);
    },
  );
});
