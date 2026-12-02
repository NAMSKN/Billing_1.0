import { contextBridge, ipcRenderer } from 'electron';
import { IpcChannel, IpcEvent, type IpcResult } from '@shared/ipc';
import type { IpcRequest, IpcResponse } from '@shared/ipcContract';

/**
 * Preload script. Runs in an isolated context (contextIsolation: true) with no
 * Node integration. It exposes exactly ONE object, `window.api`, whose methods
 * are thin, allow-listed wrappers over ipcRenderer.invoke for known channels.
 *
 * The renderer can never reach ipcRenderer, require, or the filesystem
 * directly — only the named methods below. Channel names are validated against
 * the shared allow-list so a compromised renderer cannot invoke arbitrary IPC.
 *
 * Parameter and result types come from the shared IpcContract, so the
 * renderer, this file and the main-process handlers agree at compile time.
 */

const ALLOWED = new Set<string>(Object.values(IpcChannel));

/** Typed by IpcContract: the payload and the result data follow the channel's entry. */
function invoke<C extends IpcChannel>(
  channel: C,
  ...args: IpcRequest<C> extends void ? [] : [payload: IpcRequest<C>]
): Promise<IpcResult<IpcResponse<C>>> {
  const payload: unknown = args[0];
  if (!ALLOWED.has(channel)) {
    return Promise.resolve({
      ok: false,
      error: { code: 'FORBIDDEN_CHANNEL', message: `channel not allowed: ${channel}` },
    });
  }
  return ipcRenderer.invoke(channel, payload);
}

/** Request type for a channel (shorthand for the method signatures below). */
type Rq<C extends IpcChannel> = IpcRequest<C>;
const C = IpcChannel;

