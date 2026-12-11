import type { BomLine } from '@shared/domain/manufacturing';
import { recordProductionBatch } from '../handlers/manufacturing';
import { isoAt, shiftDays } from '../ids';
import type { DemoStore } from '../store';
import { findProduct } from './lookup';

interface RecipeSpec {
  product: string;
  lines: readonly { material: string; qty: string }[];
  batches: readonly { quantity: number; daysAgo: number; note: string }[];
}

const RECIPES: readonly RecipeSpec[] = [
  {
    product: 'Injection Mould - 2 Cavity (Bottle Cap)',
    lines: [
      { material: 'Mould Base Plate P20 (300x300x60)', qty: '1' },
      { material: 'Core Insert H13', qty: '2' },
      { material: 'Cavity Insert H13', qty: '2' },
      { material: 'Ejector Pin Set (12 pcs)', qty: '1' },
      { material: 'Guide Pillar & Bush Set', qty: '1' },
      { material: 'Hot Runner Nozzle', qty: '2' },
    ],
    batches: [{ quantity: 2, daysAgo: 70, note: 'First production run' }],
  },
  {
    product: 'Compression Mould - Switch Housing',
    lines: [
      { material: 'Mould Base Plate P20 (300x300x60)', qty: '1' },
      { material: 'Core Insert H13', qty: '1' },
      { material: 'Cavity Insert H13', qty: '1' },
      { material: 'Ejector Pin Set (12 pcs)', qty: '1' },
      { material: 'Guide Pillar & Bush Set', qty: '1' },
      { material: 'P20 Tool Steel Bar (100x100x300)', qty: '1' },
    ],
    batches: [{ quantity: 1, daysAgo: 45, note: 'Against order from Nashik Electricals' }],
  },
  {
    product: 'Die Casting Die - Gearbox Cover',
    lines: [
      { material: 'Mould Base Plate P20 (300x300x60)', qty: '1' },
      { material: 'H13 Tool Steel Block (150x150x200)', qty: '2' },
      { material: 'Core Insert H13', qty: '1' },
      { material: 'Cavity Insert H13', qty: '1' },
      { material: 'Ejector Pin Set (12 pcs)', qty: '2' },
      { material: 'Guide Pillar & Bush Set', qty: '1' },
    ],
    batches: [{ quantity: 1, daysAgo: 30, note: 'Trial batch' }],
  },
];

/** Bills of materials for the finished moulds, plus their past production batches. */
export function seedManufacturing(store: DemoStore): void {
  const now = store.clock.now();
  for (const recipe of RECIPES) {
    const product = findProduct(store, recipe.product);
    const lines: BomLine[] = recipe.lines.map((l) => ({
      productId: findProduct(store, l.material).id,
      qty: l.qty,
    }));
    store.boms.set(product.id, lines);
  }
  for (const recipe of RECIPES) {
    const product = findProduct(store, recipe.product);
    for (const batch of recipe.batches) {
      recordProductionBatch(
        store,
        {
          productId: product.id,
          quantity: batch.quantity,
          date: shiftDays(now, -batch.daysAgo),
          note: batch.note,
        },
        isoAt(now, -batch.daysAgo, '15:00:00'),
      );
    }
  }
}
