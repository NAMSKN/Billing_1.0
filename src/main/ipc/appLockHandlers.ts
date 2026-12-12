import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { AppLockError, AppLockThrottledError } from '../app/appLockService';
import { IpcThrown } from './handle';
import type { IpcContext } from './context';

export function registerAppLockHandlers(ctx: IpcContext): void {
  const { application, handle } = ctx;
  // App Lock & Security
  handle(IpcChannel.AppLockGetStatus, async () => {
    return application.appLockService.getStatus();
  });

  const pinField = (payload: unknown, key: 'pin' | 'currentPin'): string | undefined => {
    return v.optionalText(v.optionalRecord(payload)[key], 'PIN', 64);
  };
  const lockCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof AppLockThrottledError) throw new IpcThrown('LOCKED_OUT', err.message);
      if (err instanceof AppLockError) throw new IpcThrown('VALIDATION', err.message);
      throw err;
    }
  };

  handle(IpcChannel.AppLockSetPin, async (payload) =>
    lockCall(async () => {
      await application.appLockService.setPin(
        pinField(payload, 'pin') ?? '',
        pinField(payload, 'currentPin'),
      );
      return true;
    }),
  );

  handle(IpcChannel.AppLockDisable, async (payload) =>
    lockCall(async () => {
      await application.appLockService.disable(pinField(payload, 'currentPin'));
      return true;
    }),
  );

  handle(IpcChannel.AppLockLock, async () => {
    application.appLockService.lock();
    return true;
  });

  handle(IpcChannel.AppLockSetAutoLock, async (payload) =>
    lockCall(async () => {
      const minutes = v.optionalRecord(payload).minutes;
      if (typeof minutes !== 'number')
        throw new IpcThrown('VALIDATION', 'Choose an auto-lock time');
      application.appLockService.setAutoLockMinutes(minutes);
      return true;
    }),
  );

  handle(IpcChannel.AppLockVerifyPin, async (payload) =>
    lockCall(() => application.appLockService.verifyPin(pinField(payload, 'pin') ?? '')),
  );
}
