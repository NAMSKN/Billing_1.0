import type { AppLockStatus } from '@shared/domain/appLock';
import type { RendererApi } from '../../preload';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';

/** Idle timeouts offered in Settings, in minutes. 0 = auto-lock off. */
export const DEMO_AUTO_LOCK_CHOICES: readonly number[] = [0, 1, 5, 10, 15, 30];
const FREE_ATTEMPTS = 5;
const FIRST_LOCKOUT_SECONDS = 30;
const MAX_LOCKOUT_SECONDS = 15 * 60;

/** Lockout after `failures` consecutive wrong PINs: 0, then 30 s doubling to 15 min. */
export function lockoutSeconds(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(FIRST_LOCKOUT_SECONDS * 2 ** (failures - FREE_ATTEMPTS), MAX_LOCKOUT_SECONDS);
}

/**
 * In-memory App Lock with the real PIN rules: 4 to 8 digits, the current PIN is
 * needed to change or disable it, and wrong PINs are throttled. A reload clears
 * the PIN, so the demo can never lock a viewer out.
 */
export function appLockApi(store: DemoStore): RendererApi['appLock'] {
  const lock = store.appLock;

  const retryAfter = (): number => {
    if (!lock.lockedUntil) return 0;
    const ms = Date.parse(lock.lockedUntil) - store.clock.now().getTime();
    return ms > 0 ? Math.ceil(ms / 1000) : 0;
  };

  const status = (): AppLockStatus => {
    const enabled = lock.pin !== null;
    return {
      enabled,
      length: lock.pin?.length ?? 4,
      autoLockMinutes: lock.autoLockMinutes,
      unlocked: !enabled || lock.unlocked,
      retryAfterSeconds: retryAfter(),
    };
  };

  /** Checks a PIN with throttling; throws LOCKED_OUT while the wait is on. */
  const check = (pin: string): boolean => {
    const wait = retryAfter();
    if (wait > 0) {
      throw new DemoError('LOCKED_OUT', `Too many wrong PINs. Try again in ${wait} seconds.`);
    }
    if (lock.pin !== null && pin.trim() === lock.pin) {
      lock.failedAttempts = 0;
      lock.lockedUntil = '';
      return true;
    }
    lock.failedAttempts += 1;
    const seconds = lockoutSeconds(lock.failedAttempts);
    lock.lockedUntil =
      seconds > 0 ? new Date(store.clock.now().getTime() + seconds * 1000).toISOString() : '';
    return false;
  };

  const requireCurrent = (currentPin: string | undefined): void => {
    if (typeof currentPin !== 'string' || currentPin === '') {
      throw new DemoError('VALIDATION', 'Enter the current PIN');
    }
    if (!check(currentPin)) throw new DemoError('VALIDATION', 'Current PIN is incorrect');
  };

  return {
    getStatus: () => wrap(status),
    setPin: (pin, currentPin) =>
      wrap(() => {
        const clean = pin.trim();
        if (!/^\d{4,8}$/.test(clean))
          throw new DemoError('VALIDATION', 'PIN must be 4 to 8 digits');
        if (lock.pin !== null) requireCurrent(currentPin);
        lock.pin = clean;
        lock.failedAttempts = 0;
        lock.lockedUntil = '';
        // Whoever set the PIN is already at the app; do not lock them out.
        lock.unlocked = true;
        return true;
      }),
    disable: (currentPin) =>
      wrap(() => {
        if (lock.pin === null) return true;
        requireCurrent(currentPin);
        lock.pin = null;
        lock.failedAttempts = 0;
        lock.lockedUntil = '';
        return true;
      }),
    verifyPin: (pin) =>
      wrap(() => {
        if (lock.pin === null) return true;
        const correct = check(pin);
        if (correct) lock.unlocked = true;
        return correct;
      }),
    lock: () =>
      wrap(() => {
        lock.unlocked = false;
        return true;
      }),
    setAutoLock: (minutes) =>
      wrap(() => {
        if (!DEMO_AUTO_LOCK_CHOICES.includes(minutes)) {
          throw new DemoError(
            'VALIDATION',
            `Auto-lock must be one of: ${DEMO_AUTO_LOCK_CHOICES.join(', ')} minutes`,
          );
        }
        lock.autoLockMinutes = minutes;
        return true;
      }),
    onLocked: (callback) => {
      const listener = () => callback();
      lock.listeners.add(listener);
      return () => {
        lock.listeners.delete(listener);
      };
    },
  };
}
