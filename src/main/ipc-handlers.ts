import { app, clipboard, dialog, ipcMain, net, shell } from 'electron';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { IpcChannel, type IpcResult, type ValidationIssue } from '@shared/ipc';
import type { IpcResponse } from '@shared/ipcContract';
import type { AppPaths } from './paths';
import {
  isChannelAllowed,
  isInsideDir,
  isTrustedSenderUrl,
  type TrustedOrigin,
} from './ipcSecurity';
import { DuplicateCostCentreError } from './db/costCentreRepository';
import { nullLogger, type Logger } from './logger';
import * as v from './ipcValidate';
import { IpcValidationError, publicErrorMessage } from './ipcValidate';
import { parseCostCentreInput } from '@shared/domain/costCentres';
import { parseCashEntryInput } from '@shared/domain/cashBook';
import { AppLockError, AppLockThrottledError } from './app/appLockService';
import { PdfService } from './pdf/pdfService';
import { BackupService, type TrustedScope } from './backup/backupService';
import { InvoiceCopyType, InvoiceStatus, PaymentStatus } from '@shared/domain/enums';
import { OrderStatus, OrderType } from '@shared/domain/order';
import { MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, toPageFilter, type PageFilter } from '@shared/listPage';
import { blockingIssues, warningIssues } from '@shared/domain/validation';
import type { CalcPreviewRequest, CompanyDto, CustomerDto, InvoiceDto } from '@shared/dto';
import { buildApplication, type Application } from './app/composition';
import { computePreview } from './app/calcPreview';
import {
  companyFromDto,
  companyToDto,
  customerFromDto,
  customerToDto,
  invoiceFromDto,
  invoiceToDto,
  taxConfigFromDto,
  taxConfigToDto,
} from './app/dtoMappers';
import { FinalizationError, InvoiceServiceError } from './app/invoiceService';
import { ChallanFinalizationError } from './app/challanService';
import { challanFromDto, challanToDto } from './app/challanDtoMappers';
import type { ChallanDto } from '@shared/challanDto';
import { ChallanPdfService } from './pdf/challanPdfService';
import { OrderServiceError, OrderTransitionError, OrderConfirmError } from './app/orderService';
import { orderFromDto, orderToDto } from './app/orderDtoMappers';
import type { OrderDto } from '@shared/orderDto';
import { OrderPdfService } from './pdf/orderPdfService';
import { paymentToDto } from './app/paymentDtoMappers';
import type { AllocationInputDto, PaymentDraftInputDto } from '@shared/paymentDto';
import {
  PaymentServiceError,
  PaymentTransitionError,
  PaymentFinalizeError,
  AllocationError,
} from './app/paymentService';
import { PaymentMode, VoucherDirection } from '@shared/domain/payment';
import { PaymentPdfService } from './pdf/paymentPdfService';
import { PartyValidationError, DuplicatePartyError } from './app/partyService';
import { partyToDto, partyInputFromDto, groupToDto } from './app/partyDtoMappers';
import { PartyExcelImporter, type ImportPreview } from './party/excelImport';
import { PartyExcelExporter } from './party/excelExport';
import type {
  ExportRequest,
  ImportAsDto,
  ImportPreviewDto,
  PartyDto,
  PartyListRequest,
} from '@shared/partyDto';
import { PartyType } from '@shared/domain/party';
import { ProductValidationError, DuplicateProductError } from './app/productService';
import { productToDto, productInputFromDto, productGroupToDto } from './app/productDtoMappers';
import { ProductExcelImporter, type ProductImportPreview } from './product/excelImport';
import { ProductExcelExporter } from './product/excelExport';
import { StockExcel } from './product/stockExcel';
import { Money, type MoneyValue } from '@shared/domain/money';
import type {
  ProductDto,
  ProductExportRequest,
  ProductImportAsDto,
  ProductImportPreviewDto,
  ProductListRequest,
} from '@shared/productDto';
import { ItemType } from '@shared/domain/product';
import type { SettingsDefaults } from '@shared/domain/repositories';
import { randomUUID } from 'node:crypto';

