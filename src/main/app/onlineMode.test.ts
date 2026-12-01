import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { connectMemory } from '../db/connection';
import { buildApplicationFromDb, type Application } from './composition';

let app: Application;

beforeEach(() => {
  app = buildApplicationFromDb(connectMemory());
});
afterEach(() => app.close());

describe('online mode setting', () => {
  it('is off by default so the app stays offline', () => {
    expect(app.settingsService.isOnlineModeEnabled()).toBe(false);
  });

  it('turns on and off, independent of the inventory switch', () => {
    app.settingsService.setOnlineModeEnabled(true);
    expect(app.settingsService.isOnlineModeEnabled()).toBe(true);
    expect(app.settingsService.isInventoryEnabled()).toBe(false);

    app.settingsService.setOnlineModeEnabled(false);
    expect(app.settingsService.isOnlineModeEnabled()).toBe(false);
  });
});
