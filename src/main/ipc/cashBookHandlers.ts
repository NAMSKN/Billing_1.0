import { IpcChannel } from '@shared/ipc';
import { DuplicateCostCentreError } from '../db/costCentreRepository';
import * as v from '../ipcValidate';
import { parseCostCentreInput } from '@shared/domain/costCentres';
import { parseCashEntryInput } from '@shared/domain/cashBook';
import { IpcThrown } from './handle';
import type { IpcContext } from './context';

export function registerCashBookHandlers(ctx: IpcContext): void {
  const { application, handle } = ctx;
  // Cash Book
  handle(IpcChannel.CashBookList, async () => {
    return application.cashBookRepo.listAll();
  });

  handle(IpcChannel.CashBookSave, async (payload) => {
    const input = parseCashEntryInput(payload);
    if (!input.ok) throw new IpcThrown('VALIDATION', input.error);
    application.cashBookRepo.save(input.value);
    return true;
  });

  handle(IpcChannel.CashBookDelete, async (id) => {
    return application.cashBookRepo.delete(v.id(id, 'Cash entry id'));
  });

  // Cost Centres
  handle(IpcChannel.CostCentreList, async () => {
    return application.costCentreRepo.listAll();
  });

  handle(IpcChannel.CostCentreSave, async (payload) => {
    const input = parseCostCentreInput(payload);
    if (!input.ok) throw new IpcThrown('VALIDATION', input.error);
    try {
      application.costCentreRepo.save(input.value);
    } catch (err) {
      if (err instanceof DuplicateCostCentreError) throw new IpcThrown('DUPLICATE', err.message);
      throw err;
    }
    return true;
  });

  handle(IpcChannel.CostCentreArchive, async (id) => {
    return application.costCentreRepo.archive(v.id(id, 'Cost centre id'));
  });
}
