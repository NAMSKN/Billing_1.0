/**
 * Typed IPC contract: for every channel in IpcChannel, the request the
 * renderer sends and the response data main returns (inside IpcResult).
 *
 * Used by:
 * - the preload (`invoke`), so each window.api method returns
 *   Promise<IpcResult<Response>> for its channel;
 * - the main-process `handle()`, so a handler that returns the wrong shape
 *   fails to compile;
 * - the renderer's `unwrap()`, which infers the data type from the promise.
 *
 * Requests are still validated at runtime in main (src/main/ipcValidate.ts):
 * these types describe what a well-behaved renderer sends, not a guarantee.
 * Money crosses the boundary as decimal strings (see dto.ts).
 */
import type { IpcChannel, AppInfo, ValidationIssue } from './ipc';
import type {
  CalcPreviewRequest,
  CalcPreviewResponse,
  CompanyDto,
  CustomerDto,
  InvoiceDto,
  TaxRateConfigDto,
} from './dto';
import type { ChallanDto } from './challanDto';
import type { OrderDto } from './orderDto';
import type {
  AllocatableInvoiceDto,
  AllocationInputDto,
  PaymentDraftInputDto,
  PaymentDto,
} from './paymentDto';
import type {
  ExportRequest,
  ImportAsDto,
  ImportPreviewDto,
  ImportResultDto,
  PartyDto,
  PartyGroupDto,
  PartyListRequest,
} from './partyDto';
import type {
  ProductDto,
  ProductExportRequest,
  ProductGroupDto,
  ProductImportAsDto,
  ProductImportPreviewDto,
  ProductImportResultDto,
  ProductListRequest,
} from './productDto';
import type {
  StockImportPreviewDto,
  StockImportResultDto,
  StockLogResponse,
  StockRowDto,
} from './stockDto';
import type { DashboardReport } from './reportDto';
import type { InvoiceCopyType, PaymentStatus } from './domain/enums';
import type { VoucherDirection } from './domain/payment';
import type { NumberingConfig } from './domain/numbering';
import type { SettingsDefaults } from './domain/repositories';
import type { BomLine, ProductionBatchDto } from './domain/manufacturing';
import type { CashEntryRecord } from './domain/cashBook';
import type { CostCentreRecord } from './domain/costCentres';
import type { AppLockStatus } from './domain/appLock';
import type {
  ListPage,
  ListPageRequest,
  OrderListPageRequest,
  PaymentListPageRequest,
} from './listPage';

// --- Shared request/response shapes ---

export interface SettingsDto {
  tax: TaxRateConfigDto;
  numbering: NumberingConfig;
  defaults: SettingsDefaults;
}

export interface OnlineModeStatus {
  enabled: boolean;
  /** The OS reports a network connection (not a guarantee a site is reachable). */
  internet: boolean;
}

export interface SaveInvoiceDraftResponse {
  invoice: InvoiceDto;
  warnings: ValidationIssue[];
}

export interface ReadinessResponse {
  blocking: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface CancelRequest {
  id: string;
  reason: string;
}

export interface StockAdjustRequest {
  product_id: string;
  final_qty: string;
  remarks: string;
}

export interface StockAdjustResponse {
  adjusted: number;
  unchanged: number;
}

export interface StockLogRequest {
  product_id: string;
  from?: string;
  to?: string;
}

/** Partial lists: omitted filters take the main-process defaults. */
export type PartyListQuery = Partial<PartyListRequest>;
export type ProductListQuery = Partial<ProductListRequest>;

type Req<Request, Response> = { request: Request; response: Response };

/** Channel -> request and response. Every IpcChannel must appear (checked below). */
export interface IpcContract {
  'app:ping': Req<void, string>;
  'app:info': Req<void, AppInfo>;
  'app:clipboardWrite': Req<{ text: string }, { ok: true }>;
  'app:logRendererError': Req<{ message: string; stack?: string }, boolean>;

  'calc:preview': Req<CalcPreviewRequest, CalcPreviewResponse>;

  'company:get': Req<void, CompanyDto | null>;
  'company:save': Req<CompanyDto, CompanyDto>;
  'settings:get': Req<void, SettingsDto>;
  'settings:save': Req<SettingsDto, boolean>;

