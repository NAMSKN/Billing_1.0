import { Money } from '@shared/domain/money';
import { StockType, tracksStock, type Product } from '@shared/domain/product';
import type { ProductDto } from '@shared/productDto';

/** Product <-> DTO conversions (port of the main-process mappers; money as strings). */

/** Trims and normalizes a submitted DTO into a domain Product, like ProductService.assemble. */
export function assembleProduct(
  d: ProductDto,
  meta: { id: string; is_active: boolean; created_at: string; updated_at: string },
): Product {
  const dec = (s: string) => new Money(s || '0');
  const stocks = tracksStock(d.item_type);
  return {
    id: meta.id,
    item_type: d.item_type,
    name: d.name.trim(),
    note: d.note.trim(),
    barcode_no: d.barcode_no.trim(),
    hsn_sac_code: d.hsn_sac_code.trim(),
    unit_of_measurement: d.unit_of_measurement.trim(),
    tax_rate: dec(d.tax_rate),
    cess_percent: dec(d.cess_percent),
    cess_type: d.cess_type,
    cess_amount: dec(d.cess_amount),
    no_itc: d.no_itc,
    sell_price: dec(d.sell_price),
    sell_price_incl_tax: dec(d.sell_price_incl_tax),
    sale_discount_type: d.sale_discount_type,
    sale_discount_value: dec(d.sale_discount_value),
    purchase_price: dec(d.purchase_price),
    purchase_price_incl_tax: dec(d.purchase_price_incl_tax),
    purchase_discount_type: d.purchase_discount_type,
    purchase_discount_value: dec(d.purchase_discount_value),
    // Services / additional charges never carry stock.
    stock_type: stocks ? d.stock_type : StockType.NORMAL,
    opening_qty: stocks && d.opening_qty ? new Money(d.opening_qty) : null,
    low_stock_alert: stocks && d.low_stock_alert ? new Money(d.low_stock_alert) : null,
    product_group_id: d.product_group_id,
    image_asset_id: d.image_asset_id,
    is_manufactured: d.is_manufactured,
    is_sellable: d.is_sellable,
    visible_on_documents: d.visible_on_documents,
    is_active: meta.is_active,
    created_at: meta.created_at,
    updated_at: meta.updated_at,
  };
}

/** An empty product; callers overwrite the fields they have. */
export function blankProductDto(now: string): ProductDto {
  return {
    id: '',
    item_type: 'PRODUCT',
    name: '',
    note: '',
    barcode_no: '',
    hsn_sac_code: '',
    unit_of_measurement: 'nos',
    tax_rate: '18',
    cess_percent: '0',
    cess_type: 'FIXED',
    cess_amount: '0.00',
    no_itc: false,
    sell_price: '0.00',
    sell_price_incl_tax: '0.00',
    sale_discount_type: 'PERCENTAGE',
    sale_discount_value: '0',
    purchase_price: '0.00',
    purchase_price_incl_tax: '0.00',
    purchase_discount_type: 'PERCENTAGE',
    purchase_discount_value: '0',
    stock_type: 'NORMAL',
    opening_qty: null,
    low_stock_alert: null,
    product_group_id: null,
    image_asset_id: null,
    is_manufactured: false,
    is_sellable: true,
    visible_on_documents: true,
    is_active: true,
    created_at: now,
    updated_at: now,
  };
}

export function productToDto(p: Product, groupName?: string): ProductDto {
  return {
    id: p.id,
    item_type: p.item_type,
    name: p.name,
    note: p.note,
    barcode_no: p.barcode_no,
    hsn_sac_code: p.hsn_sac_code,
    unit_of_measurement: p.unit_of_measurement,
    tax_rate: p.tax_rate.toString(),
    cess_percent: p.cess_percent.toString(),
    cess_type: p.cess_type,
    cess_amount: p.cess_amount.toFixed(2),
    no_itc: p.no_itc,
    sell_price: p.sell_price.toFixed(2),
    sell_price_incl_tax: p.sell_price_incl_tax.toFixed(2),
    sale_discount_type: p.sale_discount_type,
    sale_discount_value: p.sale_discount_value.toString(),
    purchase_price: p.purchase_price.toFixed(2),
    purchase_price_incl_tax: p.purchase_price_incl_tax.toFixed(2),
    purchase_discount_type: p.purchase_discount_type,
    purchase_discount_value: p.purchase_discount_value.toString(),
    stock_type: p.stock_type,
    opening_qty: p.opening_qty ? p.opening_qty.toString() : null,
    low_stock_alert: p.low_stock_alert ? p.low_stock_alert.toString() : null,
    product_group_id: p.product_group_id,
    image_asset_id: p.image_asset_id,
    is_manufactured: p.is_manufactured,
    is_sellable: p.is_sellable,
    visible_on_documents: p.visible_on_documents,
    is_active: p.is_active,
    created_at: p.created_at,
    updated_at: p.updated_at,
    group_name: groupName,
  };
}