const api = {
  ping: () => invoke(C.Ping),
  appInfo: () => invoke(C.AppInfo),
  clipboardWrite: (text: string) => invoke(C.ClipboardWrite, { text }),
  /** Writes a caught render error to the local log file (main process). */
  logRendererError: (message: string, stack?: string) =>
    invoke(C.LogRendererError, { message, stack }),

  calcPreview: (payload: Rq<typeof C.CalcPreview>) => invoke(C.CalcPreview, payload),

  company: {
    get: () => invoke(C.CompanyGet),
    save: (payload: Rq<typeof C.CompanySave>) => invoke(C.CompanySave, payload),
  },
  settings: {
    get: () => invoke(C.SettingsGet),
    save: (payload: Rq<typeof C.SettingsSave>) => invoke(C.SettingsSave, payload),
  },
  customers: {
    list: (payload?: Rq<typeof C.CustomerList>) => invoke(C.CustomerList, payload),
    get: (id: string) => invoke(C.CustomerGet, id),
    save: (payload: Rq<typeof C.CustomerSave>) => invoke(C.CustomerSave, payload),
    archive: (id: string) => invoke(C.CustomerArchive, id),
  },
  invoices: {
    createDraft: () => invoke(C.InvoiceCreateDraft),
    saveDraft: (payload: Rq<typeof C.InvoiceSaveDraft>) => invoke(C.InvoiceSaveDraft, payload),
    get: (id: string) => invoke(C.InvoiceGet, id),
    listSummaries: () => invoke(C.InvoiceListSummaries),
    listPage: (payload: Rq<typeof C.InvoiceListPage>) => invoke(C.InvoiceListPage, payload),
    checkReadiness: (payload: Rq<typeof C.InvoiceCheckReadiness>) =>
      invoke(C.InvoiceCheckReadiness, payload),
    finalize: (payload: Rq<typeof C.InvoiceFinalize>) => invoke(C.InvoiceFinalize, payload),
    cancel: (payload: Rq<typeof C.InvoiceCancel>) => invoke(C.InvoiceCancel, payload),
    duplicate: (id: string) => invoke(C.InvoiceDuplicate, id),
    setPaymentStatus: (payload: Rq<typeof C.InvoiceSetPaymentStatus>) =>
      invoke(C.InvoiceSetPaymentStatus, payload),
    /** null untags. Works on drafts and finalized invoices. */
    setCostCentre: (id: string, costCentreId: string | null) =>
      invoke(C.InvoiceSetCostCentre, { id, costCentreId }),
    deleteDraft: (id: string) => invoke(C.InvoiceDeleteDraft, id),
  },
  pdf: {
    preview: (payload: Rq<typeof C.PdfPreview>) => invoke(C.PdfPreview, payload),
    export: (payload: Rq<typeof C.PdfExport>) => invoke(C.PdfExport, payload),
  },
  challans: {
    createDraft: () => invoke(C.ChallanCreateDraft),
    saveDraft: (payload: Rq<typeof C.ChallanSaveDraft>) => invoke(C.ChallanSaveDraft, payload),
    get: (id: string) => invoke(C.ChallanGet, id),
    listSummaries: () => invoke(C.ChallanListSummaries),
    listPage: (payload: Rq<typeof C.ChallanListPage>) => invoke(C.ChallanListPage, payload),
    finalize: (payload: Rq<typeof C.ChallanFinalize>) => invoke(C.ChallanFinalize, payload),
    cancel: (payload: Rq<typeof C.ChallanCancel>) => invoke(C.ChallanCancel, payload),
    duplicate: (id: string) => invoke(C.ChallanDuplicate, id),
    deleteDraft: (id: string) => invoke(C.ChallanDeleteDraft, id),
    pdfPreview: (id: string) => invoke(C.ChallanPdfPreview, id),
    pdfExport: (payload: Rq<typeof C.ChallanPdfExport>) => invoke(C.ChallanPdfExport, payload),
  },
  orders: {
    createDraft: () => invoke(C.OrderCreateDraft),
    saveDraft: (payload: Rq<typeof C.OrderSaveDraft>) => invoke(C.OrderSaveDraft, payload),
    get: (id: string) => invoke(C.OrderGet, id),
    listSummaries: () => invoke(C.OrderListSummaries),
    listPage: (payload: Rq<typeof C.OrderListPage>) => invoke(C.OrderListPage, payload),
    confirm: (payload: Rq<typeof C.OrderConfirm>) => invoke(C.OrderConfirm, payload),
    complete: (id: string) => invoke(C.OrderComplete, id),
    cancel: (payload: Rq<typeof C.OrderCancel>) => invoke(C.OrderCancel, payload),
    duplicate: (id: string) => invoke(C.OrderDuplicate, id),
    deleteDraft: (id: string) => invoke(C.OrderDeleteDraft, id),
    convertToInvoice: (id: string) => invoke(C.OrderConvertToInvoice, id),
    pdfPreview: (id: string) => invoke(C.OrderPdfPreview, id),
    pdfExport: (payload: Rq<typeof C.OrderPdfExport>) => invoke(C.OrderPdfExport, payload),
  },
  payments: {
    createDraft: (direction: Rq<typeof C.PaymentCreateDraft>) =>
      invoke(C.PaymentCreateDraft, direction),
    saveDraft: (payload: Rq<typeof C.PaymentSaveDraft>) => invoke(C.PaymentSaveDraft, payload),
    get: (id: string) => invoke(C.PaymentGet, id),
    listSummaries: () => invoke(C.PaymentListSummaries),
    listPage: (payload: Rq<typeof C.PaymentListPage>) => invoke(C.PaymentListPage, payload),
    finalize: (payload: Rq<typeof C.PaymentFinalize>) => invoke(C.PaymentFinalize, payload),
    cancel: (payload: Rq<typeof C.PaymentCancel>) => invoke(C.PaymentCancel, payload),
    deleteDraft: (id: string) => invoke(C.PaymentDeleteDraft, id),
    duplicate: (id: string) => invoke(C.PaymentDuplicate, id),
    allocatableInvoices: (id: string) => invoke(C.PaymentAllocatableInvoices, id),
    setDraftAllocations: (payload: Rq<typeof C.PaymentSetDraftAllocations>) =>
      invoke(C.PaymentSetDraftAllocations, payload),
    confirmAllocations: (payload: Rq<typeof C.PaymentConfirmAllocations>) =>
      invoke(C.PaymentConfirmAllocations, payload),
    pdfPreview: (id: string) => invoke(C.PaymentPdfPreview, id),
    pdfExport: (payload: Rq<typeof C.PaymentPdfExport>) => invoke(C.PaymentPdfExport, payload),
  },
  backup: {
    create: () => invoke(C.BackupCreate),
    // The folder is always picked in a main-process dialog.
    restore: () => invoke(C.BackupRestore),
  },
  shell: {
    reveal: (path: string) => invoke(C.RevealPath, { path }),
  },
  parties: {
    list: (payload?: Rq<typeof C.PartyList>) => invoke(C.PartyList, payload),
    get: (id: string) => invoke(C.PartyGet, id),
    save: (payload: Rq<typeof C.PartySave>) => invoke(C.PartySave, payload),
    archive: (id: string) => invoke(C.PartyArchive, id),
    groupList: () => invoke(C.PartyGroupList),
    groupCreate: (name: string) => invoke(C.PartyGroupCreate, name),
    importPreview: (payload: Rq<typeof C.PartyImportPreview>) =>
      invoke(C.PartyImportPreview, payload),
    importCommit: (token: string) => invoke(C.PartyImportCommit, token),
    export: (payload: Rq<typeof C.PartyExport>) => invoke(C.PartyExport, payload),
  },
  products: {
    list: (payload?: Rq<typeof C.ProductList>) => invoke(C.ProductList, payload),
    get: (id: string) => invoke(C.ProductGet, id),
    save: (payload: Rq<typeof C.ProductSave>) => invoke(C.ProductSave, payload),
    archive: (id: string) => invoke(C.ProductArchive, id),
    sellable: () => invoke(C.ProductSellable),
    groupList: () => invoke(C.ProductGroupList),
    groupCreate: (name: string) => invoke(C.ProductGroupCreate, name),
    groupRename: (payload: Rq<typeof C.ProductGroupRename>) =>
      invoke(C.ProductGroupRename, payload),
    groupArchive: (id: string) => invoke(C.ProductGroupArchive, id),
    importPreview: (payload: Rq<typeof C.ProductImportPreview>) =>
      invoke(C.ProductImportPreview, payload),
    importCommit: (token: string) => invoke(C.ProductImportCommit, token),
    export: (payload: Rq<typeof C.ProductExport>) => invoke(C.ProductExport, payload),
  },
  dashboard: {
    report: () => invoke(C.DashboardReport),
  },
  stock: {
    list: () => invoke(C.StockList),
    adjust: (payload: Rq<typeof C.StockAdjust>) => invoke(C.StockAdjust, payload),
    adjustMany: (payload: Rq<typeof C.StockAdjustMany>) => invoke(C.StockAdjustMany, payload),
    log: (payload: Rq<typeof C.StockLog>) => invoke(C.StockLog, payload),
    bulkExport: () => invoke(C.StockBulkExport),
    bulkImportPreview: () => invoke(C.StockBulkImportPreview),
    bulkImportCommit: (token: string) => invoke(C.StockBulkImportCommit, token),
    logExport: (payload: Rq<typeof C.StockLogExport>) => invoke(C.StockLogExport, payload),
  },
  onlineMode: {
    get: () => invoke(C.OnlineModeGet),
    set: (enabled: boolean) => invoke(C.OnlineModeSet, enabled),
  },
  inventory: {
    get: () => invoke(C.InventoryGet),
    set: (enabled: boolean) => invoke(C.InventorySet, enabled),
  },
  manufacturing: {
    getBom: (productId: string) => invoke(C.ManufacturingGetBom, productId),
    saveBom: (payload: Rq<typeof C.ManufacturingSaveBom>) =>
      invoke(C.ManufacturingSaveBom, payload),
    recordProduction: (payload: Rq<typeof C.ManufacturingRecordProduction>) =>
      invoke(C.ManufacturingRecordProduction, payload),
    listBatches: () => invoke(C.ManufacturingListBatches),
    deleteBatch: (id: string) => invoke(C.ManufacturingDeleteBatch, id),
  },
  cashBook: {
    list: () => invoke(C.CashBookList),
    /** Validated again in main (parseCashEntryInput). */
    save: (entry: Rq<typeof C.CashBookSave>) => invoke(C.CashBookSave, entry),
    delete: (id: string) => invoke(C.CashBookDelete, id),
  },
  costCentres: {
    list: () => invoke(C.CostCentreList),
    /** Validated again in main (parseCostCentreInput); an empty code is derived from the name. */
    save: (centre: Rq<typeof C.CostCentreSave>) => invoke(C.CostCentreSave, centre),
    archive: (id: string) => invoke(C.CostCentreArchive, id),
  },
  appLock: {
    getStatus: () => invoke(C.AppLockGetStatus),
    /** currentPin is required when a PIN is already set. */
    setPin: (pin: string, currentPin?: string) => invoke(C.AppLockSetPin, { pin, currentPin }),
    disable: (currentPin: string) => invoke(C.AppLockDisable, { currentPin }),
    verifyPin: (pin: string) => invoke(C.AppLockVerifyPin, { pin }),
    lock: () => invoke(C.AppLockLock),
    setAutoLock: (minutes: number) => invoke(C.AppLockSetAutoLock, { minutes }),
    /**
     * Called when main locks the app by itself. The callback gets no arguments
     * (the IPC event object is never exposed). Returns an unsubscribe function.
     */
    onLocked: (callback: () => void): (() => void) => {
      const listener = () => callback();
      ipcRenderer.on(IpcEvent.AppLocked, listener);
      return () => {
        ipcRenderer.removeListener(IpcEvent.AppLocked, listener);
      };
    },
  },
};

export type RendererApi = typeof api;

contextBridge.exposeInMainWorld('api', api);
