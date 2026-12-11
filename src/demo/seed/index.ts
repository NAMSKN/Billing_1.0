import { mulberry32 } from '../ids';
import type { DemoStore } from '../store';
import { seedManufacturing } from './bom';
import { seedCashBook, seedCostCentres } from './cash';
import { seedCompany } from './company';
import { seedDocuments } from './documents';
import { seedParties } from './parties';
import { seedProducts } from './products';
import { seedOpeningStock, seedStockAdjustments } from './stock';

export const DEMO_SEED = 20260101;

/**
 * Fills an empty store with sample data. Names, amounts and order are the same
 * on every call for a given seed; only dates move with the injected clock.
 * Documents (orders, invoices, vouchers, challans) are created last, through the same
 * routines the screens use.
 */
export function seedStore(store: DemoStore, seed: number = DEMO_SEED): void {
  const rand = mulberry32(seed);
  seedCompany(store);
  seedParties(store, rand);
  seedProducts(store);
  seedOpeningStock(store);
  seedManufacturing(store);
  seedStockAdjustments(store);
  seedCashBook(store, rand);
  seedCostCentres(store);
  seedDocuments(store, seed);
}