/**
 * Registers all IPC request/response handlers, backed by the wired Application
 * (composition root). Every handler returns an IpcResult envelope so the
 * renderer gets a uniform success/typed-error shape and never sees a raw stack
 * trace. Money crosses the boundary as decimal strings (see dto.ts).
 */
export function registerIpcHandlers(
  paths: AppPaths,
  origin: TrustedOrigin,
  log: Logger = nullLogger,
): Application {
  const application = buildApplication(paths.databaseFile);
  const handle = makeHandle(origin, () => application.appLockService.isLocked(), log);

  // Render errors caught by the renderer's ErrorBoundary, for diagnostics.
  handle(IpcChannel.LogRendererError, async (payload) => {
    const p = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const message = typeof p.message === 'string' ? p.message.slice(0, 500) : 'unknown error';
    const stack = typeof p.stack === 'string' ? p.stack.slice(0, 4000) : undefined;
    log.error(`Renderer error: ${message}`, stack);
    return true;
  });
  const {
    invoiceService,
    challanService,
    orderService,
    paymentService,
    companyRepo,
    customerRepo,
    settingsService,
    pdfService,
  } = application;
  const challanPdfService = new ChallanPdfService();
  const orderPdfService = new OrderPdfService();
  const paymentPdfService = new PaymentPdfService();

  handle(IpcChannel.Ping, async () => 'pong');
  handle(IpcChannel.AppInfo, async () => ({
    name: app.getName(),
    version: app.getVersion(),
    dataDir: paths.dataDir,
    platform: process.platform,
  }));
  handle(IpcChannel.ClipboardWrite, async (payload) => {
    const text = v.optionalText(v.record(payload).text, 'Clipboard text', 100_000) ?? '';
    // Electron 44+: writeText is asynchronous (W3C Clipboard API alignment).
    await clipboard.writeText(text);
    return { ok: true };
  });

  // --- Calculation preview (pure) ---
  handle(IpcChannel.CalcPreview, async (payload) =>
    computePreview(v.record(payload, 'Calculation request') as unknown as CalcPreviewRequest),
  );

  // --- Company / settings ---
  handle(IpcChannel.CompanyGet, async () => {
    const c = companyRepo.getActive();
    return c ? companyToDto(c) : null;
  });
  handle(IpcChannel.CompanySave, async (payload) => {
    const company = companyFromDto(v.record(payload, 'Company') as unknown as CompanyDto);
    if (!company.id) {
      company.id = crypto.randomUUID();
    }
    companyRepo.save(company);
    return companyToDto(company);
  });

  handle(IpcChannel.SettingsGet, async () => ({
    tax: taxConfigToDto(settingsService.getTaxRateConfig()),
    numbering: settingsService.getNumberingConfig(),
    defaults: settingsService.getDefaults(),
  }));
  handle(IpcChannel.SettingsSave, async (payload) => {
    const p = v.record(payload, 'Settings');
    const tax = v.record(p.tax, 'Tax settings') as unknown as ReturnType<typeof taxConfigToDto>;
    const numbering = v.record(p.numbering, 'Numbering settings') as unknown as ReturnType<
      typeof settingsService.getNumberingConfig
    >;
    const defaults = v.record(p.defaults, 'Default settings') as unknown as SettingsDefaults;
    settingsService.saveTaxRateConfig(taxConfigFromDto(tax));
    settingsService.saveNumberingConfig(numbering);
    settingsService.saveDefaults(defaults);
    return true;
  });

  // --- Customers ---
  handle(IpcChannel.CustomerList, async (payload) => {
    const p = v.optionalRecord(payload);
    const includeInactive = v.optionalBool(p.includeInactive, 'Include inactive');
    return customerRepo.list(includeInactive).map(customerToDto);
  });
  handle(IpcChannel.CustomerGet, async (id) => {
    const c = customerRepo.get(v.id(id, 'Customer id'));
    return c ? customerToDto(c) : null;
  });
  handle(IpcChannel.CustomerSave, async (payload) => {
    const customer = customerFromDto(v.record(payload, 'Customer') as unknown as CustomerDto);
    if (!customer.id) customer.id = crypto.randomUUID();
    customerRepo.save(customer);
    return customerToDto(customer);
  });
  handle(IpcChannel.CustomerArchive, async (id) => {
    customerRepo.archive(v.id(id, 'Customer id'));
    return true;
  });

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

  // --- Delivery Challans ---
  handle(IpcChannel.ChallanCreateDraft, async () => challanToDto(challanService.createDraft()));

  handle(IpcChannel.ChallanSaveDraft, async (payload) => {
    const challan = challanFromDto(v.record(payload, 'Challan') as unknown as ChallanDto);
    challanService.saveDraft(challan);
    return { challan: challanToDto(challanService.get(challan.id)!) };
  });

  handle(IpcChannel.ChallanGet, async (id) => {
    const c = challanService.get(v.id(id, 'Challan id'));
    return c ? challanToDto(c) : null;
  });

  handle(IpcChannel.ChallanListSummaries, async () =>
    challanService.listSummaries().map(challanToDto),
  );

  handle(IpcChannel.ChallanListPage, async (payload) => {
    const filter = pageFilter(payload, DOCUMENT_STATUSES);
    const page = challanService.listPage(filter);
    return { ...pageMeta(filter, page.total), rows: page.rows.map(challanToDto) };
  });

  handle(IpcChannel.ChallanFinalize, async (payload) => {
    const p = v.record(payload);
    const challanId = v.id(p.id, 'Challan id');
    const challanDate = v.dateText(p.challanDate, 'Challan date');
    try {
      const c = challanService.finalize(challanId, {
        challanDate: new Date(challanDate),
        today: new Date(),
      });
      return challanToDto(c);
    } catch (err) {
      if (err instanceof ChallanFinalizationError && err.issues?.length) {
        throw new IpcThrown(
          'CHALLAN_FINALIZATION_BLOCKED',
          err.message,
          err.issues.map((message) => ({ field: '', message, severity: 'blocking' as const })),
        );
      }
      throw err;
    }
  });

  handle(IpcChannel.ChallanCancel, async (payload) => {
    const p = v.record(payload);
    return challanToDto(
      challanService.cancel(
        v.id(p.id, 'Challan id'),
        v.text(p.reason, 'Cancellation reason', 500),
        new Date(),
      ),
    );
  });

  handle(IpcChannel.ChallanDuplicate, async (id) =>
    challanToDto(challanService.duplicate(v.id(id, 'Challan id'))),
  );

  handle(IpcChannel.ChallanDeleteDraft, async (id) => {
    challanService.deleteDraft(v.id(id, 'Challan id'));
    return true;
  });

  handle(IpcChannel.ChallanPdfPreview, async (id) => {
    const challan = challanService.get(v.id(id, 'Challan id'));
    if (challan === null) throw new Error('challan not found');
    const pdf = await challanPdfService.render(challan);
    const previewDir = join(paths.dataDir, 'previews');
    await mkdir(previewDir, { recursive: true });
    const file = join(previewDir, `challan_preview_${challan.id}.pdf`);
    await writeFile(file, pdf);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return file;
  });

  handle(IpcChannel.ChallanPdfExport, async (payload) => {
    // The save location always comes from the main-process dialog, never the renderer.
    const challan = challanService.get(v.id(v.record(payload).id, 'Challan id'));
    if (challan === null) throw new Error('challan not found');
    if (!challan.challan_number) throw new Error('only finalized challans can be exported');

    const defaultPath = ChallanPdfService.defaultExportPath(
      paths.exportsDir,
      challan.challan_number,
    );
    const result = await dialog.showSaveDialog({
      title: 'Export Delivery Challan PDF',
      defaultPath,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    return challanPdfService.export(challan, result.filePath);
  });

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

  // --- Backup / restore ---
  const backupService = new BackupService(app.getVersion(), paths.backupsDir);

  handle(IpcChannel.BackupCreate, async () => {
    const { backupDir } = await backupService.create(application.db);
    return { backupDir };
  });

  // Reveal a file or folder in the OS file manager (Explorer).
  // Only folders the app itself writes to (backups, exports) may be revealed.
  handle(IpcChannel.RevealPath, async (payload) => {
    const target = v.requiredText(v.record(payload).path, 'Path', 1000);
    const caseInsensitive = process.platform === 'win32';
    const allowed = [paths.backupsDir, paths.exportsDir].some((root) =>
      isInsideDir(target, root, caseInsensitive),
    );
    if (!allowed) throw new IpcThrown('PATH_NOT_ALLOWED', 'This location cannot be opened.');
    shell.showItemInFolder(target);
    return { ok: true };
  });

  // The backup folder always comes from the main-process dialog, never the renderer.
  handle(IpcChannel.BackupRestore, async () => {
    const picked = await dialog.showOpenDialog({
      title: 'Select a backup folder to restore',
      defaultPath: paths.backupsDir,
      properties: ['openDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) throw new Error('restore cancelled');
    const backupDir = picked.filePaths[0];

    // Validate BEFORE touching the live DB.
    await backupService.validate(backupDir);

    // Capture the CURRENT (trusted) numbering high-water before restore (D-029).
    const trusted = application.db
      .prepare('SELECT company_id, financial_year, prefix, high_water_mark FROM invoice_sequences')
      .all() as TrustedScope[];

    // Close the live connection, then restore over it.
    application.close();
    await backupService.restore(backupDir, paths.databaseFile, trusted);

    // The app must relaunch to reopen the restored database; numbering stays
    // blocked (RECONCILIATION_PENDING) until reconciled after relaunch.
    log.info(`Database restored from ${backupDir}; relaunching for numbering reconciliation`);
    // Release the single-instance lock first so the relaunched process can take it.
    app.releaseSingleInstanceLock();
    app.relaunch();
    app.exit(0);
    return { restored: true };
  });

  // --- Parties (unified customer/vendor master) ---
  const { partyService, partyGroupService } = application;

  function roleOf(role: PartyListRequest['role']): PartyType | null {
    return role === 'ALL' ? null : role;
  }

  handle(IpcChannel.PartyList, async (payload) => {
    const raw = v.optionalRecord(payload);
    const p: PartyListRequest = {
      role: v.optionalOneOf(raw.role, PARTY_ROLES, 'Party role') ?? 'ALL',
      includeArchived: v.optionalBool(raw.includeArchived, 'Include archived'),
      search: v.optionalText(raw.search, 'Search', 200),
    };
    const parties = p.search
      ? partyService.search(p.search, roleOf(p.role), p.includeArchived)
      : partyService.list(roleOf(p.role), p.includeArchived);
    return parties.map(partyToDto);
  });

  handle(IpcChannel.PartyGet, async (id) => {
    const party = partyService.get(v.id(id, 'Party id'));
    return party ? partyToDto(party) : null;
  });

  handle(IpcChannel.PartySave, async (payload) => {
    const dto = v.record(payload, 'Party') as unknown as PartyDto;
    if (dto.id) v.id(dto.id, 'Party id');
    const input = partyInputFromDto(dto);
    try {
      const saved = dto.id
        ? partyService.updateParty(dto.id, input, dto.is_active)
        : partyService.createParty(input);
      return partyToDto(saved);
    } catch (err) {
      if (err instanceof PartyValidationError) {
        throw new IpcThrown(
          'PARTY_INVALID',
          err.errors[0] ?? 'Please fix the highlighted fields.',
          err.errors.map((message) => ({ field: '', message, severity: 'blocking' as const })),
        );
      }
      if (err instanceof DuplicatePartyError) {
        throw new IpcThrown('PARTY_DUPLICATE', err.message);
      }
      throw err;
    }
  });

  handle(IpcChannel.PartyArchive, async (id) => {
    return partyService.archive(v.id(id, 'Party id'));
  });

  handle(IpcChannel.PartyGroupList, async () =>
    partyGroupService.listGroups(false).map(groupToDto),
  );

  handle(IpcChannel.PartyGroupCreate, async (name) =>
    groupToDto(partyGroupService.createGroup(v.requiredText(name, 'Group name', 200))),
  );

  // Import: buildPreview parses+validates; the parsed preview is held server-side
  // keyed by a token so commit reuses it without re-uploading.
  const importCache = new Map<string, ImportPreview>();

  handle(IpcChannel.PartyImportPreview, async (payload) => {
    const p = {
      importAs: v.oneOf(v.record(payload).importAs, PARTY_IMPORT_AS, 'Import type'),
    };
    // Pick the file in the main process (the sandboxed renderer has no fs path).
    const picked = await dialog.showOpenDialog({
      title: 'Import Customers / Vendors from Excel',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) throw new Error('import cancelled');
    const importer = new PartyExcelImporter(partyService);
    const preview = await importer.buildPreview(picked.filePaths[0], p.importAs);
    const token = randomUUID();
    importCache.set(token, preview);
    const dto: ImportPreviewDto = {
      token,
      header_errors: preview.header_errors,
      rows: preview.rows.map((r) => ({
        row_number: r.row_number,
        company_name: r.data?.company_name ?? '(invalid row)',
        errors: r.errors,
        duplicate_of_name: r.duplicate_of_name,
        resolution: r.resolution,
        valid: r.data !== null,
      })),
      valid_count: preview.rows.filter((r) => r.data !== null).length,
      error_count: preview.rows.filter((r) => r.data === null).length,
      duplicate_count: preview.rows.filter((r) => r.data !== null && r.duplicate_of_id).length,
    };
    return dto;
  });

  handle(IpcChannel.PartyImportCommit, async (token) => {
    const key = v.id(token, 'Import session');
    const preview = importCache.get(key);
    if (!preview) throw new Error('import session expired; please re-open the file');
    const importer = new PartyExcelImporter(partyService);
    const result = importer.commit(preview);
    importCache.delete(key);
    return result;
  });

  handle(IpcChannel.PartyExport, async (payload) => {
    const raw = v.record(payload);
    const req: ExportRequest = {
      scope: v.oneOf(raw.scope, PARTY_EXPORT_SCOPES, 'Export scope'),
      includeArchived: v.optionalBool(raw.includeArchived, 'Include archived'),
    };
    const suggested = `parties_${req.scope.toLowerCase()}.xlsx`;
    const result = await dialog.showSaveDialog({
      title: 'Export Customers / Vendors',
      defaultPath: join(paths.exportsDir, suggested),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    const exporter = new PartyExcelExporter(partyService, partyGroupService);
    return exporter.export(req.scope, result.filePath, req.includeArchived);
  });

  // --- Products / services ---
  const { productService, productGroupService } = application;

  function groupNameMap(): Map<string, string> {
    return new Map(productGroupService.listGroups(true).map((g) => [g.id, g.name]));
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

  // --- Dashboard report ---
  handle(IpcChannel.DashboardReport, async () => application.reportService.build());

  // --- Stock ledger ---
  const { stockService } = application;

  // Online mode: `internet` is the OS's view of connectivity (a network is up),
  // not a guarantee that a given site is reachable.
  handle(IpcChannel.OnlineModeGet, async () => ({
    enabled: settingsService.isOnlineModeEnabled(),
    internet: net.isOnline(),
  }));
  handle(IpcChannel.OnlineModeSet, async (enabled) => {
    if (typeof enabled !== 'boolean') throw new IpcThrown('VALIDATION', 'Choose on or off');
    settingsService.setOnlineModeEnabled(enabled);
    return { enabled: settingsService.isOnlineModeEnabled(), internet: net.isOnline() };
  });

  handle(IpcChannel.InventoryGet, async () => settingsService.isInventoryEnabled());
  handle(IpcChannel.InventorySet, async (enabled) => {
    settingsService.setInventoryEnabled(v.bool(enabled, 'Inventory'));
    return settingsService.isInventoryEnabled();
  });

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

  // App Lock & Security
  handle(IpcChannel.AppLockGetStatus, async () => {
    return application.appLockService.getStatus();
  });

  const pinField = (payload: unknown, key: 'pin' | 'currentPin'): string | undefined => {
    return v.optionalText(v.optionalRecord(payload)[key], 'PIN', 64);
  };
  const lockCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof AppLockThrottledError) throw new IpcThrown('LOCKED_OUT', err.message);
      if (err instanceof AppLockError) throw new IpcThrown('VALIDATION', err.message);
      throw err;
    }
  };

  handle(IpcChannel.AppLockSetPin, async (payload) =>
    lockCall(async () => {
      await application.appLockService.setPin(
        pinField(payload, 'pin') ?? '',
        pinField(payload, 'currentPin'),
      );
      return true;
    }),
  );

  handle(IpcChannel.AppLockDisable, async (payload) =>
    lockCall(async () => {
      await application.appLockService.disable(pinField(payload, 'currentPin'));
      return true;
    }),
  );

  handle(IpcChannel.AppLockLock, async () => {
    application.appLockService.lock();
    return true;
  });

  handle(IpcChannel.AppLockSetAutoLock, async (payload) =>
    lockCall(async () => {
      const minutes = v.optionalRecord(payload).minutes;
      if (typeof minutes !== 'number')
        throw new IpcThrown('VALIDATION', 'Choose an auto-lock time');
      application.appLockService.setAutoLockMinutes(minutes);
      return true;
    }),
  );

  handle(IpcChannel.AppLockVerifyPin, async (payload) =>
    lockCall(() => application.appLockService.verifyPin(pinField(payload, 'pin') ?? '')),
  );

  return application;
}

// --- Payload shapes (see ipcValidate.ts) ---

const COPY_TYPES = Object.values(InvoiceCopyType);
const DIRECTIONS = Object.values(VoucherDirection);
const PAYMENT_MODES = Object.values(PaymentMode);
const PARTY_ROLES = ['ALL', ...Object.values(PartyType)] as const;
const PARTY_IMPORT_AS: readonly ImportAsDto[] = ['FILE', 'CUSTOMER', 'VENDOR', 'CUSTOMER_VENDOR'];
const PARTY_EXPORT_SCOPES: readonly ExportRequest['scope'][] = ['CUSTOMERS', 'VENDORS', 'BOTH'];
const ITEM_TYPE_FILTERS = ['ALL', ...Object.values(ItemType)] as const;
const PRODUCT_IMPORT_AS: readonly ProductImportAsDto[] = [
  'FILE',
  'PRODUCT',
  'SERVICE',
  'ADDITIONAL_CHARGES',
];
const PRODUCT_EXPORT_SCOPES: readonly ProductExportRequest['scope'][] = [
  'PRODUCTS',
  'SERVICES',
  'ADDITIONAL_CHARGES',
  'ALL',
];

const DOCUMENT_STATUSES = Object.values(InvoiceStatus);
const ORDER_STATUSES = Object.values(OrderStatus);
const ORDER_TYPES = Object.values(OrderType);

/** Shape-check a paged list request and normalize it (see shared/listPage.ts). */
function pageFilter(payload: unknown, statuses: readonly string[]): PageFilter {
  const p = v.optionalRecord(payload);
  return toPageFilter({
    search: v.optionalText(p.search, 'Search', MAX_SEARCH_LENGTH),
    status: v.optionalOneOf(p.status, statuses, 'Status'),
    offset: v.optionalInteger(p.offset, 'Offset', 0, 1_000_000),
    limit: v.optionalInteger(p.limit, 'Page size', 1, MAX_PAGE_SIZE),
  });
}

function pageMeta(
  filter: PageFilter,
  total: number,
): { total: number; offset: number; limit: number } {
  return { total, offset: filter.offset, limit: filter.limit };
}

/** An invoice DTO must at least be an object; field rules live in invoiceFromDto and the service. */
function invoiceDto(value: unknown): InvoiceDto {
  const dto = v.record(value, 'Invoice') as unknown as InvoiceDto;
  v.id(dto.id, 'Invoice id');
  return dto;
}

function paymentDraftInput(value: unknown): PaymentDraftInputDto {
  const p = v.record(value, 'Voucher');
  return {
    direction: v.oneOf(p.direction, DIRECTIONS, 'Voucher type'),
    party_id: v.optionalId(p.party_id, 'Party'),
    payment_date: v.text(p.payment_date ?? '', 'Payment date', 40),
    amount: v.text(p.amount ?? '', 'Amount', 30),
    mode: v.oneOf(p.mode, PAYMENT_MODES, 'Payment mode'),
    reference_no: v.text(p.reference_no ?? '', 'Reference no.', 100),
    remarks: v.text(p.remarks ?? '', 'Remarks', 1000),
  };
}

function allocationInputs(value: unknown): AllocationInputDto[] {
  return v.list(value, 'Allocations', 1000).map((item) => {
    const a = v.record(item, 'Allocation');
    return {
      invoice_id: v.id(a.invoice_id, 'Allocated invoice'),
      amount: v.text(a.amount, 'Allocated amount', 30),
    };
  });
}

function stockAdjustment(value: unknown): {
  productId: string;
  finalQty: MoneyValue;
  remarks: string;
} {
  const e = v.record(value, 'Stock entry');
  return {
    productId: v.id(e.product_id, 'Product id'),
    finalQty: new Money(v.decimalText(e.final_qty ?? '', 'Final quantity', '0')),
    remarks: v.text(e.remarks ?? '', 'Remarks', 500),
  };
}

function stockLogRequest(value: unknown): { product_id: string; from?: string; to?: string } {
  const p = v.record(value);
  return {
    product_id: v.id(p.product_id, 'Product id'),
    from: v.optionalDateText(p.from, 'From date'),
    to: v.optionalDateText(p.to, 'To date'),
  };
}

/** Render integer millis as a trimmed decimal-3 string (for stock in/out cells). */
function fromMillisString(millis: number): string {
  const neg = millis < 0;
  const abs = Math.abs(millis);
  const whole = Math.floor(abs / 1000);
  const frac = abs % 1000;
  let s = String(whole);
  if (frac > 0) s += '.' + String(frac).padStart(3, '0').replace(/0+$/, '');
  return neg ? `-${s}` : s;
}

function toIssues(
  issues: { field: string; message: string; severity: string }[],
): ValidationIssue[] {
  return issues.map((i) => ({
    field: i.field,
    message: i.message,
    severity: i.severity === 'BLOCKING' ? 'blocking' : 'warning',
  }));
}

/** A typed error that carries field issues to the renderer. */
class IpcThrown extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly issues?: ValidationIssue[],
  ) {
    super(message);
  }
}

/**
 * The payload stays `unknown` (it is untrusted and validated in the handler);
 * the return value must match the channel's response in IpcContract.
 */
type Handle = <C extends IpcChannel>(
  channel: C,
  fn: (payload: unknown) => Promise<IpcResponse<C>>,
) => void;

/**
 * Builds the handler registrar. Every handler rejects calls that do not come
 * from the app's own renderer page (see isTrustedSenderUrl), and, while App
 * Lock is locked, every channel except the lock screen's own. Results are
 * wrapped in an IpcResult envelope.
 */
function makeHandle(origin: TrustedOrigin, isLocked: () => boolean, log: Logger): Handle {
  return <C extends IpcChannel>(
    channel: C,
    fn: (payload: unknown) => Promise<IpcResponse<C>>,
  ): void => {
    ipcMain.handle(channel, async (event, payload): Promise<IpcResult<IpcResponse<C>>> => {
      if (!isTrustedSenderUrl(event.senderFrame?.url, origin)) {
        log.warn(`IPC ${channel} rejected: untrusted sender`);
        return { ok: false, error: { code: 'FORBIDDEN_SENDER', message: 'request rejected' } };
      }
      if (!isChannelAllowed(channel, isLocked())) {
        return {
          ok: false,
          error: { code: 'APP_LOCKED', message: 'The app is locked. Enter your PIN.' },
        };
      }
      return runHandler(channel, fn, payload, log);
    });
  };
}

/** A user closing a save/open dialog is not a failure worth logging. */
const USER_CANCELLED = /\bcancelled$/;

async function runHandler<T>(
  channel: string,
  fn: (payload: unknown) => Promise<T>,
  payload: unknown,
  log: Logger,
): Promise<IpcResult<T>> {
  try {
    const data = await fn(payload);
    return { ok: true, data };
  } catch (err) {
    if (err instanceof IpcThrown) {
      return { ok: false, error: { code: err.code, message: err.message, issues: err.issues } };
    }
    if (err instanceof IpcValidationError) {
      log.warn(`IPC ${channel} rejected: ${err.message}`);
      return { ok: false, error: { code: err.code, message: err.message } };
    }
    const raw = err instanceof Error ? err.message : '';
    if (!USER_CANCELLED.test(raw)) log.error(`IPC ${channel} failed`, err);
    return { ok: false, error: { code: 'HANDLER_ERROR', message: publicErrorMessage(err) } };
  }
}
