import { parseCashEntryInput } from '@shared/domain/cashBook';
import { parseCostCentreInput, type CostCentreRecord } from '@shared/domain/costCentres';
import type { RendererApi } from '../../preload';
import { DemoError, wrap } from '../result';
import type { DemoStore } from '../store';

export function cashBookApi(store: DemoStore): RendererApi['cashBook'] {
  return {
    list: () =>
      wrap(() =>
        [...store.cashEntries.values()]
          .map((e) => ({ ...e }))
          .sort(
            (a, b) =>
              a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at),
          ),
      ),
    save: (payload) =>
      wrap(() => {
        const input = parseCashEntryInput(payload);
        if (!input.ok) throw new DemoError('VALIDATION', input.error);
        store.cashEntries.set(input.value.id, { ...input.value });
        return true;
      }),
    delete: (id) => wrap(() => store.cashEntries.delete(id)),
  };
}

export function costCentresApi(store: DemoStore): RendererApi['costCentres'] {
  return {
    list: () =>
      wrap(() =>
        [...store.costCentres.values()]
          .map((c) => ({ ...c }))
          .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
      ),
    save: (payload) =>
      wrap(() => {
        const input = parseCostCentreInput(payload);
        if (!input.ok) throw new DemoError('VALIDATION', input.error);
        const { value } = input;
        for (const other of store.costCentres.values()) {
          if (other.id === value.id || other.is_archived) continue;
          if (other.name.toLowerCase() === value.name.toLowerCase()) {
            throw new DemoError('DUPLICATE', `A cost centre named '${value.name}' already exists.`);
          }
          if (other.code.toUpperCase() === value.code) {
            throw new DemoError(
              'DUPLICATE',
              `A cost centre with code '${value.code}' already exists.`,
            );
          }
        }
        const existing = store.costCentres.get(value.id);
        const record: CostCentreRecord = {
          id: value.id,
          name: value.name,
          code: value.code,
          is_archived: existing ? existing.is_archived : 0,
          created_at: existing ? existing.created_at : value.created_at,
        };
        store.costCentres.set(record.id, record);
        return true;
      }),
    archive: (id) =>
      wrap(() => {
        const centre = store.costCentres.get(id);
        if (!centre) return false;
        store.costCentres.set(id, { ...centre, is_archived: 1 });
        return true;
      }),
  };
}
