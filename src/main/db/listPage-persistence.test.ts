import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { Money } from '@shared/domain/money';
import { InvoiceKind, InvoiceStatus, PaymentStatus } from '@shared/domain/enums';
import { emptyAddress, emptyReferences } from '@shared/domain/models';
import type { Company, Customer, Invoice, InvoiceTotals } from '@shared/domain/models';
import {
  ChallanDirection,
  ChallanType,
  emptyChallanParty,
  type Challan,
} from '@shared/domain/challan';
import { STANDARD_18 } from '@shared/domain/fixtures/golden';
import { toPageFilter } from '@shared/listPage';
import { connectMemory } from './connection';
import { SqliteCompanyRepository } from './companyRepository';
import { SqliteCustomerRepository } from './customerRepository';
import { SqliteInvoiceRepository } from './invoiceRepository';
import { SqliteChallanRepository } from './challanRepository';

/**
 * Paged History lists (P2-3): status filter, search on number and party name,
 * paging with a correct total, and the invoice party-name precedence
 * (finalized snapshot name, else customer master name).
 */

let db: Database.Database;
beforeEach(() => {
  db = connectMemory();
});
afterEach(() => db.close());

function company(): Company {
  return {
    id: uuidv4(),
    name: 'Sri Engineering',
    address: { line: 'Plot 1', state_name: 'Karnataka', state_code: '29', godown: '' },
    gstin: '29ABCDE1234F1Z5',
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

function customer(name: string): Customer {
  return {
    id: uuidv4(),
    name,
    gstin: '',
    phone: '',
    email: '',
    bill_to: { line: '', state_name: 'Karnataka', state_code: '29', godown: '' },
    ship_to: emptyAddress(),
    is_active: true,
  };
}

const ZERO_TOTALS: InvoiceTotals = {
  total_taxable: new Money('0'),
  total_cgst: new Money('0'),
  total_sgst: new Money('0'),
  total_igst: new Money('0'),
  raw_total: new Money('0'),
  round_off: new Money('0'),
  grand_total: new Money('0'),
};

function invoice(customerId: string, overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: uuidv4(),
    kind: InvoiceKind.SALES,
    invoice_number: null,
    status: InvoiceStatus.DRAFT,
    payment_status: PaymentStatus.UNPAID,
    invoice_date: '',
    company_id: null,
    customer_id: customerId,
    party_id: null,
    place_of_supply: { state_name: 'Karnataka', state_code: '29' },
    references: emptyReferences(),
    lines: [],
    totals: null,
    payment_terms: '',
    payment_mode: '',
    payment_type: '',
    due_date: '',
    notes: '',
    terms: '',
    declaration: '',
    source_document_type: '',
    source_document_number: '',
    source_document_id: null,
    supplier_bill_number: '',
    supplier_bill_date: '',
    cost_centre_id: null,
    template_version: null,
    snapshot: null,
    cancelled_at: '',
    cancel_reason: '',
    replacement_invoice_id: null,
    ...overrides,
  };
}

/** A finalized invoice whose snapshot carries `snapshotName` as the customer. */
function finalized(co: Company, cust: Customer, number: string, snapshotName: string): Invoice {
  const inv = invoice(cust.id, {
    status: InvoiceStatus.FINALIZED,
    invoice_number: number,
    invoice_date: '2026-11-01',
    company_id: co.id,
    template_version: 1,
    totals: ZERO_TOTALS,
  });
  inv.snapshot = {
    kind: InvoiceKind.SALES,
    company: co,
    customer: { ...cust, name: snapshotName },
    bill_to: cust.bill_to,
    ship_to: cust.ship_to,
    place_of_supply: inv.place_of_supply,
    references: inv.references,
    lines: [],
    totals: ZERO_TOTALS,
    tax_summary: [],
    tax_rate_config: STANDARD_18,
    payment_terms: '',
    payment_mode: '',
    payment_type: '',
    due_date: '',
    notes: '',
    terms: '',
    declaration: '',
    source_document_type: '',
    source_document_number: '',
    grand_total_words: 'INR Zero Only',
    tax_amount_words: 'INR Zero Only',
    logo_asset_id: null,
    signature_asset_id: null,
  };
  return inv;
}

function seedInvoices() {
  const co = company();
  new SqliteCompanyRepository(db).save(co);
  const customers = new SqliteCustomerRepository(db);
  const ditech = customer('DI-TECH MOULDS');
  const acme = customer('Acme Tools');
  customers.save(ditech);
  customers.save(acme);
  const repo = new SqliteInvoiceRepository(db);
  repo.save(invoice(ditech.id));
  repo.save(invoice(acme.id));
  // Snapshot name differs from the (later renamed) master: the snapshot wins.
  repo.save(finalized(co, acme, 'SE/26-27/043', 'Acme Tools (old name)'));
  repo.save(finalized(co, ditech, 'SE/26-27/089', 'DI-TECH MOULDS'));
  return { repo };
}

describe('invoice listPage', () => {
  it('returns all headers with a total when no filter is given', () => {
    const { repo } = seedInvoices();
    const page = repo.listPage(toPageFilter({}));
    expect(page.total).toBe(4);
    expect(page.rows).toHaveLength(4);
    expect(page.rows.every((r) => r.invoice.lines.length === 0)).toBe(true);
  });

  it('filters by status in SQL', () => {
    const { repo } = seedInvoices();
    const page = repo.listPage(toPageFilter({ status: InvoiceStatus.FINALIZED }));
    expect(page.total).toBe(2);
    expect(page.rows.map((r) => r.invoice.invoice_number).sort()).toEqual([
      'SE/26-27/043',
      'SE/26-27/089',
    ]);
  });

  it('resolves party names: snapshot for finalized, customer master for drafts', () => {
    const { repo } = seedInvoices();
    const rows = repo.listPage(toPageFilter({})).rows;
    const byNumber = new Map(rows.map((r) => [r.invoice.invoice_number ?? r.invoice.id, r]));
    expect(byNumber.get('SE/26-27/043')!.party_name).toBe('Acme Tools (old name)');
    const drafts = rows.filter((r) => r.invoice.status === InvoiceStatus.DRAFT);
    expect(drafts.map((r) => r.party_name).sort()).toEqual(['Acme Tools', 'DI-TECH MOULDS']);
  });

  it('searches the number and the party name, case-insensitively', () => {
    const { repo } = seedInvoices();
    expect(repo.listPage(toPageFilter({ search: '089' })).total).toBe(1);
    expect(repo.listPage(toPageFilter({ search: 'di-tech' })).total).toBe(2);
    expect(repo.listPage(toPageFilter({ search: 'OLD NAME' })).total).toBe(1);
    expect(repo.listPage(toPageFilter({ search: 'nobody' })).total).toBe(0);
  });

  it('treats SQL wildcard characters in the search as plain text', () => {
    const { repo } = seedInvoices();
    expect(repo.listPage(toPageFilter({ search: '%' })).total).toBe(0);
    expect(repo.listPage(toPageFilter({ search: "' OR 1=1 --" })).total).toBe(0);
  });

  it('pages with a stable total', () => {
    const { repo } = seedInvoices();
    const first = repo.listPage(toPageFilter({ limit: 3 }));
    const second = repo.listPage(toPageFilter({ offset: 3, limit: 3 }));
    expect(first.total).toBe(4);
    expect(first.rows).toHaveLength(3);
    expect(second.total).toBe(4);
    expect(second.rows).toHaveLength(1);
    const ids = new Set([...first.rows, ...second.rows].map((r) => r.invoice.id));
    expect(ids.size).toBe(4);
  });
});

function challan(name: string, overrides: Partial<Challan> = {}): Challan {
  return {
    id: uuidv4(),
    challan_number: null,
    status: InvoiceStatus.DRAFT,
    direction: ChallanDirection.OUTWARD,
    challan_type: ChallanType.JOB_WORK,
    challan_date: '2026-06-01',
    company_id: null,
    party_id: null,
    party: { ...emptyChallanParty(), name },
    ship_to: emptyAddress(),
    place_of_supply: { state_name: 'Karnataka', state_code: '29' },
    reverse_charge: false,
    reason_for_eway: '',
    delivery_mode: '',
    vehicle_no: '',
    source_order_number: '',
    source_order_id: null,
    lines: [],
    totals: null,
    notes: '',
    terms: '',
    document_note: '',
    template_version: null,
    snapshot: null,
    cancelled_at: '',
    cancel_reason: '',
    ...overrides,
  };
}

describe('challan listPage', () => {
  it('filters by status and searches the stored party name', () => {
    const repo = new SqliteChallanRepository(db);
    repo.save(challan('DI-TECH MOULDS'));
    repo.save(challan('Acme Tools'));
    repo.save(
      challan('Acme Tools', { status: InvoiceStatus.CANCELLED, cancel_reason: 'wrong party' }),
    );

    expect(repo.listPage(toPageFilter({})).total).toBe(3);
    expect(repo.listPage(toPageFilter({ search: 'acme' })).total).toBe(2);
    const cancelled = repo.listPage(
      toPageFilter({ status: InvoiceStatus.CANCELLED, search: 'acme' }),
    );
    expect(cancelled.total).toBe(1);
    expect(cancelled.rows[0].party.name).toBe('Acme Tools');
  });
});
