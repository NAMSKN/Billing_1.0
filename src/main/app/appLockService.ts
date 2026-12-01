import type Database from 'better-sqlite3';
import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Clock } from './clock';
import { systemClock } from './clock';

const pbkdf2Async = promisify(pbkdf2);

/** PBKDF2-HMAC-SHA256 work factor for new and upgraded PIN hashes (OWASP 2023). */
export const DEFAULT_PIN_ITERATIONS = 600_000;
/** Wrong PINs allowed before the first lockout. */
export const FREE_ATTEMPTS = 5;
const FIRST_LOCKOUT_SECONDS = 30;
const MAX_LOCKOUT_SECONDS = 15 * 60;

/** Idle timeouts offered in Settings, in minutes. 0 = auto-lock off. */
export const AUTO_LOCK_CHOICES: readonly number[] = [0, 1, 5, 10, 15, 30];

export interface AppLockStatus {
  enabled: boolean;
  length: number;
  /** Minutes of system idle time before the app locks itself; 0 = off. */
  autoLockMinutes: number;
  /** True when the lock is off or this app session has been unlocked. */
  unlocked: boolean;
  /** Seconds until another PIN attempt is accepted; 0 when not throttled. */
  retryAfterSeconds: number;
}

/** A wrong current PIN, or an invalid new PIN. */
export class AppLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppLockError';
  }
}

