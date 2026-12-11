import { Money } from '@shared/domain/money';
import { isoAt } from '../ids';
import { adjustToFinal, postMovement } from '../stockLedger';
import type { DemoStore } from '../store';
import { findProduct } from './lookup';

/** Opening stock from each product's opening quantity, 120 days before today. */
export function seedOpeningStock(store: DemoStore): void {
  const at = isoAt(store.clock.now(), -120);
  const products = [...store.products.values()].filter(
    (p) => p.item_type === 'PRODUCT' && p.opening_qty !== null,
  );
  for (const product of products) {
    postMovement(store, {
      productId: product.id,
      delta: new Money(product.opening_qty ?? '0'),
      reason: 'OPENING',
      remarks: 'Opening Stock.',
      at,
    });
  }
}

/**
 * Manual stock corrections after production, timed in the recent past. Two of
 * them take a part under its low-stock alert so the low-stock flag shows.
 */
export function seedStockAdjustments(store: DemoStore): void {
  const now = store.clock.now();
  const corrections: { name: string; days: number; target: string; remarks: string }[] = [
    {
      name: 'Hot Runner Nozzle',
      days: -20,
      target: '5',
      remarks: 'Issued to trial floor, not yet booked',
    },
    {
      name: 'Ejector Pin Set (12 pcs)',
      days: -12,
      target: '35',
      remarks: 'Stock count correction',
    },
    { name: 'Wooden Packing Case', days: -6, target: '22', remarks: 'Damaged in handling' },
  ];
  for (const c of corrections) {
    const product = findProduct(store, c.name);
    // The ledger stamps adjustments with the clock; back-date the one it just wrote.
    const before = store.stockMovements.length;
    adjustToFinal(store, product.id, new Money(c.target), c.remarks);
    const written = store.stockMovements[before];
    if (written) written.created_at = isoAt(now, c.days, '11:30:00');
  }
}
