import { Money, quantizeQuantity, type MoneyValue } from '@shared/domain/money';
import type { DemoStore, StockMovement } from './store';

/**
 * Stock ledger over the in-memory movements. Current stock is derived (sum of
 * movement deltas), never stored, exactly like the real stock service.
 */

export function currentStock(store: DemoStore, productId: string): MoneyValue {
  let total = new Money(0);
  for (const m of store.stockMovements) {
    if (m.product_id === productId) total = total.plus(m.delta);
  }
  return quantizeQuantity(total);
}

export function postMovement(
  store: DemoStore,
  entry: {
    productId: string;
    delta: MoneyValue;
    reason: StockMovement['reason'];
    remarks: string;
    /** ISO timestamp; defaults to now. */
    at?: string;
  },
): void {
  store.stockMovements.push({
    id: store.newId(),
    product_id: entry.productId,
    delta: quantizeQuantity(entry.delta).toFixed(3),
    reason: entry.reason,
    remarks: entry.remarks.trim(),
    created_at: entry.at ?? store.clock.now().toISOString(),
  });
}

export interface AdjustOutcome {
  changed: boolean;
  previous: MoneyValue;
  final: MoneyValue;
  delta: MoneyValue;
}

/** Sets stock to an absolute target by posting one ADJUSTMENT for the difference. */
export function adjustToFinal(
  store: DemoStore,
  productId: string,
  finalQty: MoneyValue,
  remarks: string,
): AdjustOutcome {
  const previous = currentStock(store, productId);
  const final = quantizeQuantity(finalQty);
  const delta = final.minus(previous);
  const changed = !delta.isZero();
  if (changed) postMovement(store, { productId, delta, reason: 'ADJUSTMENT', remarks });
  return { changed, previous, final, delta };
}

/** A quantity string trimmed of trailing zeros ("12.5", "3"). */
export function trimQuantity(value: MoneyValue | string): string {
  return quantizeQuantity(new Money(value)).toString();
}
