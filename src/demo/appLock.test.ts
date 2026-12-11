import { describe, expect, it } from 'vitest';
import { lockoutSeconds } from './handlers/appLock';
import { buildDemoApi } from './mockApi';
import { fixedClock, seededIdGenerator, type Clock } from './ids';
import { data, failure, testDemo } from './testSupport';

describe('app lock', () => {
  it('starts with no PIN and everything unlocked', async () => {
    const { api } = testDemo({ withSeedData: false });
    expect(await data(api.appLock.getStatus())).toEqual({
      enabled: false,
      length: 4,
      autoLockMinutes: 5,
      unlocked: true,
      retryAfterSeconds: 0,
    });
  });

  it('sets a PIN, locks, and unlocks only with the right PIN', async () => {
    const { api } = testDemo({ withSeedData: false });
    expect(await data(api.appLock.setPin('123456'))).toBe(true);
    expect(await data(api.appLock.getStatus())).toMatchObject({
      enabled: true,
      length: 6,
      unlocked: true,
    });

    await data(api.appLock.lock());
    expect((await data(api.appLock.getStatus())).unlocked).toBe(false);
    expect(await data(api.appLock.verifyPin('000000'))).toBe(false);
    expect(await data(api.appLock.verifyPin('123456'))).toBe(true);
    expect((await data(api.appLock.getStatus())).unlocked).toBe(true);
  });

  it('validates the PIN length and digits', async () => {
    const { api } = testDemo({ withSeedData: false });
    for (const bad of ['123', '123456789', 'abcd']) {
      const error = await failure(api.appLock.setPin(bad));
      expect(error).toMatchObject({ code: 'VALIDATION', message: 'PIN must be 4 to 8 digits' });
    }
  });

  it('needs the current PIN to change or disable the PIN', async () => {
    const { api } = testDemo({ withSeedData: false });
    await data(api.appLock.setPin('1234'));

    expect((await failure(api.appLock.setPin('5678'))).message).toBe('Enter the current PIN');
    expect((await failure(api.appLock.setPin('5678', '9999'))).message).toBe(
      'Current PIN is incorrect',
    );
    expect(await data(api.appLock.setPin('5678', '1234'))).toBe(true);

    expect((await failure(api.appLock.disable(''))).message).toBe('Enter the current PIN');
    expect(await data(api.appLock.disable('5678'))).toBe(true);
    expect((await data(api.appLock.getStatus())).enabled).toBe(false);
  });

  it('throttles after five wrong PINs until the clock moves on', async () => {
    let nowMs = Date.parse('2026-06-15T10:00:00.000Z');
    const clock: Clock = { now: () => new Date(nowMs) };
    const { api } = buildDemoApi({ clock, ids: seededIdGenerator(1), withSeedData: false });
    await data(api.appLock.setPin('1234'));
    await data(api.appLock.lock());

    for (let i = 0; i < 5; i += 1) {
      expect(await data(api.appLock.verifyPin('0000'))).toBe(false);
    }
    const locked = await failure(api.appLock.verifyPin('1234'));
    expect(locked.code).toBe('LOCKED_OUT');
    expect((await data(api.appLock.getStatus())).retryAfterSeconds).toBe(30);

    nowMs += 31_000;
    expect(await data(api.appLock.verifyPin('1234'))).toBe(true);
  });

  it('grows the lockout from 30 seconds to a 15 minute cap', () => {
    expect([4, 5, 6, 7].map(lockoutSeconds)).toEqual([0, 30, 60, 120]);
    expect(lockoutSeconds(40)).toBe(900);
  });

  it('accepts only the offered auto-lock choices', async () => {
    const { api } = testDemo({ withSeedData: false });
    expect(await data(api.appLock.setAutoLock(10))).toBe(true);
    expect((await data(api.appLock.getStatus())).autoLockMinutes).toBe(10);
    expect((await failure(api.appLock.setAutoLock(7))).code).toBe('VALIDATION');
  });

  it('returns a working unsubscribe from onLocked', () => {
    const { api, store } = testDemo({ withSeedData: false });
    const off = api.appLock.onLocked(() => undefined);
    expect(store.appLock.listeners.size).toBe(1);
    off();
    expect(store.appLock.listeners.size).toBe(0);
  });
});