  'customer:list': Req<{ includeInactive?: boolean } | undefined, CustomerDto[]>;
  'customer:get': Req<string, CustomerDto | null>;
  'customer:save': Req<CustomerDto, CustomerDto>;
  'customer:archive': Req<string, boolean>;

  'invoice:createDraft': Req<void, InvoiceDto>;
  'invoice:saveDraft': Req<InvoiceDto, SaveInvoiceDraftResponse>;
  'invoice:get': Req<string, InvoiceDto | null>;
  'invoice:listSummaries': Req<void, InvoiceDto[]>;
  'invoice:listPage': Req<ListPageRequest, ListPage<InvoiceDto>>;
  'invoice:checkReadiness': Req<
    { invoice: InvoiceDto; invoiceDate: string; dueDate?: string | null },
    ReadinessResponse
  >;
  'invoice:finalize': Req<{ id: string; invoiceDate: string; dueDate?: string | null }, InvoiceDto>;
  'invoice:cancel': Req<CancelRequest & { replacementInvoiceId?: string | null }, InvoiceDto>;
  'invoice:duplicate': Req<string, InvoiceDto>;
  'invoice:setPaymentStatus': Req<{ id: string; status: PaymentStatus }, InvoiceDto>;
  'invoice:setCostCentre': Req<{ id: string; costCentreId: string | null }, InvoiceDto>;
  'invoice:deleteDraft': Req<string, boolean>;

  'onlineMode:get': Req<void, OnlineModeStatus>;
  'onlineMode:set': Req<boolean, OnlineModeStatus>;

  'pdf:preview': Req<string | { id: string; copyType?: InvoiceCopyType }, string>;
  'pdf:export': Req<{ id: string; copyType?: InvoiceCopyType; copies?: InvoiceCopyType[] }, string>;

  'challan:createDraft': Req<void, ChallanDto>;
  'challan:saveDraft': Req<ChallanDto, { challan: ChallanDto }>;
  'challan:get': Req<string, ChallanDto | null>;
  'challan:listSummaries': Req<void, ChallanDto[]>;
  'challan:listPage': Req<ListPageRequest, ListPage<ChallanDto>>;
  'challan:finalize': Req<{ id: string; challanDate: string }, ChallanDto>;
  'challan:cancel': Req<CancelRequest, ChallanDto>;
  'challan:duplicate': Req<string, ChallanDto>;
  'challan:deleteDraft': Req<string, boolean>;
  'challan:pdfPreview': Req<string, string>;
  'challan:pdfExport': Req<{ id: string }, string>;

  'order:createDraft': Req<void, OrderDto>;
  'order:saveDraft': Req<OrderDto, { order: OrderDto }>;
  'order:get': Req<string, OrderDto | null>;
  'order:listSummaries': Req<void, OrderDto[]>;
  'order:listPage': Req<OrderListPageRequest, ListPage<OrderDto>>;
  'order:confirm': Req<{ id: string; orderDate: string }, OrderDto>;
  'order:complete': Req<string, OrderDto>;
  'order:cancel': Req<CancelRequest, OrderDto>;
  'order:duplicate': Req<string, OrderDto>;
  'order:deleteDraft': Req<string, boolean>;
  'order:convertToInvoice': Req<string, { invoiceId: string }>;
  'order:pdfPreview': Req<string, string>;
  'order:pdfExport': Req<{ id: string }, string>;

  'payment:createDraft': Req<VoucherDirection, PaymentDto>;
  'payment:saveDraft': Req<{ id: string; input: PaymentDraftInputDto }, PaymentDto>;
  'payment:get': Req<string, PaymentDto | null>;
  'payment:listSummaries': Req<void, PaymentDto[]>;
  'payment:listPage': Req<PaymentListPageRequest, ListPage<PaymentDto>>;
  'payment:finalize': Req<{ id: string; paymentDate: string }, PaymentDto>;
  'payment:cancel': Req<CancelRequest, PaymentDto>;
  'payment:deleteDraft': Req<string, boolean>;
  'payment:duplicate': Req<string, PaymentDto>;
  'payment:allocatableInvoices': Req<string, AllocatableInvoiceDto[]>;
  'payment:setDraftAllocations': Req<{ id: string; allocations: AllocationInputDto[] }, PaymentDto>;
  'payment:confirmAllocations': Req<{ id: string; allocations: AllocationInputDto[] }, PaymentDto>;
  'payment:pdfPreview': Req<string, string>;
  'payment:pdfExport': Req<{ id: string }, string>;

