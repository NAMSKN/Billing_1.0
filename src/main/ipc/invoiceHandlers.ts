import { dialog, shell } from 'electron';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { PdfService } from '../pdf/pdfService';
import { PaymentStatus } from '@shared/domain/enums';
import { blockingIssues, warningIssues } from '@shared/domain/validation';
import { invoiceFromDto, invoiceToDto } from '../app/dtoMappers';
import { FinalizationError, InvoiceServiceError } from '../app/invoiceService';
import { IpcThrown, toIssues } from './handle';
import { COPY_TYPES, DOCUMENT_STATUSES, pageFilter, invoiceDto, pageMeta } from './payloads';
import type { IpcContext } from './context';

export function registerInvoiceHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  const { invoiceService, paymentService, customerRepo, pdfService } = application;
  // --- Invoices ---
  handle(IpcChannel.InvoiceCreateDraft, async () => invoiceToDto(invoiceService.createDraft()));

  handle(IpcChannel.InvoiceSaveDraft, async (payload) => {
    const invoice = invoiceFromDto(invoiceDto(payload));
    const result = invoiceService.saveDraft(invoice);
    return {
      invoice: invoiceToDto(invoiceService.get(invoice.id)!),
      warnings: toIssues(warningIssues(result)),
    };
  });

  handle(IpcChannel.InvoiceGet, async (id) => {
    const inv = invoiceService.get(v.id(id, 'Invoice id'));
    return inv ? invoiceToDto(inv) : null;
  });

  handle(IpcChannel.InvoiceListSummaries, async () => {
    // Draft names come from master data. Load each master list at most once
    // per call instead of one lookup per draft (archived entries included).
    let customerNames: Map<string, string> | null = null;
    let partyNames: Map<string, string> | null = null;
    const customerName = (customerId: string): string | undefined => {
      customerNames ??= new Map(customerRepo.list(true).map((c) => [c.id.toLowerCase(), c.name]));
      return customerNames.get(customerId.toLowerCase());
    };
    const partyName = (partyId: string): string | undefined => {
      partyNames ??= new Map(
        application.partyRepo.listAll(null, true).map((p) => [p.id.toLowerCase(), p.company_name]),
      );
      return partyNames.get(partyId.toLowerCase());
    };

    return invoiceService.listSummaries().map((inv) => {
      const dto = invoiceToDto(inv);
      // Finalized invoices already carry the name from their snapshot; resolve
      // drafts against the master data (customer for sales/job-work, party/
      // vendor for purchase invoices).
      if (!dto.party_name) {
        if (inv.customer_id) dto.party_name = customerName(inv.customer_id);
        if (!dto.party_name && inv.party_id) dto.party_name = partyName(inv.party_id);
      }
      // Authoritative balance from confirmed allocations, for aging and payables.
      const outstanding = paymentService.outstandingForInvoice(inv);
      if (outstanding) dto.outstanding = outstanding.toFixed(2);
      return dto;
    });
  });

  // One page for Invoice History: filters, search and paging run in SQL, and
  // the party name comes from the same query (no per-row lookups).
  handle(IpcChannel.InvoiceListPage, async (payload) => {
    const filter = pageFilter(payload, DOCUMENT_STATUSES);
    const page = invoiceService.listPage(filter);
    const rows = page.rows.map(({ invoice, party_name }) => {
      const dto = invoiceToDto(invoice);
      dto.party_name = party_name || undefined;
      const outstanding = paymentService.outstandingForInvoice(invoice);
      if (outstanding) dto.outstanding = outstanding.toFixed(2);
      return dto;
    });
    return { ...pageMeta(filter, page.total), rows };
  });

  handle(IpcChannel.InvoiceCheckReadiness, async (payload) => {
    const p = v.record(payload);
    const invoiceDate = v.dateText(p.invoiceDate, 'Invoice date');
    const dueDate = v.optionalDateText(p.dueDate, 'Due date');
    const result = invoiceService.checkFinalizationReadiness(
      invoiceFromDto(invoiceDto(p.invoice)),
      {
        invoiceDate: new Date(invoiceDate),
        dueDate: dueDate ? new Date(dueDate) : null,
        today: new Date(),
      },
    );
    return {
      blocking: toIssues(blockingIssues(result)),
      warnings: toIssues(warningIssues(result)),
    };
  });

  handle(IpcChannel.InvoiceFinalize, async (payload) => {
    const p = v.record(payload);
    const invoiceId = v.id(p.id, 'Invoice id');
    const invoiceDate = v.dateText(p.invoiceDate, 'Invoice date');
    const dueDate = v.optionalDateText(p.dueDate, 'Due date');
    try {
      const inv = invoiceService.finalize(invoiceId, {
        invoiceDate: new Date(invoiceDate),
        dueDate: dueDate ? new Date(dueDate) : null,
        today: new Date(),
      });
      return invoiceToDto(inv);
    } catch (err) {
      if (err instanceof FinalizationError && err.validation) {
        // Surface blocking issues to the form.
        const issues = toIssues(blockingIssues(err.validation));
        throw new IpcThrown('FINALIZATION_BLOCKED', err.message, issues);
      }
      throw err;
    }
  });

  handle(IpcChannel.InvoiceCancel, async (payload) => {
    const p = v.record(payload);
    return invoiceToDto(
      invoiceService.cancel(
        v.id(p.id, 'Invoice id'),
        v.text(p.reason, 'Cancellation reason', 500),
        new Date(),
        v.optionalId(p.replacementInvoiceId, 'Replacement invoice'),
      ),
    );
  });

  handle(IpcChannel.InvoiceDuplicate, async (id) =>
    invoiceToDto(invoiceService.duplicate(v.id(id, 'Invoice id'))),
  );

  handle(IpcChannel.InvoiceSetPaymentStatus, async (payload) => {
    const p = v.record(payload);
    const status = v.oneOf(p.status, Object.values(PaymentStatus), 'Payment status');
    return invoiceToDto(invoiceService.setPaymentStatus(v.id(p.id, 'Invoice id'), status));
  });

  handle(IpcChannel.InvoiceSetCostCentre, async (payload) => {
    const p = v.record(payload);
    const invoiceId = v.id(p.id, 'Invoice id');
    const centre = v.optionalId(p.costCentreId, 'Cost centre');
    try {
      return invoiceToDto(invoiceService.setCostCentre(invoiceId, centre));
    } catch (err) {
      if (err instanceof InvoiceServiceError) throw new IpcThrown('VALIDATION', err.message);
      throw err;
    }
  });

  handle(IpcChannel.InvoiceDeleteDraft, async (id) => {
    invoiceService.deleteDraft(v.id(id, 'Invoice id'));
    return true;
  });

  // --- PDF ---
  // Preview renders a single chosen copy (default Original); the copy marker is
  // presentation-only and never changes invoice content (D-031).
  handle(IpcChannel.PdfPreview, async (payload) => {
    const raw = typeof payload === 'string' ? { id: payload } : v.record(payload);
    const p = {
      id: v.id(raw.id, 'Invoice id'),
      copyType: v.optionalOneOf(raw.copyType, COPY_TYPES, 'Copy type'),
    };
    const invoice = invoiceService.get(p.id);
    if (invoice === null) throw new Error('invoice not found');
    const pdf = await pdfService.render(invoice, { copyType: p.copyType });
    // Write to a temp preview file in the exports dir and open with the OS viewer.
    const previewDir = join(paths.dataDir, 'previews');
    await mkdir(previewDir, { recursive: true });
    const file = join(previewDir, `preview_${invoice.id}.pdf`);
    await writeFile(file, pdf);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return file;
  });

  // Export supports one copy (a chosen type) or multiple copies in one PDF.
  handle(IpcChannel.PdfExport, async (payload) => {
    // The save location always comes from the main-process dialog, never the renderer.
    const raw = v.record(payload);
    const p = {
      id: v.id(raw.id, 'Invoice id'),
      copyType: v.optionalOneOf(raw.copyType, COPY_TYPES, 'Copy type'),
      copies:
        raw.copies === undefined || raw.copies === null
          ? undefined
          : v.list(raw.copies, 'Copies', 3).map((c) => v.oneOf(c, COPY_TYPES, 'Copy type')),
    };
    const invoice = invoiceService.get(p.id);
    if (invoice === null) throw new Error('invoice not found');
    if (!invoice.invoice_number) throw new Error('only finalized invoices can be exported');

    const defaultPath = PdfService.defaultExportPath(paths.exportsDir, invoice.invoice_number);
    const result = await dialog.showSaveDialog({
      title: 'Export Invoice PDF',
      defaultPath,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    return pdfService.export(invoice, result.filePath, { copyType: p.copyType, copies: p.copies });
  });
}