describe('company, settings and switches', () => {
  it('saves company and settings and reads them back', async () => {
    const { api } = testDemo();
    const company = await data(api.company.get());
    if (!company) throw new Error('seed has no company');
    expect(company.gstin).toBe('27AABCS4521M1ZP');
    const saved = await data(api.company.save({ ...company, phone: '000' }));
    expect(saved.phone).toBe('000');
    expect((await data(api.company.get()))?.phone).toBe('000');

    const settings = await data(api.settings.get());
    expect(settings.tax).toEqual({
      total_rate: '18',
      cgst_rate: '9',
      sgst_rate: '9',
      igst_rate: '18',
    });
    await data(
      api.settings.save({ ...settings, numbering: { ...settings.numbering, prefix: 'XY' } }),
    );
    expect((await data(api.settings.get())).numbering.prefix).toBe('XY');
  });

  it('keeps online mode off and never reports internet', async () => {
    const { api } = testDemo({ withSeedData: false });
    expect(await data(api.onlineMode.get())).toEqual({ enabled: false, internet: false });
    expect(await data(api.onlineMode.set(true))).toEqual({ enabled: true, internet: false });
  });

  it('answers app info and backup honestly', async () => {
    const { api } = testDemo({ withSeedData: false });
    expect((await data(api.appInfo())).name).toBe('Moulder Billing (Demo)');
    expect(await data(api.ping())).toBe('pong');
    expect(await data(api.backup.create())).toEqual({ backupDir: '(demo) nothing is saved' });
    const restore = await failure(api.backup.restore());
    expect(restore).toMatchObject({ code: 'DEMO_UNAVAILABLE' });
    expect(restore.message).toContain('Restore is not available');
  });

  it('serves the document namespaces (empty on an unseeded store)', async () => {
    const { api } = testDemo({ withSeedData: false });
    expect(await data(api.invoices.listSummaries())).toEqual([]);
    expect((await data(api.dashboard.report())).has_data).toBe(false);
  });

  it('builds every RendererApi namespace', () => {
    const { api } = testDemo({ withSeedData: false });
    expect(Object.keys(api).sort()).toEqual(
      [
        'appInfo',
        'appLock',
        'backup',
        'calcPreview',
        'cashBook',
        'challans',
        'clipboardWrite',
        'company',
        'costCentres',
        'customers',
        'dashboard',
        'inventory',
        'invoices',
        'logRendererError',
        'manufacturing',
        'onlineMode',
        'orders',
        'parties',
        'payments',
        'pdf',
        'ping',
        'products',
        'settings',
        'shell',
        'stock',
      ].sort(),
    );
  });
});

describe('seed data', () => {
  const snapshot = (clockIso: string) => {
    const { store } = buildDemoApi({ clock: fixedClock(clockIso), ids: seededIdGenerator(5) });
    return JSON.stringify({
      company: store.company,
      settings: store.settings,
      parties: [...store.parties],
      partyGroups: [...store.partyGroups],
      products: [...store.products],
      productGroups: [...store.productGroups],
      stock: store.stockMovements,
      cash: [...store.cashEntries],
      centres: [...store.costCentres],
      boms: [...store.boms],
      batches: [...store.batches],
    });
  };

  it('is identical for two stores seeded the same way', () => {
    expect(snapshot('2026-06-15T10:00:00.000Z')).toBe(snapshot('2026-06-15T10:00:00.000Z'));
  });

  it('keeps names, amounts and ids when only the date moves', () => {
    const strip = (json: string) => json.replace(/\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?/g, 'D');
    expect(strip(snapshot('2026-06-15T10:00:00.000Z'))).toBe(
      strip(snapshot('2027-01-20T10:00:00.000Z')),
    );
  });

  it('contains the sample data the screens expect', () => {
    const { store } = buildDemoApi({ clock: fixedClock('2026-06-15T10:00:00.000Z') });
    expect(store.parties.size).toBeGreaterThanOrEqual(12);
    expect(store.products.size).toBeGreaterThanOrEqual(15);
    expect(store.costCentres.size).toBe(4);
    expect(store.boms.size).toBe(3);
    expect(store.batches.size).toBe(3);
    expect(store.cashEntries.size).toBeGreaterThan(10);
    expect(store.company.address.state_code).toBe('27');
  });
});
