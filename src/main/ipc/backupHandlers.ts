import { app, dialog, shell } from 'electron';
import { IpcChannel } from '@shared/ipc';
import { isInsideDir } from '../ipcSecurity';
import * as v from '../ipcValidate';
import { BackupService, type TrustedScope } from '../backup/backupService';
import { IpcThrown } from './handle';
import type { IpcContext } from './context';

export function registerBackupHandlers(ctx: IpcContext): void {
  const { application, handle, log, paths } = ctx;
  // --- Backup / restore ---
  const backupService = new BackupService(app.getVersion(), paths.backupsDir);

  handle(IpcChannel.BackupCreate, async () => {
    const { backupDir } = await backupService.create(application.db);
    return { backupDir };
  });

  // Reveal a file or folder in the OS file manager (Explorer).
  // Only folders the app itself writes to (backups, exports) may be revealed.
  handle(IpcChannel.RevealPath, async (payload) => {
    const target = v.requiredText(v.record(payload).path, 'Path', 1000);
    const caseInsensitive = process.platform === 'win32';
    const allowed = [paths.backupsDir, paths.exportsDir].some((root) =>
      isInsideDir(target, root, caseInsensitive),
    );
    if (!allowed) throw new IpcThrown('PATH_NOT_ALLOWED', 'This location cannot be opened.');
    shell.showItemInFolder(target);
    return { ok: true };
  });

  // The backup folder always comes from the main-process dialog, never the renderer.
  handle(IpcChannel.BackupRestore, async () => {
    const picked = await dialog.showOpenDialog({
      title: 'Select a backup folder to restore',
      defaultPath: paths.backupsDir,
      properties: ['openDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) throw new Error('restore cancelled');
    const backupDir = picked.filePaths[0];

    // Validate BEFORE touching the live DB.
    await backupService.validate(backupDir);

    // Capture the CURRENT (trusted) numbering high-water before restore (D-029).
    const trusted = application.db
      .prepare('SELECT company_id, financial_year, prefix, high_water_mark FROM invoice_sequences')
      .all() as TrustedScope[];

    // Close the live connection, then restore over it.
    application.close();
    await backupService.restore(backupDir, paths.databaseFile, trusted);

    // The app must relaunch to reopen the restored database; numbering stays
    // blocked (RECONCILIATION_PENDING) until reconciled after relaunch.
    log.info(`Database restored from ${backupDir}; relaunching for numbering reconciliation`);
    // Release the single-instance lock first so the relaunched process can take it.
    app.releaseSingleInstanceLock();
    app.relaunch();
    app.exit(0);
    return { restored: true };
  });
}
