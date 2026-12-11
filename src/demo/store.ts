import type { AddressDto, CompanyDto, InvoiceDto } from '@shared/dto';
import type { ChallanDto } from '@shared/challanDto';
import type { OrderDto } from '@shared/orderDto';
import type { PaymentDto } from '@shared/paymentDto';
import type { PartyDto, PartyGroupDto } from '@shared/partyDto';
import type { ProductDto, ProductGroupDto } from '@shared/productDto';
import type { SettingsDto } from '@shared/ipcContract';
import type { BomLine, ProductionBatchDto } from '@shared/domain/manufacturing';
import type { CashEntryRecord } from '@shared/domain/cashBook';
import type { CostCentreRecord } from '@shared/domain/costCentres';
import { DEFAULT_NUMBERING_CONFIG } from '@shared/domain/numbering';
import { systemClock, runtimeIdGenerator, isoDate, type Clock, type IdGenerator } from './ids';

/** One signed stock movement. `delta` is an exact decimal string (3 dp). */
export interface StockMovement {
  id: string;
  product_id: string;
  delta: string;
  reason: 'OPENING' | 'ADJUSTMENT';
  remarks: string;
  /** ISO timestamp. */
  created_at: string;
}

export interface AppLockState {
  /** Plain PIN: the demo has nothing to protect and keeps no storage. */
  pin: string | null;
  autoLockMinutes: number;
  unlocked: boolean;
  failedAttempts: number;
  /** ISO timestamp until which PIN checks are refused, or ''. */
  lockedUntil: string;
  listeners: Set<() => void>;
}

/**
 * Seller and party details frozen when a document is finalized, so a finalized
 * document previews from this record and never from the live masters.
 */
export interface FrozenDocument {
  company: CompanyDto;
  bill_to: AddressDto;
  ship_to: AddressDto;
  party_phone: string;
  tax_amount_words: string;
}

export interface DemoFlags {
  inventoryOn: boolean;
  onlineMode: boolean;
}

/**
 * All demo state, held in memory and closed over by the handlers. Nothing is
 * persisted: reloading the page restores the seed data.
 */
export interface DemoStore {
  readonly clock: Clock;
  readonly newId: IdGenerator;
  company: CompanyDto;
  settings: SettingsDto;
  readonly parties: Map<string, PartyDto>;
  readonly partyGroups: Map<string, PartyGroupDto>;
  readonly products: Map<string, ProductDto>;
  readonly productGroups: Map<string, ProductGroupDto>;
  readonly stockMovements: StockMovement[];
  readonly invoices: Map<string, InvoiceDto>;
  readonly challans: Map<string, ChallanDto>;
  readonly orders: Map<string, OrderDto>;
  readonly payments: Map<string, PaymentDto>;
  /** Document id -> seller/party details frozen at finalization or confirmation. */
  readonly frozen: Map<string, FrozenDocument>;
  readonly cashEntries: Map<string, CashEntryRecord>;
  readonly costCentres: Map<string, CostCentreRecord>;
  readonly boms: Map<string, BomLine[]>;
  readonly batches: Map<string, ProductionBatchDto>;
  /** Numbering scope (`PREFIX/FY`) -> highest number ever issued. Never decreases. */
  readonly sequences: Map<string, number>;
  readonly appLock: AppLockState;
  readonly flags: DemoFlags;
  /** Today as yyyy-mm-dd (UTC) from the injected clock. */
  today(): string;
  /** Issues the next number of a scope; the high-water mark only moves up. */
  allocateSequence(scope: string): number;
}

export interface DemoStoreOptions {
  clock?: Clock;
  ids?: IdGenerator;
}

export function emptyCompany(id: string): CompanyDto {
  return {
    id,
    name: '',
    address: { line: '', state_name: '', state_code: '', godown: '' },
    gstin: '',
    email: '',
    phone: '',
    bank_name: '',
    account_number: '',
    branch: '',
    ifsc: '',
    upi_id: '',
    authorized_signatory: '',
    logo_asset_id: null,
    signature_asset_id: null,
    active: true,
  };
}

export function createDemoStore(options: DemoStoreOptions = {}): DemoStore {
  const clock = options.clock ?? systemClock;
  const newId = options.ids ?? runtimeIdGenerator;
  const sequences = new Map<string, number>();

  return {
    clock,
    newId,
    company: emptyCompany(newId()),
    settings: {
      tax: { total_rate: '18', cgst_rate: '9', sgst_rate: '9', igst_rate: '18' },
      numbering: { ...DEFAULT_NUMBERING_CONFIG },
      defaults: { payment_terms: '', notes: '', terms: '', declaration: '' },
    },
    parties: new Map(),
    partyGroups: new Map(),
    products: new Map(),
    productGroups: new Map(),
    stockMovements: [],
    invoices: new Map(),
    challans: new Map(),
    orders: new Map(),
    payments: new Map(),
    frozen: new Map(),
    cashEntries: new Map(),
    costCentres: new Map(),
    boms: new Map(),
    batches: new Map(),
    sequences,
    appLock: {
      pin: null,
      autoLockMinutes: 5,
      unlocked: true,
      failedAttempts: 0,
      lockedUntil: '',
      listeners: new Set(),
    },
    flags: { inventoryOn: true, onlineMode: false },
    today: () => isoDate(clock.now()),
    allocateSequence(scope: string): number {
      const next = (sequences.get(scope) ?? 0) + 1;
      sequences.set(scope, next);
      return next;
    },
  };
}
