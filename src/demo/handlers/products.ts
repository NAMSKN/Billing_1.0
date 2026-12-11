import { validateProduct } from '@shared/domain/productValidation';
import type { ProductDto, ProductGroupDto } from '@shared/productDto';
import type { RendererApi } from '../../preload';
import { assembleProduct, productToDto } from '../productModel';
import { DemoError, blockingIssues, ok, unavailable, wrap } from '../result';
import type { DemoStore } from '../store';

const byName = (a: ProductDto, b: ProductDto) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

function groupNames(store: DemoStore): Map<string, string> {
  return new Map([...store.productGroups.values()].map((g) => [g.id, g.name]));
}

function withGroupName(store: DemoStore, p: ProductDto): ProductDto {
  const name = p.product_group_id ? groupNames(store).get(p.product_group_id) : undefined;
  return { ...p, group_name: name };
}

/**
 * Create or update a product with the real service's rules: validation, stock
 * settings dropped for services, and a duplicate barcode check.
 */
export function saveProductRecord(store: DemoStore, dto: ProductDto): ProductDto {
  const now = store.clock.now().toISOString();
  const existing = dto.id ? store.products.get(dto.id) : undefined;
  const id = dto.id || store.newId();
  const product = assembleProduct(dto, {
    id,
    is_active: existing ? dto.is_active : true,
    created_at: existing ? existing.created_at : now,
    updated_at: now,
  });

  const errors = validateProduct(product);
  if (errors.length > 0) {
    throw new DemoError(
      'PRODUCT_INVALID',
      errors[0] ?? 'Please fix the highlighted fields.',
      blockingIssues(errors),
    );
  }
  const barcode = product.barcode_no;
  if (barcode) {
    for (const other of store.products.values()) {
      if (other.barcode_no === barcode && other.id !== id) {
        throw new DemoError(
          'PRODUCT_DUPLICATE',
          `A product with barcode '${barcode}' already exists.`,
        );
      }
    }
  }
  const saved = productToDto(product);
  store.products.set(id, saved);
  return saved;
}

export function createProductGroup(store: DemoStore, name: string): ProductGroupDto {
  const clean = name.trim();
  if (!clean) throw new DemoError('HANDLER_ERROR', 'Group name is required.');
  for (const group of store.productGroups.values()) {
    if (group.is_active && group.name.toLowerCase() === clean.toLowerCase()) {
      throw new DemoError('HANDLER_ERROR', `A group named '${clean}' already exists.`);
    }
  }
  const group: ProductGroupDto = { id: store.newId(), name: clean, is_active: true };
  store.productGroups.set(group.id, group);
  return group;
}

function requireGroup(store: DemoStore, id: string): ProductGroupDto {
  const group = store.productGroups.get(id);
  if (!group) throw new DemoError('HANDLER_ERROR', 'Group not found.');
  return group;
}

export function productsApi(store: DemoStore): RendererApi['products'] {
  return {
    list: (payload) =>
      wrap(() => {
        const needle = (payload?.search ?? '').trim().toLowerCase();
        const itemType = payload?.itemType ?? 'ALL';
        return [...store.products.values()]
          .filter((p) => itemType === 'ALL' || p.item_type === itemType)
          .filter((p) => payload?.includeArchived === true || p.is_active)
          .filter((p) => !payload?.groupId || p.product_group_id === payload.groupId)
          .filter(
            (p) =>
              !needle ||
              [p.name, p.barcode_no, p.hsn_sac_code, p.note].some((f) =>
                f.toLowerCase().includes(needle),
              ),
          )
          .sort(byName)
          .map((p) => withGroupName(store, p));
      }),
    get: (id) =>
      wrap(() => {
        const product = store.products.get(id);
        return product ? withGroupName(store, product) : null;
      }),
    save: (payload) => wrap(() => saveProductRecord(store, payload)),
    archive: (id) =>
      wrap(() => {
        const product = store.products.get(id);
        if (!product || !product.is_active) return false;
        store.products.set(id, { ...product, is_active: false });
        return true;
      }),
    sellable: () =>
      wrap(() =>
        [...store.products.values()]
          .filter((p) => p.is_active && p.is_sellable)
          .sort(byName)
          .map((p) => withGroupName(store, p)),
      ),
    groupList: () =>
      wrap(() =>
        [...store.productGroups.values()]
          .filter((g) => g.is_active)
          .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
      ),
    groupCreate: (name) => wrap(() => createProductGroup(store, name)),
    groupRename: (payload) =>
      wrap(() => {
        const clean = payload.name.trim();
        if (!clean) throw new DemoError('HANDLER_ERROR', 'Group name is required.');
        const group = requireGroup(store, payload.id);
        for (const other of store.productGroups.values()) {
          if (
            other.id !== group.id &&
            other.is_active &&
            other.name.toLowerCase() === clean.toLowerCase()
          ) {
            throw new DemoError('HANDLER_ERROR', `A group named '${clean}' already exists.`);
          }
        }
        const renamed = { ...group, name: clean };
        store.productGroups.set(renamed.id, renamed);
        return renamed;
      }),
    groupArchive: (id) =>
      wrap(() => {
        const archived = { ...requireGroup(store, id), is_active: false };
        store.productGroups.set(archived.id, archived);
        return archived;
      }),
    importPreview: () => unavailable('Excel import is not available in the demo.'),
    importCommit: () => unavailable('Excel import is not available in the demo.'),
    export: (payload) =>
      Promise.resolve(ok(`Demo - not saved (products_${payload.scope.toLowerCase()}.xlsx)`)),
  };
}
