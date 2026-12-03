import { app, BrowserWindow, dialog, powerMonitor, session, shell } from 'electron';
import { createFileLogger, nullLogger, type Logger } from './logger';
import { IpcEvent } from '@shared/ipc';
import { join } from 'node:path';
import { getAppPaths } from './paths';
import { registerIpcHandlers } from './ipc-handlers';
import type { TrustedOrigin } from './ipcSecurity';
import { BackupService } from './backup/backupService';

/**
 * Main process entry point.
 *
 * Security posture (industry-standard Electron hardening):
 *   - contextIsolation: true, nodeIntegration: false, sandbox: true.
 *   - The renderer loads only from the local Vite dev server (dev) or the
 *     packaged file:// bundle (prod); a strict Content-Security-Policy is set.
 *   - Navigation to external origins and new-window creation are denied;
 *     external links open in the OS browser instead.
 *   - No remote module, no webview, no arbitrary IPC (see preload allow-list).
 */

const isDev = !app.isPackaged;
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
/** The packaged renderer entry. Also the only file:// page allowed to call IPC. */
const INDEX_HTML = join(__dirname, '../../dist/index.html');

let mainWindow: BrowserWindow | null = null;
/** Set to the file logger once the user-data folder is known. */
let log: Logger = nullLogger;

// Last-resort error handling for the main process. An uncaught exception
// leaves the process in an unknown state, so log it, tell the user in plain
// words (no stack trace), and close. Saved data is safe: every write runs in a
// transaction. Unhandled rejections are logged; the app keeps running.
function exitAfterFatalError(what: string, err: unknown): void {
  log.error(what, err);
  dialog.showErrorBox(
    'Moulder Billing has to close',
    'An unexpected error occurred. Your saved data is safe. Details were written to the log file (logs\\app.log in the app data folder).',
  );
  app.exit(1);
}
process.on('uncaughtException', (err) =>
  exitAfterFatalError('Uncaught exception in the main process', err),
);
process.on('unhandledRejection', (reason) => {
  log.error('Unhandled promise rejection in the main process', reason);
});
app.on('render-process-gone', (_event, _contents, details) => {
  log.error(`Renderer process gone (${details.reason}, exit code ${details.exitCode})`);
});
/** How often the idle time is checked; the lock can come up to this late. */
const AUTO_LOCK_CHECK_MS = 15_000;

// One running instance only: two instances would write the same SQLite file and
// invoice sequence, and each would run its own startup backup. A second launch
// focuses the existing window and exits.
const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

// A locked-down CSP. In dev we must allow the Vite HMR websocket + inline
// styles injected by the dev server; production is stricter.
function contentSecurityPolicy(): string {
  // 'wasm-unsafe-eval' lets the bundled OCR engine (Tesseract, WebAssembly)
  // compile; it does not allow JavaScript eval. worker-src 'self' allows its
  // worker file from the app's own origin only.
  if (isDev) {
    return [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      "worker-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws: http://localhost:*",
    ].join('; ');
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
  ].join('; ');
}

/**
 * Resolve the app icon. In dev it sits in the project's build/icons; when
 * packaged it is shipped via electron-builder extraResources under
 * process.resourcesPath. electron-builder already stamps the .exe icon; this
 * sets the runtime window / taskbar icon to match.
 */
function appIconPath(): string {
  return isDev
    ? join(__dirname, '../../build/icons/app-icon.png')
    : join(process.resourcesPath, 'icons/app-icon.png');
}

function createWindow(onlineModeEnabled: () => boolean): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#0f172a',
    show: false,
    title: 'Moulder Billing',
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      // No DevTools in the packaged app: they would let anyone at the computer
      // call window.api directly and get around App Lock and the UI's checks.
      devTools: isDev,
    },
  });

  win.once('ready-to-show', () => win.show());

  // Deny in-app navigation to any external origin.
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = DEV_SERVER_URL ? [DEV_SERVER_URL] : [];
    if (!allowed.some((base) => url.startsWith(base))) {
      event.preventDefault();
    }
  });

  // Route window.open / target=_blank to the OS browser, never a new Electron
  // window. External links are opened only when the user has turned on online
  // mode; otherwise the app stays fully offline.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') && onlineModeEnabled()) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (DEV_SERVER_URL) {
    void win.loadURL(DEV_SERVER_URL);
  } else {
    void win.loadFile(INDEX_HTML);
  }

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  mainWindow = win;
  return win;
}

app
  .whenReady()
  .then(() => {
    // The losing instance is already quitting; never open the database from it.
    if (!hasInstanceLock) return;
    const paths = getAppPaths();
    log = createFileLogger(paths.logsDir);
    log.info(
      `Moulder Billing ${app.getVersion()} starting (${isDev ? 'development' : 'packaged'})`,
    );

    // Apply the CSP to every response served to the renderer.
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [contentSecurityPolicy()],
        },
      });
    });

    // Block permission requests (camera, geolocation, etc.) — offline billing
    // app needs none of them.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));

    const trustedOrigin: TrustedOrigin = {
      devServerUrl: DEV_SERVER_URL,
      indexHtmlPath: INDEX_HTML,
      caseInsensitive: process.platform === 'win32',
    };
    const application = registerIpcHandlers(paths, trustedOrigin, log);
    // After a restore, numbering issuance is blocked until reconciliation runs.
    // The trusted pre-restore high-water was captured at restore time (D-029);
    // reconcile it now so the next number never reuses one issued in the real world.
    if (application.reconciliationService.isPending()) {
      application.reconciliationService.reconcileAll();
    }

    // Rolling 30-day backup: one safe online snapshot per day on startup.
    // Runs in the background; a failure must not stop the app from opening.
    new BackupService(app.getVersion(), paths.backupsDir)
      .runDailyRollingBackup(application.db, 30)
      .then((dir) => log.info(`Daily backup written to ${dir}`))
      .catch((err: unknown) => log.error('Daily rolling backup failed', err));

    // App Lock auto-lock. Uses the system-wide idle time (no keyboard/mouse input
    // anywhere), plus Windows lock and sleep. Locked stays locked until the PIN.
    const lockService = application.appLockService;
    const notifyLocked = () => mainWindow?.webContents.send(IpcEvent.AppLocked);
    const lockOnSystemEvent = () => {
      if (lockService.getStatus().enabled && !lockService.isLocked()) {
        lockService.lock();
        notifyLocked();
      }
    };
    const idleTimer = setInterval(() => {
      if (lockService.lockIfIdle(powerMonitor.getSystemIdleTime())) notifyLocked();
    }, AUTO_LOCK_CHECK_MS);
    powerMonitor.on('lock-screen', lockOnSystemEvent);
    powerMonitor.on('suspend', lockOnSystemEvent);

    app.on('will-quit', () => {
      clearInterval(idleTimer);
      application.close();
    });
    const onlineModeEnabled = () => application.settingsService.isOnlineModeEnabled();
    createWindow(onlineModeEnabled);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(onlineModeEnabled);
    });
  })
  // A start-up failure (e.g. the database cannot be opened or migrated) would
  // otherwise leave a running process with no window. Treat it as fatal.
  .catch((err: unknown) => exitAfterFatalError('Start-up failed', err));

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Deny new windows from any web contents (second-instance handling is above).
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});
