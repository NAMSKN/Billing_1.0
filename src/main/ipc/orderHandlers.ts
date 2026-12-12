import { dialog, shell } from 'electron';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { OrderServiceError, OrderTransitionError, OrderConfirmError } from '../app/orderService';
import { orderFromDto, orderToDto } from '../app/orderDtoMappers';
import type { OrderDto } from '@shared/orderDto';
import { OrderPdfService } from '../pdf/orderPdfService';
import { IpcThrown } from './handle';
import { ORDER_STATUSES, ORDER_TYPES, pageFilter, pageMeta } from './payloads';
import type { IpcContext } from './context';

export function registerOrderHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  const { orderService } = application;
  const orderPdfService = new OrderPdfService();
  // --- Orders (Sales Order / Purchase Order / Service Request) ---
  handle(IpcChannel.OrderCreateDraft, async () => orderToDto(orderService.createDraft()));

  handle(IpcChannel.OrderSaveDraft, async (payload) => {
    const order = orderFromDto(v.record(payload, 'Order') as unknown as OrderDto);
    orderService.saveDraft(order);
    return { order: orderToDto(orderService.get(order.id)!) };
  });

  handle(IpcChannel.OrderGet, async (id) => {
    const o = orderService.get(v.id(id, 'Order id'));
    return o ? orderToDto(o) : null;
  });

  handle(IpcChannel.OrderListSummaries, async () => orderService.listSummaries().map(orderToDto));

  handle(IpcChannel.OrderListPage, async (payload) => {
    const filter = pageFilter(payload, ORDER_STATUSES);
    const orderType = v.optionalOneOf(v.record(payload).orderType, ORDER_TYPES, 'Order type');
    const page = orderService.listPage(filter, orderType ?? null);
    return { ...pageMeta(filter, page.total), rows: page.rows.map(orderToDto) };
  });

  handle(IpcChannel.OrderConfirm, async (payload) => {
    const p = v.record(payload);
    const orderId = v.id(p.id, 'Order id');
    const orderDate = v.dateText(p.orderDate, 'Order date');
    try {
      const o = orderService.confirm(orderId, {
        orderDate: new Date(orderDate),
        today: new Date(),
      });
      return orderToDto(o);
    } catch (err) {
      if (err instanceof OrderConfirmError && err.issues?.length) {
        throw new IpcThrown(
          'ORDER_CONFIRM_BLOCKED',
          err.message,
          err.issues.map((message) => ({ field: '', message, severity: 'blocking' as const })),
        );
      }
      if (err instanceof OrderTransitionError) {
        throw new IpcThrown('ORDER_TRANSITION_INVALID', err.message);
      }
      throw err;
    }
  });

  handle(IpcChannel.OrderComplete, async (id) => {
    try {
      return orderToDto(orderService.complete(v.id(id, 'Order id')));
    } catch (err) {
      if (err instanceof OrderTransitionError) {
        throw new IpcThrown('ORDER_TRANSITION_INVALID', err.message);
      }
      throw err;
    }
  });

  handle(IpcChannel.OrderCancel, async (payload) => {
    const p = v.record(payload);
    const orderId = v.id(p.id, 'Order id');
    const reason = v.text(p.reason, 'Cancellation reason', 500);
    try {
      return orderToDto(orderService.cancel(orderId, reason, new Date()));
    } catch (err) {
      if (err instanceof OrderTransitionError) {
        throw new IpcThrown('ORDER_TRANSITION_INVALID', err.message);
      }
      throw err;
    }
  });

  handle(IpcChannel.OrderDuplicate, async (id) =>
    orderToDto(orderService.duplicate(v.id(id, 'Order id'))),
  );

  handle(IpcChannel.OrderDeleteDraft, async (id) => {
    orderService.deleteDraft(v.id(id, 'Order id'));
    return true;
  });

  handle(IpcChannel.OrderConvertToInvoice, async (id) => {
    const orderId = v.id(id, 'Order id');
    try {
      const invoice = orderService.convertToInvoice(orderId);
      return { invoiceId: invoice.id };
    } catch (err) {
      if (err instanceof OrderServiceError) {
        throw new IpcThrown('ORDER_CONVERT_BLOCKED', err.message);
      }
      throw err;
    }
  });

  handle(IpcChannel.OrderPdfPreview, async (id) => {
    const order = orderService.get(v.id(id, 'Order id'));
    if (order === null) throw new Error('order not found');
    const pdf = await orderPdfService.render(order);
    const previewDir = join(paths.dataDir, 'previews');
    await mkdir(previewDir, { recursive: true });
    const file = join(previewDir, `order_preview_${order.id}.pdf`);
    await writeFile(file, pdf);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return file;
  });

  handle(IpcChannel.OrderPdfExport, async (payload) => {
    // The save location always comes from the main-process dialog, never the renderer.
    const order = orderService.get(v.id(v.record(payload).id, 'Order id'));
    if (order === null) throw new Error('order not found');
    if (!order.order_number) throw new Error('only confirmed orders can be exported');

    const defaultPath = OrderPdfService.defaultExportPath(paths.exportsDir, order.order_number);
    const result = await dialog.showSaveDialog({
      title: 'Export Order PDF',
      defaultPath,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    return orderPdfService.export(order, result.filePath);
  });
}
