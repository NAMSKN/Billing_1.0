import type { RendererApi } from '../preload';
import { appApi } from './handlers/app';
import { appLockApi } from './handlers/appLock';
import { cashBookApi, costCentresApi } from './handlers/cash';
import { challansApi } from './handlers/challans';
import { dashboardApi } from './handlers/dashboard';
import { invoicesApi } from './handlers/invoices';
import { manufacturingApi } from './handlers/manufacturing';
import { ordersApi } from './handlers/orders';
import { customersApi, partiesApi } from './handlers/parties';
import { paymentsApi } from './handlers/payments';
import { pdfApi } from './handlers/pdf';
import { productsApi } from './handlers/products';
import { backupApi, companyApi, onlineModeApi, settingsApi, shellApi } from './handlers/settings';
import { inventoryApi, stockApi } from './handlers/stock';
import { runtimeIdGenerator, seededIdGenerator, type Clock, type IdGenerator } from './ids';
import { DEMO_SEED, seedStore } from './seed';
import { createDemoStore, type DemoStore } from './store';

export interface DemoApiOptions {
  clock?: Clock;
  /** Ids for records created after seeding. Defaults to crypto.randomUUID. */
  ids?: IdGenerator;
  /** Seed for the sample data. */
  seed?: number;
  /** false builds an empty store (tests). */
  withSeedData?: boolean;
}

export interface DemoApi {
  api: RendererApi;
  store: DemoStore;
}

/** Builds the in-memory store (seeded) and the window.api over it. No globals are touched. */
export function buildDemoApi(options: DemoApiOptions = {}): DemoApi {
  const seed = options.seed ?? DEMO_SEED;
  const seedIds = seededIdGenerator(seed);
  const runtimeIds = options.ids ?? runtimeIdGenerator;
  let seeding = true;
  const store = createDemoStore({
    clock: options.clock,
    ids: () => (seeding ? seedIds() : runtimeIds()),
  });
  if (options.withSeedData !== false) seedStore(store, seed);
  seeding = false;

  const api: RendererApi = {
    ...appApi(),
    company: companyApi(store),
    settings: settingsApi(store),
    customers: customersApi(store),
    invoices: invoicesApi(store),
    pdf: pdfApi(store),
    challans: challansApi(store),
    orders: ordersApi(store),
    payments: paymentsApi(store),
    backup: backupApi(),
    shell: shellApi(),
    parties: partiesApi(store),
    products: productsApi(store),
    dashboard: dashboardApi(store),
    stock: stockApi(store),
    onlineMode: onlineModeApi(store),
    inventory: inventoryApi(store),
    manufacturing: manufacturingApi(store),
    cashBook: cashBookApi(store),
    costCentres: costCentresApi(store),
    appLock: appLockApi(store),
  };
  return { api, store };
}

/** Assigns window.api. Must run before the renderer mounts. */
export function installDemoApi(options: DemoApiOptions = {}): DemoApi {
  const built = buildDemoApi(options);
  window.api = built.api;
  return built;
}