  'backup:create': Req<void, { backupDir: string }>;
  'backup:restore': Req<void, { restored: true }>;
  'shell:revealPath': Req<{ path: string }, { ok: true }>;

  'party:list': Req<PartyListQuery | undefined, PartyDto[]>;
  'party:get': Req<string, PartyDto | null>;
  'party:save': Req<PartyDto, PartyDto>;
  'party:archive': Req<string, boolean>;
  'party:groupList': Req<void, PartyGroupDto[]>;
  'party:groupCreate': Req<string, PartyGroupDto>;
  'party:importPreview': Req<{ importAs: ImportAsDto }, ImportPreviewDto>;
  'party:importCommit': Req<string, ImportResultDto>;
  'party:export': Req<ExportRequest, string>;

  'product:list': Req<ProductListQuery | undefined, ProductDto[]>;
  'product:get': Req<string, ProductDto | null>;
  'product:save': Req<ProductDto, ProductDto>;
  'product:archive': Req<string, boolean>;
  'product:sellable': Req<void, ProductDto[]>;
  'product:groupList': Req<void, ProductGroupDto[]>;
  'product:groupCreate': Req<string, ProductGroupDto>;
  'product:groupRename': Req<{ id: string; name: string }, ProductGroupDto>;
  'product:groupArchive': Req<string, ProductGroupDto>;
  'product:importPreview': Req<{ importAs: ProductImportAsDto }, ProductImportPreviewDto>;
  'product:importCommit': Req<string, ProductImportResultDto>;
  'product:export': Req<ProductExportRequest, string>;

  'dashboard:report': Req<void, DashboardReport>;

  'stock:list': Req<void, StockRowDto[]>;
  'stock:adjust': Req<StockAdjustRequest, StockAdjustResponse>;
  'stock:adjustMany': Req<{ entries: StockAdjustRequest[] }, StockAdjustResponse>;
  'stock:log': Req<StockLogRequest, StockLogResponse>;
  'stock:bulkExport': Req<void, string>;
  'stock:bulkImportPreview': Req<void, StockImportPreviewDto>;
  'stock:bulkImportCommit': Req<string, StockImportResultDto>;
  'stock:logExport': Req<StockLogRequest, string>;
  'inventory:get': Req<void, boolean>;
  'inventory:set': Req<boolean, boolean>;

  'manufacturing:getBom': Req<string, BomLine[]>;
  'manufacturing:saveBom': Req<{ productId: string; lines: BomLine[] }, boolean>;
  'manufacturing:recordProduction': Req<
    { productId: string; quantity: number; date: string; note?: string },
    ProductionBatchDto
  >;
  'manufacturing:listBatches': Req<void, ProductionBatchDto[]>;
  'manufacturing:deleteBatch': Req<string, boolean>;

  'cash:list': Req<void, CashEntryRecord[]>;
  'cash:save': Req<CashEntryRecord, boolean>;
  'cash:delete': Req<string, boolean>;

  'costCentre:list': Req<void, CostCentreRecord[]>;
  'costCentre:save': Req<Pick<CostCentreRecord, 'id' | 'name' | 'code' | 'created_at'>, boolean>;
  'costCentre:archive': Req<string, boolean>;

  'appLock:getStatus': Req<void, AppLockStatus>;
  'appLock:setPin': Req<{ pin: string; currentPin?: string }, boolean>;
  'appLock:disable': Req<{ currentPin: string }, boolean>;
  'appLock:verifyPin': Req<{ pin: string }, boolean>;
  'appLock:lock': Req<void, boolean>;
  'appLock:setAutoLock': Req<{ minutes: number }, boolean>;
}

export type IpcRequest<C extends IpcChannel> = IpcContract[C]['request'];
export type IpcResponse<C extends IpcChannel> = IpcContract[C]['response'];

// Compile-time completeness: every channel has a contract entry, and every
// contract entry is a real channel. A mismatch makes one of these an error.
type MustBeNever<T extends never> = T;
export type MissingContractEntries = MustBeNever<Exclude<IpcChannel, keyof IpcContract>>;
export type UnknownContractEntries = MustBeNever<Exclude<keyof IpcContract, IpcChannel>>;
