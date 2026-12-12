import { dialog } from 'electron';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { ProductValidationError, DuplicateProductError } from '../app/productService';
import { productToDto, productInputFromDto, productGroupToDto } from '../app/productDtoMappers';
import { ProductExcelImporter, type ProductImportPreview } from '../product/excelImport';
import { ProductExcelExporter } from '../product/excelExport';
import type {
  ProductDto,
  ProductExportRequest,
  ProductImportPreviewDto,
  ProductListRequest,
} from '@shared/productDto';
import { randomUUID } from 'node:crypto';
import { IpcThrown } from './handle';
import {
  ITEM_TYPE_FILTERS,
  PRODUCT_IMPORT_AS,
  PRODUCT_EXPORT_SCOPES,
  groupNames,
} from './payloads';
import type { IpcContext } from './context';

export function registerProductHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  // --- Products / services ---
  const { productService, productGroupService } = application;

  function groupNameMap(): Map<string, string> {
    return groupNames(productGroupService);
  }

  handle(IpcChannel.ProductList, async (payload) => {
    const raw = v.optionalRecord(payload);
    const p: ProductListRequest = {
      itemType: v.optionalOneOf(raw.itemType, ITEM_TYPE_FILTERS, 'Item type') ?? 'ALL',
      includeArchived: v.optionalBool(raw.includeArchived, 'Include archived'),
      groupId: v.optionalId(raw.groupId, 'Product group'),
      search: v.optionalText(raw.search, 'Search', 200),
    };
    const query = {
      itemType: p.itemType === 'ALL' ? null : p.itemType,
      includeArchived: p.includeArchived,
      groupId: p.groupId ?? null,
    };
    const products = p.search ? productService.search(p.search, query) : productService.list(query);
    const names = groupNameMap();
    return products.map((pr) =>
      productToDto(pr, pr.product_group_id ? names.get(pr.product_group_id) : undefined),
    );
  });

  handle(IpcChannel.ProductGet, async (id) => {
    const product = productService.get(v.id(id, 'Product id'));
    if (!product) return null;
    const names = groupNameMap();
    return productToDto(
      product,
      product.product_group_id ? names.get(product.product_group_id) : undefined,
    );
  });

  handle(IpcChannel.ProductSave, async (payload) => {
    const dto = v.record(payload, 'Product') as unknown as ProductDto;
    if (dto.id) v.id(dto.id, 'Product id');
    const input = productInputFromDto(dto);
    try {
      const saved = dto.id
        ? productService.updateProduct(dto.id, input, dto.is_active)
        : productService.createProduct(input);
      return productToDto(saved);
    } catch (err) {
      if (err instanceof ProductValidationError) {
        throw new IpcThrown(
          'PRODUCT_INVALID',
          err.errors[0] ?? 'Please fix the highlighted fields.',
          err.errors.map((message) => ({ field: '', message, severity: 'blocking' as const })),
        );
      }
      if (err instanceof DuplicateProductError)
        throw new IpcThrown('PRODUCT_DUPLICATE', err.message);
      throw err;
    }
  });

  handle(IpcChannel.ProductArchive, async (id) => productService.archive(v.id(id, 'Product id')));

  handle(IpcChannel.ProductSellable, async () => {
    const names = groupNameMap();
    return productService
      .sellableProducts()
      .map((p) => productToDto(p, p.product_group_id ? names.get(p.product_group_id) : undefined));
  });

  handle(IpcChannel.ProductGroupList, async () =>
    productGroupService.listGroups(false).map(productGroupToDto),
  );
  handle(IpcChannel.ProductGroupCreate, async (name) =>
    productGroupToDto(productGroupService.createGroup(v.requiredText(name, 'Group name', 200))),
  );
  handle(IpcChannel.ProductGroupRename, async (payload) => {
    const p = v.record(payload);
    return productGroupToDto(
      productGroupService.renameGroup(
        v.id(p.id, 'Product group'),
        v.requiredText(p.name, 'Group name', 200),
      ),
    );
  });
  handle(IpcChannel.ProductGroupArchive, async (id) =>
    productGroupToDto(productGroupService.archiveGroup(v.id(id, 'Product group'))),
  );

  const productImportCache = new Map<string, ProductImportPreview>();

  handle(IpcChannel.ProductImportPreview, async (payload) => {
    const p = {
      importAs: v.oneOf(v.record(payload).importAs, PRODUCT_IMPORT_AS, 'Import type'),
    };
    const picked = await dialog.showOpenDialog({
      title: 'Import Products / Services from Excel',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) throw new Error('import cancelled');
    const importer = new ProductExcelImporter(productService, productGroupService);
    const preview = await importer.buildPreview(picked.filePaths[0], p.importAs);
    const token = randomUUID();
    productImportCache.set(token, preview);
    const dto: ProductImportPreviewDto = {
      token,
      header_errors: preview.header_errors,
      rows: preview.rows.map((r) => ({
        row_number: r.row_number,
        name: r.data?.name ?? '(invalid row)',
        errors: r.errors,
        duplicate_of_name: r.duplicate_of_name,
        valid: r.data !== null,
      })),
      valid_count: preview.rows.filter((r) => r.data !== null).length,
      error_count: preview.rows.filter((r) => r.data === null).length,
      duplicate_count: preview.rows.filter((r) => r.data !== null && r.duplicate_of_id).length,
    };
    return dto;
  });

  handle(IpcChannel.ProductImportCommit, async (token) => {
    const key = v.id(token, 'Import session');
    const preview = productImportCache.get(key);
    if (!preview) throw new Error('import session expired; please re-open the file');
    const importer = new ProductExcelImporter(productService, productGroupService);
    const result = importer.commit(preview);
    productImportCache.delete(key);
    return result;
  });

  handle(IpcChannel.ProductExport, async (payload) => {
    const raw = v.record(payload);
    const req: ProductExportRequest = {
      scope: v.oneOf(raw.scope, PRODUCT_EXPORT_SCOPES, 'Export scope'),
      includeArchived: v.optionalBool(raw.includeArchived, 'Include archived'),
    };
    const result = await dialog.showSaveDialog({
      title: 'Export Products / Services',
      defaultPath: join(paths.exportsDir, `products_${req.scope.toLowerCase()}.xlsx`),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    const exporter = new ProductExcelExporter(productService, productGroupService);
    return exporter.export(req.scope, result.filePath, req.includeArchived);
  });
}
