import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import type { IpcContext } from './context';

export function registerManufacturingHandlers(ctx: IpcContext): void {
  const { application, handle } = ctx;
  // Manufacturing & BOM (Bill of Materials)
  const { manufacturingService } = application;

  handle(IpcChannel.ManufacturingGetBom, async (productId) => {
    return manufacturingService.getBom(v.id(productId, 'Product id'));
  });

  handle(IpcChannel.ManufacturingSaveBom, async (payload) => {
    const p = v.record(payload);
    const productId = v.id(p.productId, 'Product id');
    const lines = v.list(p.lines, 'BOM lines', 500).map((line) => {
      const l = v.record(line, 'BOM line');
      return { productId: v.id(l.productId, 'Component'), qty: v.quantity(l.qty, 'Quantity') };
    });
    manufacturingService.saveBom(productId, lines);
    return true;
  });

  handle(IpcChannel.ManufacturingRecordProduction, async (payload) => {
    const p = v.record(payload);
    return manufacturingService.recordProduction({
      productId: v.id(p.productId, 'Product id'),
      quantity: v.finiteNumber(p.quantity, 'Quantity'),
      date: v.dateText(p.date, 'Production date'),
      note: v.optionalText(p.note, 'Note', 500),
    });
  });

  handle(IpcChannel.ManufacturingListBatches, async () => {
    return manufacturingService.listBatches();
  });

  handle(IpcChannel.ManufacturingDeleteBatch, async (id) => {
    return manufacturingService.deleteProduction(v.id(id, 'Production batch'));
  });
}
