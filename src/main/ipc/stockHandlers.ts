import { dialog } from 'electron';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { StockExcel } from '../product/stockExcel';
import { ItemType } from '@shared/domain/product';
import { randomUUID } from 'node:crypto';
import { stockAdjustment, stockLogRequest, fromMillisString, groupNames } from './payloads';
import type { IpcContext } from './context';

export function registerStockHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  // --- Stock ledger ---
  const { stockService, productService, productGroupService } = application;
  const groupNameMap = () => groupNames(productGroupService);

  handle(IpcChannel.StockList, async () => {
    const names = groupNameMap();
    const stockMap = stockService.currentStockMap();
    return productService
      .list({})
      .filter((p) => p.item_type === ItemType.PRODUCT)
      .map((p) => {
        const current = stockMap.get(p.id);
        const currentStr = current ? current.toString() : '0';
        const low = p.low_stock_alert;
        const isLow = low !== null && Number(currentStr) <= Number(low.toString());
        return {
          product_id: p.id,
          name: p.name,
          group_name: p.product_group_id ? (names.get(p.product_group_id) ?? '') : '',
          unit: p.unit_of_measurement,
          current: currentStr,
          low_stock_alert: low ? low.toString() : null,
          is_low: isLow,
        };
      });
  });

  handle(IpcChannel.StockAdjust, async (payload) => {
    const e = stockAdjustment(payload);
    const r = stockService.adjustToFinal(e.productId, e.finalQty, e.remarks);
    return { adjusted: r.changed ? 1 : 0, unchanged: r.changed ? 0 : 1 };
  });

  handle(IpcChannel.StockAdjustMany, async (payload) => {
    const entries = v.list(v.record(payload).entries, 'Stock entries').map(stockAdjustment);
    const results = stockService.adjustMany(entries);
    return {
      adjusted: results.filter((r) => r.changed).length,
      unchanged: results.filter((r) => !r.changed).length,
    };
  });

  handle(IpcChannel.StockLog, async (payload) => {
    const p = stockLogRequest(payload);
    const product = productService.get(p.product_id);
    const movements = stockService.movementsFor(p.product_id, { from: p.from, to: p.to });
    const entries = movements.map((m) => {
      const qty = fromMillisString(m.delta_millis);
      const isIn = m.delta_millis >= 0;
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
        stock_in: isIn ? qty : '',
        stock_out: isIn ? '' : qty.replace('-', ''),
        uom: product?.unit_of_measurement ?? '',
      };
    });
    return {
      product_name: product?.name ?? '',
      unit: product?.unit_of_measurement ?? '',
      entries,
    };
  });

  handle(IpcChannel.StockLogExport, async (payload) => {
    const p = stockLogRequest(payload);
    const product = productService.get(p.product_id);
    if (!product) throw new Error('product not found');
    const movements = stockService.movementsFor(p.product_id, { from: p.from, to: p.to });
    const rows = movements.map((m) => {
      const qty = fromMillisString(m.delta_millis);
      const isIn = m.delta_millis >= 0;
      return {
        'Transaction Date': m.created_at.slice(0, 10),
        'Transaction Info': m.reason === 'OPENING' ? 'Opening Stock.' : m.remarks || m.reason,
        'Company Name': '',
        'Doc No.': '',
        'Unit Price': '',
        'Stock In': isIn ? qty : '',
        'Stock Out': isIn ? '' : qty.replace('-', ''),
        UOM: product.unit_of_measurement,
      };
    });
    const result = await dialog.showSaveDialog({
      title: 'Export Product Log',
      defaultPath: join(
        paths.exportsDir,
        `product_log_${product.name.replace(/[^a-z0-9]+/gi, '_')}.xlsx`,
      ),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    const XLSX = await import('xlsx');
    const fsMod = await import('node:fs');
    XLSX.set_fs(fsMod);
    const header = [
      'Transaction Date',
      'Transaction Info',
      'Company Name',
      'Doc No.',
      'Unit Price',
      'Stock In',
      'Stock Out',
      'UOM',
    ];
    const sheet = XLSX.utils.json_to_sheet(rows, { header });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Product Log');
    XLSX.writeFile(wb, result.filePath, { bookType: 'xlsx' });
    return result.filePath;
  });

  handle(IpcChannel.StockBulkExport, async () => {
    const result = await dialog.showSaveDialog({
      title: 'Export Current Stock Data',
      defaultPath: join(paths.exportsDir, 'stock.xlsx'),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    const excel = new StockExcel(productService, productGroupService, stockService);
    return excel.export(result.filePath);
  });

  const stockImportCache = new Map<string, ReturnType<StockExcel['buildPreview']>>();

  handle(IpcChannel.StockBulkImportPreview, async () => {
    const picked = await dialog.showOpenDialog({
      title: 'Bulk Edit Product Stock — choose Excel file',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) throw new Error('import cancelled');
    const excel = new StockExcel(productService, productGroupService, stockService);
    const preview = excel.buildPreview(picked.filePaths[0]);
    const token = randomUUID();
    stockImportCache.set(token, preview);
    return {
      token,
      header_errors: preview.header_errors,
      rows: preview.rows,
      adjust_count: preview.adjust_count,
      unchanged_count: preview.unchanged_count,
      error_count: preview.error_count,
    };
  });

  handle(IpcChannel.StockBulkImportCommit, async (token) => {
    const key = v.id(token, 'Import session');
    const preview = stockImportCache.get(key);
    if (!preview) throw new Error('import session expired; please re-open the file');
    const excel = new StockExcel(productService, productGroupService, stockService);
    const result = excel.commit(preview);
    stockImportCache.delete(key);
    return result;
  });
}
