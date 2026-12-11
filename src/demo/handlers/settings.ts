import type { RendererApi } from '../../preload';
import { ok, unavailable, wrap } from '../result';
import type { DemoStore } from '../store';

export function companyApi(store: DemoStore): RendererApi['company'] {
  return {
    get: () => wrap(() => ({ ...store.company, address: { ...store.company.address } })),
    save: (payload) =>
      wrap(() => {
        store.company = {
          ...payload,
          id: payload.id || store.company.id,
          address: { ...payload.address },
        };
        return { ...store.company, address: { ...store.company.address } };
      }),
  };
}

export function settingsApi(store: DemoStore): RendererApi['settings'] {
  return {
    get: () =>
      wrap(() => ({
        tax: { ...store.settings.tax },
        numbering: { ...store.settings.numbering },
        defaults: { ...store.settings.defaults },
      })),
    save: (payload) =>
      wrap(() => {
        store.settings = {
          tax: { ...payload.tax },
          numbering: { ...payload.numbering },
          defaults: { ...payload.defaults },
        };
        return true;
      }),
  };
}

export function onlineModeApi(store: DemoStore): RendererApi['onlineMode'] {
  // The demo never has an internet connection to offer.
  const status = () => ({ enabled: store.flags.onlineMode, internet: false });
  return {
    get: () => wrap(status),
    set: (enabled) =>
      wrap(() => {
        store.flags.onlineMode = enabled;
        return status();
      }),
  };
}

export function backupApi(): RendererApi['backup'] {
  return {
    create: () => Promise.resolve(ok({ backupDir: '(demo) nothing is saved' })),
    restore: () => unavailable('Restore is not available in the demo.'),
  };
}

export function shellApi(): RendererApi['shell'] {
  return { reveal: () => Promise.resolve(ok({ ok: true as const })) };
}
