import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { applyPending } from '../db/migrations';
import {
  AppLockError,
  AppLockService,
  AppLockThrottledError,
  FREE_ATTEMPTS,
  lockoutSeconds,
} from './appLockService';
import type { Clock } from './clock';

/** Low work factor keeps the suite fast; production uses DEFAULT_PIN_ITERATIONS. */
const ITER = 1_000;

class FakeClock implements Clock {
  constructor(private t: number) {}
  now(): Date {
    return new Date(this.t);
  }
  advance(seconds: number): void {
    this.t += seconds * 1000;
  }
}

describe('AppLockService', () => {
  let db: Database.Database;
  let clock: FakeClock;
  let service: AppLockService;

  const restart = () => new AppLockService(db, clock, ITER);

  beforeEach(() => {
    db = new Database(':memory:');
    applyPending(db);
    clock = new FakeClock(Date.UTC(2026, 7, 1, 9, 0, 0));
    service = restart();
  });

  // --- Original behaviour (now async) ---

  it('starts disabled by default', async () => {
    const status = service.getStatus();
    expect(status.enabled).toBe(false);
    expect(status.unlocked).toBe(true);
    expect(service.isLocked()).toBe(false);
    expect(await service.verifyPin('1234')).toBe(true);
  });

  it('sets and verifies correct PIN', async () => {
    await service.setPin('1234');
    const status = service.getStatus();
    expect(status.enabled).toBe(true);
    expect(status.length).toBe(4);

    expect(await service.verifyPin('1234')).toBe(true);
    expect(await service.verifyPin('9999')).toBe(false);
  });

  it('disables PIN protection cleanly', async () => {
    await service.setPin('5678');
    expect(service.getStatus().enabled).toBe(true);

    await service.disable('5678');
    expect(service.getStatus().enabled).toBe(false);
    expect(await service.verifyPin('5678')).toBe(true);
  });

  it('rejects invalid PIN formats', async () => {
    await expect(service.setPin('abc')).rejects.toThrow(AppLockError);
    await expect(service.setPin('12')).rejects.toThrow(AppLockError);
  });

  // --- Enforcement ---

  it('is locked on every launch until the correct PIN is entered', async () => {
    await service.setPin('1234');
    expect(service.isLocked()).toBe(false); // the person who set it stays in

    const relaunched = restart();
    expect(relaunched.isLocked()).toBe(true);
    expect(relaunched.getStatus().unlocked).toBe(false);
    expect(await relaunched.verifyPin('0000')).toBe(false);
    expect(relaunched.isLocked()).toBe(true);
    expect(await relaunched.verifyPin('1234')).toBe(true);
    expect(relaunched.isLocked()).toBe(false);
  });

  it('"Lock now" relocks an unlocked session until the PIN is entered again', async () => {
    await service.setPin('1234');
    expect(service.isLocked()).toBe(false);
    service.lock();
    expect(service.isLocked()).toBe(true);
    expect(service.getStatus().unlocked).toBe(false);
    expect(await service.verifyPin('1234')).toBe(true);
    expect(service.isLocked()).toBe(false);
  });

  describe('auto-lock on idle', () => {
    it('defaults to 5 minutes and locks once the idle time reaches it', async () => {
      await service.setPin('1234');
      expect(service.getStatus().autoLockMinutes).toBe(5);
      expect(service.lockIfIdle(299)).toBe(false);
      expect(service.isLocked()).toBe(false);
      expect(service.lockIfIdle(300)).toBe(true);
      expect(service.isLocked()).toBe(true);
    });

    it('stays locked when activity resumes, until the PIN is entered', async () => {
      await service.setPin('1234');
      service.lockIfIdle(600);
      expect(service.lockIfIdle(0)).toBe(false);
      expect(service.isLocked()).toBe(true);
      expect(await service.verifyPin('1234')).toBe(true);
      expect(service.isLocked()).toBe(false);
    });

    it('does nothing when off, when no PIN is set, or when already locked', async () => {
      expect(service.lockIfIdle(10_000)).toBe(false); // no PIN

      await service.setPin('1234');
      service.setAutoLockMinutes(0);
      expect(service.lockIfIdle(10_000)).toBe(false);

      service.setAutoLockMinutes(1);
      expect(service.lockIfIdle(60)).toBe(true);
      expect(service.lockIfIdle(60)).toBe(false); // already locked: not reported again
    });

    it('keeps the setting across restarts and rejects values outside the list', async () => {
      await service.setPin('1234');
      service.setAutoLockMinutes(15);
      expect(restart().getStatus().autoLockMinutes).toBe(15);
      expect(() => service.setAutoLockMinutes(7)).toThrow(AppLockError);
      expect(() => service.setAutoLockMinutes(-1)).toThrow(AppLockError);
    });
  });

  it('"Lock now" does nothing when no PIN is set', () => {
    service.lock();
    expect(service.isLocked()).toBe(false);
    expect(service.getStatus().unlocked).toBe(true);
  });

  it('needs the current PIN to change or disable the lock', async () => {
    await service.setPin('1234');
    await expect(service.setPin('5555')).rejects.toThrow('Enter the current PIN');
    await expect(service.setPin('5555', '0000')).rejects.toThrow('Current PIN is incorrect');
    await expect(service.disable('')).rejects.toThrow('Enter the current PIN');
    await expect(service.disable('0000')).rejects.toThrow('Current PIN is incorrect');
    expect(service.getStatus().enabled).toBe(true);

    await service.setPin('5555', '1234');
    expect(await restart().verifyPin('5555')).toBe(true);
    expect(await restart().verifyPin('1234')).toBe(false);
  });

  it('removes the stored hash when disabled', async () => {
    await service.setPin('1234');
    await service.disable('1234');
    const row = db.prepare('SELECT pin_hash, salt FROM app_security WHERE id = 1').get();
    expect(row).toEqual({ pin_hash: '', salt: '' });
  });

  // --- Throttle ---

  it('locks out after repeated wrong PINs, and the lockout survives a restart', async () => {
    await service.setPin('1234');
    const s = restart();
    for (let i = 0; i < FREE_ATTEMPTS; i++) expect(await s.verifyPin('0000')).toBe(false);

    await expect(s.verifyPin('1234')).rejects.toBeInstanceOf(AppLockThrottledError);
    expect(s.getStatus().retryAfterSeconds).toBe(30);

    const after = restart();
    await expect(after.verifyPin('1234')).rejects.toBeInstanceOf(AppLockThrottledError);

    clock.advance(30);
    expect(await after.verifyPin('1234')).toBe(true);
    expect(after.getStatus().retryAfterSeconds).toBe(0);
  });

  it('counts wrong current PINs on change and disable towards the lockout', async () => {
    await service.setPin('1234');
    for (let i = 0; i < FREE_ATTEMPTS; i++) {
      await expect(service.disable('0000')).rejects.toThrow(AppLockError);
    }
    await expect(service.disable('1234')).rejects.toBeInstanceOf(AppLockThrottledError);
  });

  it('runs parallel guesses one at a time so the throttle applies to all of them', async () => {
    await service.setPin('1234');
    const s = restart();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => s.verifyPin(String(1000 + i))),
    );
    const checked = results.filter((r) => r.status === 'fulfilled');
    expect(checked).toHaveLength(FREE_ATTEMPTS);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(20 - FREE_ATTEMPTS);
  });

  it('doubles the lockout and caps it at 15 minutes', () => {
    expect(lockoutSeconds(FREE_ATTEMPTS - 1)).toBe(0);
    expect(lockoutSeconds(FREE_ATTEMPTS)).toBe(30);
    expect(lockoutSeconds(FREE_ATTEMPTS + 1)).toBe(60);
    expect(lockoutSeconds(FREE_ATTEMPTS + 10)).toBe(900);
  });

  // --- Hash upgrade ---

  it('upgrades a weaker stored hash on the next correct PIN', async () => {
    const weak = new AppLockService(db, clock, 10);
    await weak.setPin('1234');
    expect(db.prepare('SELECT pin_iterations FROM app_security WHERE id = 1').get()).toEqual({
      pin_iterations: 10,
    });

    const s = restart();
    expect(await s.verifyPin('1234')).toBe(true);
    expect(db.prepare('SELECT pin_iterations FROM app_security WHERE id = 1').get()).toEqual({
      pin_iterations: ITER,
    });
    expect(await restart().verifyPin('1234')).toBe(true);
  });
});
