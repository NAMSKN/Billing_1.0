import { Money, toPaise, type MoneyValue } from '@shared/domain/money';
import {
  buildProduction,
  type BomLine,
  type ProductionBatchDto,
  type ProductWithBom,
} from '@shared/domain/manufacturing';
import type { ProductDto } from '@shared/productDto';
import type { RendererApi } from '../../preload';
import { DemoError, wrap } from '../result';
import { currentStock, postMovement } from '../stockLedger';
import type { DemoStore } from '../store';

const DECIMAL_TEXT = /^\d+(\.\d+)?$/;

function withBom(store: DemoStore, p: ProductDto, madeHere: boolean): ProductWithBom {
  return {
    id: p.id,
    name: p.name,
    unit: p.unit_of_measurement,
    stock: currentStock(store, p.id).toNumber(),
    purchase_price_paise: toPaise(p.purchase_price),
    sell_price_paise: toPaise(p.sell_price),
    madeHere,
    bom: madeHere ? (store.boms.get(p.id) ?? []) : undefined,
  };
}

function signed(value: number): MoneyValue {
  return new Money(String(value));
}

/** Builds a production batch, consuming raw materials and adding finished stock. */
export function recordProductionBatch(
  store: DemoStore,
  params: { productId: string; quantity: number; date: string; note?: string },
  /** ISO timestamp of the batch; defaults to now (seed data passes a past one). */
  recordedAt?: string,
): ProductionBatchDto {
  const catalog = [...store.products.values()].filter((p) => p.is_active);
  const target = catalog.find((p) => p.id === params.productId);
  if (!target) throw new DemoError('HANDLER_ERROR', 'Product not found in catalog');

  const stockMap = new Map(catalog.map((p) => [p.id, currentStock(store, p.id).toNumber()]));
  const batchId = store.newId();
  const built = buildProduction({
    product: withBom(store, target, true),
    qty: params.quantity,
    date: params.date,
    note: params.note,
    products: catalog.map((p) => withBom(store, p, p.id === target.id)),
    currentStockMap: stockMap,
    id: batchId,
  });
  if (built.error || !built.entry) {
    throw new DemoError('HANDLER_ERROR', built.error || 'Failed to construct production batch');
  }

  const entry = built.entry;
  const createdAt = recordedAt ?? store.clock.now().toISOString();
  const batch: ProductionBatchDto = {
    id: entry.id,
    productId: entry.productId,
    productName: entry.productName,
    unit: entry.unit,
    quantity: String(entry.qty),
    productionDate: entry.date,
    costRupees: signed(entry.cost).toFixed(2),
    note: entry.note,
    materials: entry.materials,
    createdAt,
  };
  store.batches.set(batch.id, batch);

  for (const m of entry.materials) {
    postMovement(store, {
      productId: m.productId,
      delta: signed(m.qtyUsed).negated(),
      reason: 'ADJUSTMENT',
      remarks: `Consumed for manufacturing ${entry.productName} x ${entry.qty}`,
      at: createdAt,
    });
  }
  postMovement(store, {
    productId: entry.productId,
    delta: signed(entry.qty),
    reason: 'ADJUSTMENT',
    remarks: `Manufactured from raw materials batch ${entry.id}`,
    at: createdAt,
  });
  return batch;
}

export function manufacturingApi(store: DemoStore): RendererApi['manufacturing'] {
  return {
    getBom: (productId) => wrap(() => (store.boms.get(productId) ?? []).map((l) => ({ ...l }))),
    saveBom: (payload) =>
      wrap(() => {
        const lines: BomLine[] = payload.lines.map((line) => {
          const qty = String(line.qty).trim();
          if (!DECIMAL_TEXT.test(qty)) throw new DemoError('VALIDATION', 'Quantity is invalid.');
          return { productId: line.productId, qty };
        });
        store.boms.set(payload.productId, lines);
        return true;
      }),
    recordProduction: (payload) => wrap(() => recordProductionBatch(store, payload)),
    listBatches: () =>
      wrap(() =>
        [...store.batches.values()].sort(
          (a, b) =>
            b.productionDate.localeCompare(a.productionDate) ||
            b.createdAt.localeCompare(a.createdAt),
        ),
      ),
    deleteBatch: (id) =>
      wrap(() => {
        const batch = store.batches.get(id);
        if (!batch) return false;
        for (const m of batch.materials) {
          postMovement(store, {
            productId: m.productId,
            delta: signed(m.qtyUsed),
            reason: 'ADJUSTMENT',
            remarks: `Restored: deleted production batch ${batch.id}`,
          });
        }
        postMovement(store, {
          productId: batch.productId,
          delta: new Money(batch.quantity).negated(),
          reason: 'ADJUSTMENT',
          remarks: `Deducted: deleted production batch ${batch.id}`,
        });
        store.batches.delete(id);
        return true;
      }),
  };
}
