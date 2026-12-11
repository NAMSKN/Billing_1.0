import { Money, type MoneyValue } from '@shared/domain/money';
import type { StockAdjustRequest, StockLogEntryDto } from '@shared/stockDto';
import type { RendererApi } from '../../preload';
import { DemoError, ok, unavailable, wrap } from '../result';
import { adjustToFinal, currentStock, trimQuantity } from '../stockLedger';
import type { DemoStore } from '../store';

const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;

function parseTarget(store: DemoStore, entry: StockAdjustRequest): { id: string; qty: MoneyValue } {
  const product = store.products.get(entry.product_id);
  if (!product) throw new DemoError('VALIDATION', 'Product id is invalid.');
  const text = (entry.final_qty ?? '').trim() || '0';
  if (!DECIMAL_TEXT.test(text)) {
    throw new DemoError('VALIDATION', 'Final quantity must be a number.');
  }
  if ((entry.remarks ?? '').length > 500) {
    throw new DemoError('VALIDATION', 'Remarks must be at most 500 characters.');
  }
  return { id: product.id, qty: new Money(text) };
}

export function stockApi(store: DemoStore): RendererApi['stock'] {
  const logOf = (payload: { product_id: string; from?: string; to?: string }) => {
    const product = store.products.get(payload.product_id);
    const rows = store.stockMovements
      .filter((m) => m.product_id === payload.product_id)
      .filter((m) => !payload.from || m.created_at.slice(0, 10) >= payload.from.slice(0, 10))
      .filter((m) => !payload.to || m.created_at.slice(0, 10) <= payload.to.slice(0, 10))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const entries: StockLogEntryDto[] = rows.map((m) => {
      const delta = new Money(m.delta);
      const isIn = !delta.isNegative();
      const info =
        m.reason === 'OPENING'
          ? 'Opening Stock.'
          : m.remarks || m.reason.charAt(0) + m.reason.slice(1).toLowerCase();
      return {
        date: m.created_at.slice(0, 10),
        info,
        company_name: '',
        doc_no: '',
        unit_price: '',
        stock_in: isIn ? trimQuantity(delta) : '',
        stock_out: isIn ? '' : trimQuantity(delta.abs()),
        uom: product?.unit_of_measurement ?? '',
      };
    });
    return {
      product_name: product?.name ?? '',
      unit: product?.unit_of_measurement ?? '',
      entries,
    };
  };

  return {
    list: () =>
      wrap(() =>
        [...store.products.values()]
          .filter((p) => p.is_active && p.item_type === 'PRODUCT')
          .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
          .map((p) => {
            const current = currentStock(store, p.id);
            const low = p.low_stock_alert;
            return {
              product_id: p.id,
              name: p.name,
              group_name: p.product_group_id
                ? (store.productGroups.get(p.product_group_id)?.name ?? '')
                : '',
              unit: p.unit_of_measurement,
              current: current.toString(),
              low_stock_alert: low,
              is_low: low !== null && current.lessThanOrEqualTo(new Money(low)),
            };
          }),
      ),
    adjust: (payload) =>
      wrap(() => {
        const target = parseTarget(store, payload);
        const result = adjustToFinal(store, target.id, target.qty, payload.remarks ?? '');
        return { adjusted: result.changed ? 1 : 0, unchanged: result.changed ? 0 : 1 };
      }),
    adjustMany: (payload) =>
      wrap(() => {
        // Validate every row first so a bad row changes nothing (the real call is atomic).
        const targets = payload.entries.map((entry) => ({ entry, ...parseTarget(store, entry) }));
        let adjusted = 0;
        let unchanged = 0;
        for (const t of targets) {
          const result = adjustToFinal(store, t.id, t.qty, t.entry.remarks ?? '');
          if (result.changed) adjusted += 1;
          else unchanged += 1;
        }
        return { adjusted, unchanged };
      }),
    log: (payload) => wrap(() => logOf(payload)),
    bulkExport: () => Promise.resolve(ok('Demo - not saved (stock.xlsx)')),
    bulkImportPreview: () => unavailable('Excel import is not available in the demo.'),
    bulkImportCommit: () => unavailable('Excel import is not available in the demo.'),
    logExport: (payload) => {
      const name = store.products.get(payload.product_id)?.name ?? 'product';
      const slug = name.replace(/[^a-z0-9]+/gi, '_');
      return Promise.resolve(ok(`Demo - not saved (product_log_${slug}.xlsx)`));
    },
  };
}

export function inventoryApi(store: DemoStore): RendererApi['inventory'] {
  return {
    get: () => wrap(() => store.flags.inventoryOn),
    set: (enabled) =>
      wrap(() => {
        store.flags.inventoryOn = enabled;
        return store.flags.inventoryOn;
      }),
  };
}
