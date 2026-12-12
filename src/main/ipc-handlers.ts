import { app, clipboard } from 'electron';
import { IpcChannel } from '@shared/ipc';
import type { AppPaths } from './paths';
import type { TrustedOrigin } from './ipcSecurity';
import { nullLogger, type Logger } from './logger';
import * as v from './ipcValidate';
import { buildApplication, type Application } from './app/composition';
import { makeHandle } from './ipc/handle';
import type { IpcContext } from './ipc/context';
import { registerCoreHandlers } from './ipc/coreHandlers';
import { registerInvoiceHandlers } from './ipc/invoiceHandlers';
import { registerChallanHandlers } from './ipc/challanHandlers';
import { registerOrderHandlers } from './ipc/orderHandlers';
import { registerVoucherHandlers } from './ipc/voucherHandlers';
import { registerBackupHandlers } from './ipc/backupHandlers';
import { registerPartyHandlers } from './ipc/partyHandlers';
import { registerProductHandlers } from './ipc/productHandlers';
import { registerStockHandlers } from './ipc/stockHandlers';
import { registerManufacturingHandlers } from './ipc/manufacturingHandlers';
import { registerCashBookHandlers } from './ipc/cashBookHandlers';
import { registerAppLockHandlers } from './ipc/appLockHandlers';

/**
 * Registers all IPC request/response handlers, backed by the wired Application
 * (composition root). Every handler returns an IpcResult envelope so the
 * renderer gets a uniform success/typed-error shape and never sees a raw stack
 * trace. Money crosses the boundary as decimal strings (see dto.ts).
 *
 * The handlers live in ./ipc, one file per area.
 */
export function registerIpcHandlers(
  paths: AppPaths,
  origin: TrustedOrigin,
  log: Logger = nullLogger,
): Application {
  const application = buildApplication(paths.databaseFile);
  const handle = makeHandle(origin, () => application.appLockService.isLocked(), log);
  const ctx: IpcContext = { application, handle, log, paths };

  // Render errors caught by the renderer's ErrorBoundary, for diagnostics.
  handle(IpcChannel.LogRendererError, async (payload) => {
    const p = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const message = typeof p.message === 'string' ? p.message.slice(0, 500) : 'unknown error';
    const stack = typeof p.stack === 'string' ? p.stack.slice(0, 4000) : undefined;
    log.error(`Renderer error: ${message}`, stack);
    return true;
  });
  handle(IpcChannel.Ping, async () => 'pong');
  handle(IpcChannel.AppInfo, async () => ({
    name: app.getName(),
    version: app.getVersion(),
    dataDir: paths.dataDir,
    platform: process.platform,
  }));
  handle(IpcChannel.ClipboardWrite, async (payload) => {
    const text = v.optionalText(v.record(payload).text, 'Clipboard text', 100_000) ?? '';
    // Electron 44+: writeText is asynchronous (W3C Clipboard API alignment).
    await clipboard.writeText(text);
    return { ok: true };
  });

  registerCoreHandlers(ctx);
  registerInvoiceHandlers(ctx);
  registerChallanHandlers(ctx);
  registerOrderHandlers(ctx);
  registerVoucherHandlers(ctx);
  registerBackupHandlers(ctx);
  registerPartyHandlers(ctx);
  registerProductHandlers(ctx);
  registerStockHandlers(ctx);
  registerManufacturingHandlers(ctx);
  registerCashBookHandlers(ctx);
  registerAppLockHandlers(ctx);

  return application;
}