/** Too many wrong PINs; no attempt is checked until the wait is over. */
export class AppLockThrottledError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Too many wrong PINs. Try again in ${retryAfterSeconds} seconds.`);
    this.name = 'AppLockThrottledError';
  }
}

interface SecurityRow {
  pin_hash: string;
  salt: string;
  enabled: number;
  pin_length: number;
  pin_iterations: number;
  failed_attempts: number;
  locked_until: string;
  auto_lock_minutes: number;
}

/** Lockout after `failures` consecutive wrong PINs: 0, then 30 s doubling to 15 min. */
export function lockoutSeconds(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(FIRST_LOCKOUT_SECONDS * 2 ** (failures - FREE_ATTEMPTS), MAX_LOCKOUT_SECONDS);
}

/**
 * App Lock, enforced in the main process.
 *
 * The unlocked flag lives here, not in the renderer, and starts false on every
 * launch when a PIN is set; ipc-handlers refuses all data channels while
 * isLocked() is true. Changing or disabling the PIN needs the current PIN.
 * Wrong PINs are throttled, and the count is stored so restarting the app does
 * not reset it. Attempts run one at a time so parallel calls can't bypass the
 * throttle.
 *
 * This protects against someone using the app at this computer. It does not
 * encrypt the database file.
 */
export class AppLockService {
  private unlocked = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Database.Database,
    private readonly clock: Clock = systemClock,
    private readonly iterations: number = DEFAULT_PIN_ITERATIONS,
  ) {}

  getStatus(): AppLockStatus {
    const row = this.row();
    const enabled = Boolean(row?.enabled);
    return {
      enabled,
      length: row?.pin_length || 4,
      autoLockMinutes: row?.auto_lock_minutes ?? 5,
      unlocked: !enabled || this.unlocked,
      retryAfterSeconds: row ? this.retryAfter(row) : 0,
    };
  }

  /** True while a PIN is set and this session has not been unlocked. */
  isLocked(): boolean {
    return Boolean(this.row()?.enabled) && !this.unlocked;
  }

  /** Locks the session now ("Lock now"). No effect when no PIN is set. */
  lock(): void {
    this.unlocked = false;
  }

  /**
   * Called on a timer with the system idle time. Locks and returns true when a
   * PIN is set, the session is unlocked, auto-lock is on, and the computer has
   * been idle for at least the configured minutes.
   */
  lockIfIdle(idleSeconds: number): boolean {
    const row = this.row();
    if (!row?.enabled || !this.unlocked) return false;
    const minutes = row.auto_lock_minutes;
    if (minutes <= 0 || idleSeconds < minutes * 60) return false;
    this.lock();
    return true;
  }

  /** Sets the idle timeout. Must be one of AUTO_LOCK_CHOICES. */
  setAutoLockMinutes(minutes: number): void {
    if (!AUTO_LOCK_CHOICES.includes(minutes)) {
      throw new AppLockError(`Auto-lock must be one of: ${AUTO_LOCK_CHOICES.join(', ')} minutes`);
    }
    this.db
      .prepare('UPDATE app_security SET auto_lock_minutes = ?, updated_at = ? WHERE id = 1')
      .run(minutes, this.clock.now().toISOString());
  }

  /** Unlocks the session on the correct PIN. Throws AppLockThrottledError while locked out. */
  verifyPin(pin: string): Promise<boolean> {
    return this.serial(async () => {
      const row = this.row();
      if (!row || !row.enabled) return true;
      const ok = await this.checkPin(row, pin);
      if (ok) this.unlocked = true;
      return ok;
    });
  }

  /**
   * Sets a new PIN and enables the lock. When a PIN is already set, the current
   * PIN must be given and is checked under the same throttle.
   */
  setPin(newPin: string, currentPin?: string): Promise<void> {
    return this.serial(async () => {
      const clean = newPin.trim();
      if (!/^\d{4,8}$/.test(clean)) throw new AppLockError('PIN must be 4 to 8 digits');
      const row = this.row();
      if (row?.enabled) await this.requireCurrent(row, currentPin);

      const { hash, salt } = await this.hash(clean);
      this.db
        .prepare(
          `UPDATE app_security
           SET pin_hash = ?, salt = ?, pin_iterations = ?, enabled = 1, pin_length = ?,
               failed_attempts = 0, locked_until = '', updated_at = ?
           WHERE id = 1`,
        )
        .run(hash, salt, this.iterations, clean.length, this.clock.now().toISOString());
      // Whoever set the PIN is already at the app; don't lock them out.
      this.unlocked = true;
    });
  }

  /** Turns the lock off. Needs the current PIN. */
  disable(currentPin?: string): Promise<void> {
    return this.serial(async () => {
      const row = this.row();
      if (!row?.enabled) return;
      await this.requireCurrent(row, currentPin);
      this.db
        .prepare(
          `UPDATE app_security
           SET enabled = 0, pin_hash = '', salt = '', failed_attempts = 0, locked_until = '',
               updated_at = ?
           WHERE id = 1`,
        )
        .run(this.clock.now().toISOString());
    });
  }

  private async requireCurrent(row: SecurityRow, currentPin: string | undefined): Promise<void> {
    if (typeof currentPin !== 'string' || currentPin === '') {
      throw new AppLockError('Enter the current PIN');
    }
    if (!(await this.checkPin(row, currentPin))) throw new AppLockError('Current PIN is incorrect');
  }

  /** Checks a PIN against the stored hash, applying and updating the throttle. */
  private async checkPin(row: SecurityRow, pin: string): Promise<boolean> {
    const wait = this.retryAfter(row);
    if (wait > 0) throw new AppLockThrottledError(wait);
    if (!row.pin_hash || !row.salt) return false;

    const actual = await pbkdf2Async(pin.trim(), row.salt, row.pin_iterations, 32, 'sha256');
    const expected = Buffer.from(row.pin_hash, 'hex');
    const ok = expected.length === actual.length && timingSafeEqual(actual, expected);

    if (ok) {
      this.db
        .prepare("UPDATE app_security SET failed_attempts = 0, locked_until = '' WHERE id = 1")
        .run();
      if (row.pin_iterations < this.iterations) await this.upgradeHash(pin.trim());
      return true;
    }

    const failures = row.failed_attempts + 1;
    const seconds = lockoutSeconds(failures);
    const until = seconds > 0 ? new Date(this.clock.now().getTime() + seconds * 1000).toISOString() : '';
    this.db
      .prepare('UPDATE app_security SET failed_attempts = ?, locked_until = ? WHERE id = 1')
      .run(failures, until);
    return false;
  }

  /** Re-hash a correct PIN made with an older, weaker work factor. */
  private async upgradeHash(pin: string): Promise<void> {
    const { hash, salt } = await this.hash(pin);
    this.db
      .prepare('UPDATE app_security SET pin_hash = ?, salt = ?, pin_iterations = ? WHERE id = 1')
      .run(hash, salt, this.iterations);
  }

  private async hash(pin: string): Promise<{ hash: string; salt: string }> {
    const salt = randomBytes(16).toString('hex');
    const hash = (await pbkdf2Async(pin, salt, this.iterations, 32, 'sha256')).toString('hex');
    return { hash, salt };
  }

  private retryAfter(row: SecurityRow): number {
    if (!row.locked_until) return 0;
    const ms = Date.parse(row.locked_until) - this.clock.now().getTime();
    return ms > 0 ? Math.ceil(ms / 1000) : 0;
  }

  private row(): SecurityRow | undefined {
    return this.db
      .prepare(
        `SELECT pin_hash, salt, enabled, pin_length, pin_iterations, failed_attempts, locked_until,
                auto_lock_minutes
         FROM app_security WHERE id = 1`,
      )
      .get() as SecurityRow | undefined;
  }

  /** Runs PIN operations one at a time so concurrent calls see each other's results. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
