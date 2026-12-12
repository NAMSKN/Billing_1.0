import type { Asset, Company, Customer, Invoice, SequenceState, TaxRateConfig } from './models';
import type { Challan } from './challan';
import type { Order } from './order';
import type { Payment, PaymentAllocation } from './payment';
import type { NumberingConfig } from './numbering';
import type { HeaderPage, PageFilter } from '../listPage';

/**
 * Repository ports (interfaces). The domain/application layers depend on these,
 * not on concrete SQLite classes (architecture: dependencies point inward).
 * SQLite implementations live in the main process under src/main/db.
 */

export interface CompanyRepository {
  getActive(): Company | null;
  get(id: string): Company | null;
  save(company: Company): void;
}

export interface CustomerRepository {
  list(includeInactive?: boolean): Customer[];
  get(id: string): Customer | null;
  save(customer: Customer): void;
  archive(id: string): void;
}

/** An invoice header with the party name used for display and search. */
export interface InvoicePageRow {
  invoice: Invoice;
  /** Snapshot name for finalized invoices, else the customer or party master name. */
  party_name: string;
}

export interface InvoiceRepository {
  get(id: string): Invoice | null;
  listSummaries(): Invoice[];
  /** One page of headers, newest first, filtered in SQL. */
  listPage(filter: PageFilter): HeaderPage<InvoicePageRow>;
  save(invoice: Invoice): void;
  deleteDraft(id: string): void;
}

export interface ChallanRepository {
  get(id: string): Challan | null;
  listSummaries(): Challan[];
  listPage(filter: PageFilter): HeaderPage<Challan>;
  save(challan: Challan): void;
  deleteDraft(id: string): void;
}

export interface PaymentRepository {
  get(id: string): Payment | null;
  listSummaries(): Payment[];
  listPage(filter: PageFilter, direction: string): HeaderPage<Payment>;
  /** Confirmed allocations against a given invoice (for outstanding derivation). */
  confirmedAllocationsForInvoice(invoiceId: string): PaymentAllocation[];
  /** Every confirmed allocation, in one query (for reports over many invoices). */
  confirmedAllocations(): PaymentAllocation[];
  save(payment: Payment): void;
  deleteDraft(id: string): void;
}

export interface OrderRepository {
  get(id: string): Order | null;
  listSummaries(): Order[];
  /** `orderType` null means all types. */
  listPage(filter: PageFilter, orderType: string | null): HeaderPage<Order>;
  save(order: Order): void;
  deleteDraft(id: string): void;
}

export interface SequenceRepository {
  get(companyId: string, financialYear: string, prefix: string): SequenceState | null;
  save(state: SequenceState): void;
}

export interface AssetRepository {
  get(id: string): Asset | null;
  save(asset: Asset): void;
}

export interface SettingsRepository {
  getTaxRateConfig(): TaxRateConfig;
  saveTaxRateConfig(config: TaxRateConfig): void;
  getNumberingConfig(): NumberingConfig;
  saveNumberingConfig(config: NumberingConfig): void;
  getDefaults(): SettingsDefaults;
  saveDefaults(defaults: SettingsDefaults): void;
  getFlag(key: string, fallback: boolean): boolean;
  setFlag(key: string, value: boolean): void;
}

export interface SettingsDefaults {
  payment_terms: string;
  notes: string;
  terms: string;
  declaration: string;
}
