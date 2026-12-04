/**
 * Manufacturing & Bill of Materials (BOM) Domain Engine.
 *
 * Implements recipe management, loop detection, unit costing,
 * shortage checks, and production batch calculation for mould manufacturing.
 *
 * Arithmetic is exact Decimal with the engine's ROUND_HALF_UP points
 * (quantity 3 dp, money 2 dp); results are returned as numbers that hold
 * those exact values.
 */
import { Money, fromPaise, quantizeMoney, quantizeQuantity, type MoneyValue } from './money';

export interface BomLine {
  productId: string;
  qty: string | number; // Quantity needed per 1 unit of finished product
}

export interface MaterialRequirement {
  productId: string;
  name: string;
  unit: string;
  qtyPerUnit: number;
  qtyUsed: number;
  stockBefore: number;
  stockAfter: number;
  rate: number;
  cost: number;
}

/**
 * Current stock per product id, from the stock list rows (decimal strings).
 * Quantities are exact at the 3-decimal quantity scale; a row whose quantity
 * cannot be read counts as 0 rather than breaking the whole map.
 */
export function currentStockMap(
  rows: readonly { product_id: string; current: string }[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    let qty = 0;
    try {
      qty = quantizeQuantity(new Money(row.current || '0')).toNumber();
    } catch {
      qty = 0;
    }
    map.set(row.product_id, qty);
  }
  return map;
}

/** A recorded production batch as sent to the renderer (decimal strings for amounts). */
export interface ProductionBatchDto {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: string;
  productionDate: string;
  costRupees: string;
  note: string;
  materials: MaterialRequirement[];
  createdAt: string;
}

export interface ProductionEntry {
  id: string;
  date: string;
  productId: string;
  productName: string;
  unit: string;
  qty: number;
  note: string;
  materials: MaterialRequirement[];
  cost: number;
  createdAt: string;
}

export interface ProductWithBom {
  id: string;
  name: string;
  unit?: string;
  unit_of_measurement?: string;
  stock?: number | string;
  purchase_price_paise?: number;
  sell_price_paise?: number;
  madeHere?: boolean;
  bom?: BomLine[];
}

/** Quantity to 3 decimals, ROUND_HALF_UP on the exact decimal value. */
export function roundQty(qty: number): number {
  if (!Number.isFinite(qty)) return qty;
  return quantizeQuantity(String(qty)).toNumber();
}

/**
 * Exact decimal for a number or numeric string (0 when not numeric).
 * String(0.1) is "0.1", so values typed or stored with few decimals are exact.
 */
function dec(value: number | string | undefined | null): MoneyValue {
  const n = Number(value);
  return Number.isFinite(n) ? new Money(String(value).trim() === '' ? 0 : String(n)) : new Money(0);
}

/** Purchase price in rupees from integer paise (exact). */
function priceOf(p: ProductWithBom | undefined): MoneyValue {
  const paise = Number(p?.purchase_price_paise);
  return Number.isSafeInteger(paise) ? fromPaise(paise) : new Money(0);
}

const byId = (products: ProductWithBom[]) => new Map(products.map((p) => [p.id, p]));

/** Detects circular reference loops in BOM recipes (e.g. A uses B, B uses A). */
export function findBomLoop(productId: string, bom: BomLine[], products: ProductWithBom[]): string {
  const map = byId(products);
  const nameOf = (id: string) => map.get(id)?.name || id;
  const listOf = (id: string): BomLine[] =>
    (id === productId ? bom : map.get(id)?.madeHere ? map.get(id)?.bom : null) || [];

  const walk = (id: string, path: string[]): string[] | null => {
    for (const line of listOf(id)) {
      const next = line?.productId;
      if (!next) continue;
      if (next === productId) return [...path, next];
      if (path.includes(next)) continue;
      const found = walk(next, [...path, next]);
      if (found) return found;
    }
    return null;
  };

  const loop = walk(productId, [productId]);
  return loop ? loop.map(nameOf).join(' -> ') : '';
}

/** Validates BOM list; returns error message or empty string if valid. */
export function bomError(productId: string, bom: BomLine[], products: ProductWithBom[]): string {
  const map = byId(products);
  if (!bom || !bom.length) return 'Add at least one raw material.';

  const seen = new Set<string>();
  for (const line of bom) {
    if (!line.productId) return 'Choose a product for every raw material line.';
    const m = map.get(line.productId);
    if (!m) return 'Product not found in catalog.';
    if (productId && line.productId === productId) {
      return `${m.name} cannot be a raw material of itself.`;
    }
    if (seen.has(line.productId)) {
      return `${m.name} is in the list twice. Combine the quantities on one line.`;
    }
    seen.add(line.productId);
    const q = Number(line.qty);
    if (!Number.isFinite(q) || q <= 0) {
      return `Quantity of ${m.name} must be greater than 0.`;
    }
  }

  const loop = productId ? findBomLoop(productId, bom, products) : '';
  if (loop) return `Circular loop detected: ${loop}. Remove circular dependency.`;

  return '';
}

