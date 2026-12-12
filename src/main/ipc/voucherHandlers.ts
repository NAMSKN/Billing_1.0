import { dialog, shell } from 'electron';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { paymentToDto } from '../app/paymentDtoMappers';
import {
  PaymentServiceError,
  PaymentTransitionError,
  PaymentFinalizeError,
  AllocationError,
} from '../app/paymentService';
import { PaymentPdfService } from '../pdf/paymentPdfService';
import {
  DIRECTIONS,
  DOCUMENT_STATUSES,
  pageFilter,
  paymentDraftInput,
  allocationInputs,
  pageMeta,
} from './payloads';
import type { IpcContext } from './context';

export function registerVoucherHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  const { paymentService } = application;
  const paymentPdfService = new PaymentPdfService();
  // --- Receipt / Payment vouchers ---
  handle(IpcChannel.PaymentCreateDraft, async (payload) => {
    const direction = v.oneOf(payload, DIRECTIONS, 'Voucher type');
    return paymentToDto(paymentService.createDraft(direction));
  });

  handle(IpcChannel.PaymentSaveDraft, async (payload) => {
    const p = v.record(payload);
    const voucherId = v.id(p.id, 'Voucher id');
    const input = paymentDraftInput(p.input);
    try {
      const voucher = paymentService.saveDraft(voucherId, input);
      return paymentToDto(voucher);
    } catch (err) {
      if (err instanceof PaymentTransitionError) throw new Error(err.message);
      throw err;
    }
  });

  handle(IpcChannel.PaymentGet, async (id) => {
    const voucher = paymentService.get(v.id(id, 'Voucher id'));
    return voucher ? paymentToDto(voucher) : null;
  });

  handle(IpcChannel.PaymentListSummaries, async () =>
    paymentService.listSummaries().map(paymentToDto),
  );

  handle(IpcChannel.PaymentListPage, async (payload) => {
    const filter = pageFilter(payload, DOCUMENT_STATUSES);
    const direction = v.oneOf(v.record(payload).direction, DIRECTIONS, 'Voucher type');
    const page = paymentService.listPage(filter, direction);
    return { ...pageMeta(filter, page.total), rows: page.rows.map(paymentToDto) };
  });

  handle(IpcChannel.PaymentFinalize, async (payload) => {
    const p = v.record(payload);
    const voucherId = v.id(p.id, 'Voucher id');
    const paymentDate = v.dateText(p.paymentDate, 'Payment date');
    try {
      const voucher = paymentService.finalize(voucherId, { paymentDate: new Date(paymentDate) });
      return paymentToDto(voucher);
    } catch (err) {
      if (err instanceof PaymentFinalizeError) {
        throw new Error(
          err.issues?.length ? `${err.message}: ${err.issues.join('; ')}` : err.message,
        );
      }
      if (err instanceof PaymentServiceError) throw new Error(err.message);
      throw err;
    }
  });

  handle(IpcChannel.PaymentCancel, async (payload) => {
    const p = v.record(payload);
    const voucherId = v.id(p.id, 'Voucher id');
    const reason = v.text(p.reason, 'Cancellation reason', 500);
    try {
      return paymentToDto(paymentService.cancel(voucherId, reason, new Date()));
    } catch (err) {
      if (err instanceof PaymentServiceError) throw new Error(err.message);
      throw err;
    }
  });

  handle(IpcChannel.PaymentDeleteDraft, async (id) => {
    paymentService.deleteDraft(v.id(id, 'Voucher id'));
    return true;
  });

  handle(IpcChannel.PaymentDuplicate, async (id) =>
    paymentToDto(paymentService.duplicate(v.id(id, 'Voucher id'))),
  );

  handle(IpcChannel.PaymentAllocatableInvoices, async (id) =>
    paymentService.allocatableInvoices(v.id(id, 'Voucher id')),
  );

  handle(IpcChannel.PaymentSetDraftAllocations, async (payload) => {
    const p = v.record(payload);
    const voucherId = v.id(p.id, 'Voucher id');
    const allocations = allocationInputs(p.allocations);
    try {
      return paymentToDto(paymentService.setDraftAllocations(voucherId, allocations));
    } catch (err) {
      if (err instanceof AllocationError) throw new Error(err.message);
      throw err;
    }
  });

  handle(IpcChannel.PaymentConfirmAllocations, async (payload) => {
    const p = v.record(payload);
    const voucherId = v.id(p.id, 'Voucher id');
    const allocations = allocationInputs(p.allocations);
    try {
      return paymentToDto(paymentService.confirmAllocations(voucherId, allocations));
    } catch (err) {
      if (err instanceof AllocationError) throw new Error(err.message);
      throw err;
    }
  });

  handle(IpcChannel.PaymentPdfPreview, async (id) => {
    const voucher = paymentService.get(v.id(id, 'Voucher id'));
    if (voucher === null) throw new Error('voucher not found');
    const pdf = await paymentPdfService.render(voucher);
    const previewDir = join(paths.dataDir, 'previews');
    await mkdir(previewDir, { recursive: true });
    const file = join(previewDir, `payment_preview_${voucher.id}.pdf`);
    await writeFile(file, pdf);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return file;
  });

  handle(IpcChannel.PaymentPdfExport, async (payload) => {
    // The save location always comes from the main-process dialog, never the renderer.
    const voucher = paymentService.get(v.id(v.record(payload).id, 'Voucher id'));
    if (voucher === null) throw new Error('voucher not found');
    if (!voucher.payment_number) throw new Error('only finalized vouchers can be exported');

    const defaultPath = PaymentPdfService.defaultExportPath(
      paths.exportsDir,
      voucher.payment_number,
    );
    const result = await dialog.showSaveDialog({
      title: 'Export Voucher PDF',
      defaultPath,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    return paymentPdfService.export(voucher, result.filePath);
  });
}
