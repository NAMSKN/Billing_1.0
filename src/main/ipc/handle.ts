import { ipcMain } from 'electron';
import { type IpcChannel, type IpcResult, type ValidationIssue } from '@shared/ipc';
import type { IpcResponse } from '@shared/ipcContract';
import { isChannelAllowed, isTrustedSenderUrl, type TrustedOrigin } from '../ipcSecurity';
import { type Logger } from '../logger';
import { IpcValidationError, publicErrorMessage } from '../ipcValidate';

export function toIssues(
  issues: { field: string; message: string; severity: string }[],
): ValidationIssue[] {
  return issues.map((i) => ({
    field: i.field,
    message: i.message,
    severity: i.severity === 'BLOCKING' ? 'blocking' : 'warning',
  }));
}

/** A typed error that carries field issues to the renderer. */
export class IpcThrown extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly issues?: ValidationIssue[],
  ) {
    super(message);
  }
}

/**
 * The payload stays `unknown` (it is untrusted and validated in the handler);
 * the return value must match the channel's response in IpcContract.
 */
export type Handle = <C extends IpcChannel>(
  channel: C,
  fn: (payload: unknown) => Promise<IpcResponse<C>>,
) => void;

/**
 * Builds the handler registrar. Every handler rejects calls that do not come
 * from the app's own renderer page (see isTrustedSenderUrl), and, while App
 * Lock is locked, every channel except the lock screen's own. Results are
 * wrapped in an IpcResult envelope.
 */
export function makeHandle(origin: TrustedOrigin, isLocked: () => boolean, log: Logger): Handle {
  return <C extends IpcChannel>(
    channel: C,
    fn: (payload: unknown) => Promise<IpcResponse<C>>,
  ): void => {
    ipcMain.handle(channel, async (event, payload): Promise<IpcResult<IpcResponse<C>>> => {
      if (!isTrustedSenderUrl(event.senderFrame?.url, origin)) {
        log.warn(`IPC ${channel} rejected: untrusted sender`);
        return { ok: false, error: { code: 'FORBIDDEN_SENDER', message: 'request rejected' } };
      }
      if (!isChannelAllowed(channel, isLocked())) {
        return {
          ok: false,
          error: { code: 'APP_LOCKED', message: 'The app is locked. Enter your PIN.' },
        };
      }
      return runHandler(channel, fn, payload, log);
    });
  };
}

/** A user closing a save/open dialog is not a failure worth logging. */
const USER_CANCELLED = /\bcancelled$/;

async function runHandler<T>(
  channel: string,
  fn: (payload: unknown) => Promise<T>,
  payload: unknown,
  log: Logger,
): Promise<IpcResult<T>> {
  try {
    const data = await fn(payload);
    return { ok: true, data };
  } catch (err) {
    if (err instanceof IpcThrown) {
      return { ok: false, error: { code: err.code, message: err.message, issues: err.issues } };
    }
    if (err instanceof IpcValidationError) {
      log.warn(`IPC ${channel} rejected: ${err.message}`);
      return { ok: false, error: { code: err.code, message: err.message } };
    }
    const raw = err instanceof Error ? err.message : '';
    if (!USER_CANCELLED.test(raw)) log.error(`IPC ${channel} failed`, err);
    return { ok: false, error: { code: 'HANDLER_ERROR', message: publicErrorMessage(err) } };
  }
}