/** Calculates estimated manufacturing cost of 1 unit from raw material purchase prices. */
export function unitCost(
  product: ProductWithBom | undefined,
  products: ProductWithBom[],
  seen = new Set<string>(),
): number {
  return unitCostDec(product, products, seen).toNumber();
}

function unitCostDec(
  product: ProductWithBom | undefined,
  products: ProductWithBom[],
  seen: Set<string>,
): MoneyValue {
  if (!product?.madeHere || !product.bom?.length || seen.has(product.id)) {
    return priceOf(product);
  }

  const map = byId(products);
  const next = new Set([...seen, product.id]);

  let total = new Money(0);
  for (const line of product.bom) {
    const m = map.get(line.productId);
    if (!m) continue;
    const own = priceOf(m);
    const price = own.greaterThan(0) ? own : unitCostDec(m, products, next);
    total = total.plus(price.times(dec(line.qty)));
  }
  return quantizeMoney(total);
}

/** Computes stock requirements and impact for manufacturing `qty` units. */
export function materialsNeeded(
  product: ProductWithBom,
  qty: number,
  products: ProductWithBom[],
  currentStockMap: Map<string, number> = new Map(),
): MaterialRequirement[] {
  const map = byId(products);
  const made = dec(qty);

  return (product?.bom || []).map((line) => {
    const m = map.get(line.productId);
    const name = m?.name || '(Deleted product)';
    const unit = m?.unit || m?.unit_of_measurement || 'NOS';
    const perUnit = dec(line.qty);
    const used = quantizeQuantity(perUnit.times(made));
    const before = quantizeQuantity(dec(currentStockMap.get(line.productId) ?? m?.stock ?? 0));
    const after = before.minus(used);
    const own = priceOf(m);
    const rate = own.greaterThan(0) ? own : m ? unitCostDec(m, products, new Set()) : new Money(0);
    const cost = quantizeMoney(rate.times(used));

    return {
      productId: line.productId,
      name,
      unit,
      qtyPerUnit: perUnit.toNumber(),
      qtyUsed: used.toNumber(),
      stockBefore: before.toNumber(),
      stockAfter: after.toNumber(),
      rate: rate.toNumber(),
      cost: cost.toNumber(),
    };
  });
}

/** Identifies raw material shortages where workshop stock would go below 0. */
export function shortages(materials: MaterialRequirement[]): MaterialRequirement[] {
  return materials.filter((m) => m.stockAfter < 0);
}

/** Validates and constructs a production entry ready for recording. */
export function buildProduction(params: {
  product: ProductWithBom | undefined;
  qty: number;
  date: string;
  note?: string;
  products: ProductWithBom[];
  currentStockMap?: Map<string, number>;
  id?: string;
}): { entry?: ProductionEntry; error?: string } {
  const {
    product,
    qty,
    date,
    note = '',
    products,
    currentStockMap,
    id = `mfg_${Date.now()}`,
  } = params;
  const made = roundQty(Number(qty));

  if (!product) return { error: 'Select the finished mould / product to manufacture.' };
  if (!product.madeHere)
    return { error: `${product.name} is not marked as "Made here from raw materials".` };
  if (!Number.isFinite(made) || made <= 0)
    return { error: 'Quantity made must be greater than 0.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')))
    return { error: 'Enter a valid date (YYYY-MM-DD).' };

  const err = bomError(product.id, product.bom || [], products);
  if (err) return { error: `${product.name}: ${err}` };

  const materials = materialsNeeded(product, made, products, currentStockMap);
  // Each material cost is already exact to the paisa; sum them exactly.
  const totalCost = materials.reduce((s, m) => s.plus(String(m.cost)), new Money(0)).toNumber();

  return {
    entry: {
      id,
      date,
      productId: product.id,
      productName: product.name,
      unit: product.unit || product.unit_of_measurement || 'NOS',
      qty: made,
      note: String(note || '').trim(),
      materials,
      cost: totalCost,
      createdAt: new Date().toISOString(),
    },
  };
}
