import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Application } from './app/composition';
import { IpcChannel } from '@shared/ipc';

// registerIpcHandlers only needs Electron to register channels. The fake
// ipcMain records them; nothing opens a window or touches the OS.
const registered = vi.hoisted(() => new Map<string, unknown>());
vi.mock('electron', () => ({
  app: { getName: () => 'test', getVersion: () => '0.0.0', getPath: () => '' },
  clipboard: { writeText: () => Promise.resolve() },
  dialog: {},
  net: { isOnline: () => false },
  shell: {},
  ipcMain: { handle: (channel: string, fn: unknown) => registered.set(channel, fn) },
}));

import { registerIpcHandlers } from './ipc-handlers';

describe('registerIpcHandlers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ipc-registration-'));
  let application: Application | undefined;
  afterAll(() => {
    application?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('registers a handler for every IPC channel, and only those', () => {
    application = registerIpcHandlers(
      {
        dataDir: dir,
        databaseFile: join(dir, 'billing.sqlite3'),
        backupsDir: join(dir, 'backups'),
        exportsDir: join(dir, 'exports'),
        assetsDir: join(dir, 'assets'),
        logsDir: join(dir, 'logs'),
      },
      { indexHtmlPath: join(dir, 'index.html'), caseInsensitive: false },
    );
    expect([...registered.keys()].sort()).toEqual(Object.values(IpcChannel).sort());
  });
});
