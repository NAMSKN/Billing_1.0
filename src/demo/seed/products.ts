import { Money, quantizeMoney } from '@shared/domain/money';
import type { ItemType } from '@shared/domain/product';
import { createProductGroup, saveProductRecord } from '../handlers/products';
import { blankProductDto } from '../productModel';
import type { DemoStore } from '../store';

type GroupName =
  'Mould Components' | 'Raw Material' | 'Finished Moulds' | 'Machining Services' | 'Charges';

interface ProductSpec {
  name: string;
  type: ItemType;
  group: GroupName;
  hsn: string;
  unit: 'nos' | 'mm' | 'cm' | 'inch';
  tax: string;
  sell: string;
  purchase: string;
  /** Opening stock (products only). */
  opening?: string;
  low?: string;
  manufactured?: boolean;
  note?: string;
}

const PRODUCTS: readonly ProductSpec[] = [
  {
    name: 'Mould Base Plate P20 (300x300x60)',
    type: 'PRODUCT',
    group: 'Mould Components',
    hsn: '7228',
    unit: 'nos',
    tax: '18',
    sell: '18500.00',
    purchase: '14200.00',
    opening: '12',
    low: '4',
  },
  {
    name: 'Core Insert H13',
    type: 'PRODUCT',
    group: 'Mould Components',
    hsn: '8207',
    unit: 'nos',
    tax: '18',
    sell: '9800.00',
    purchase: '7000.00',
    opening: '20',
    low: '5',
  },
  {
    name: 'Cavity Insert H13',
    type: 'PRODUCT',
    group: 'Mould Components',
    hsn: '8207',
    unit: 'nos',
    tax: '18',
    sell: '10400.00',
    purchase: '7400.00',
    opening: '20',
    low: '5',
  },
  {
    name: 'Ejector Pin Set (12 pcs)',
    type: 'PRODUCT',
    group: 'Mould Components',
    hsn: '8466',
    unit: 'nos',
    tax: '18',
    sell: '1450.00',
    purchase: '980.00',
    opening: '150',
    low: '40',
  },
  {
    name: 'Hot Runner Nozzle',
    type: 'PRODUCT',
    group: 'Mould Components',
    hsn: '8480',
    unit: 'nos',
    tax: '18',
    sell: '6200.00',
    purchase: '4300.00',
    opening: '14',
    low: '6',
  },
  {
    name: 'Guide Pillar & Bush Set',
    type: 'PRODUCT',
    group: 'Mould Components',
    hsn: '8483',
    unit: 'nos',
    tax: '18',
    sell: '2350.00',
    purchase: '1600.00',
    opening: '40',
    low: '10',
  },
  {
    name: 'P20 Tool Steel Bar (100x100x300)',
    type: 'PRODUCT',
    group: 'Raw Material',
    hsn: '7228',
    unit: 'nos',
    tax: '18',
    sell: '5400.00',
    purchase: '4300.00',
    opening: '30',
    low: '8',
  },
  {
    name: 'H13 Tool Steel Block (150x150x200)',
    type: 'PRODUCT',
    group: 'Raw Material',
    hsn: '7228',
    unit: 'nos',
    tax: '18',
    sell: '9200.00',
    purchase: '7600.00',
    opening: '30',
    low: '8',
  },
  {
    name: 'Wooden Packing Case',
    type: 'PRODUCT',
    group: 'Raw Material',
    hsn: '4415',
    unit: 'nos',
    tax: '12',
    sell: '1800.00',
    purchase: '1200.00',
    opening: '25',
    low: '10',
  },
  {
    name: 'Injection Mould - 2 Cavity (Bottle Cap)',
    type: 'PRODUCT',
    group: 'Finished Moulds',
    hsn: '8480',
    unit: 'nos',
    tax: '18',
    sell: '285000.00',
    purchase: '0.00',
    manufactured: true,
    low: '1',
    note: 'Made in house from the bill of materials.',
  },
  {
    name: 'Compression Mould - Switch Housing',
    type: 'PRODUCT',
    group: 'Finished Moulds',
    hsn: '8480',
    unit: 'nos',
    tax: '18',
    sell: '195000.00',
    purchase: '0.00',
    manufactured: true,
    low: '1',
  },
  {
    name: 'Die Casting Die - Gearbox Cover',
    type: 'PRODUCT',
    group: 'Finished Moulds',
    hsn: '8480',
    unit: 'nos',
    tax: '18',
    sell: '340000.00',
    purchase: '0.00',
    manufactured: true,
    low: '1',
  },
  {
    name: 'CNC Machining Job Work',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '18',
    sell: '1800.00',
    purchase: '0.00',
  },
  {
    name: 'VMC Machining Job Work',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '18',
    sell: '1200.00',
    purchase: '0.00',
  },
  {
    name: 'EDM Job Work',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '18',
    sell: '2400.00',
    purchase: '0.00',
  },
  {
    name: 'Wire-cut Job Work',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '18',
    sell: '1600.00',
    purchase: '0.00',
  },
  {
    name: 'Mirror Polishing',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '12',
    sell: '950.00',
    purchase: '0.00',
  },
  {
    name: 'Mould Trial & Tuning',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '18',
    sell: '7500.00',
    purchase: '0.00',
  },
  {
    name: 'Heat Treatment Job Work',
    type: 'SERVICE',
    group: 'Machining Services',
    hsn: '9988',
    unit: 'nos',
    tax: '5',
    sell: '650.00',
    purchase: '0.00',
  },
  {
    name: 'Packing & Forwarding',
    type: 'ADDITIONAL_CHARGES',
    group: 'Charges',
    hsn: '9965',
    unit: 'nos',
    tax: '18',
    sell: '1500.00',
    purchase: '0.00',
  },
  {
    name: 'Freight Charges',
    type: 'ADDITIONAL_CHARGES',
    group: 'Charges',
    hsn: '9965',
    unit: 'nos',
    tax: '18',
    sell: '2500.00',
    purchase: '0.00',
  },
];

/** The price shown "incl. tax" (display only; the engine never derives from it). */
function inclusive(price: string, taxRate: string): string {
  return quantizeMoney(new Money(price).times(new Money(100).plus(taxRate)).dividedBy(100)).toFixed(
    2,
  );
}

/** Products, services and charges saved through the real product rules. */
export function seedProducts(store: DemoStore): void {
  const now = store.clock.now().toISOString();
  const groups = new Map<GroupName, string>();
  for (const name of [
    'Mould Components',
    'Raw Material',
    'Finished Moulds',
    'Machining Services',
    'Charges',
  ] as const) {
    groups.set(name, createProductGroup(store, name).id);
  }

  for (const spec of PRODUCTS) {
    saveProductRecord(store, {
      ...blankProductDto(now),
      item_type: spec.type,
      name: spec.name,
      note: spec.note ?? '',
      hsn_sac_code: spec.hsn,
      unit_of_measurement: spec.unit,
      tax_rate: spec.tax,
      sell_price: spec.sell,
      sell_price_incl_tax: inclusive(spec.sell, spec.tax),
      purchase_price: spec.purchase,
      purchase_price_incl_tax: inclusive(spec.purchase, spec.tax),
      opening_qty: spec.opening ?? null,
      low_stock_alert: spec.low ?? null,
      product_group_id: groups.get(spec.group) ?? null,
      is_manufactured: spec.manufactured === true,
    });
  }
}
