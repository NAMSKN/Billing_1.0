import { Money } from './money';
import type { CollectionReport, OweCustomer, OweInvoice } from '../reportDto';

/**
 * Collection figures for the dashboard hero (the "collection controller") and the
 * "Who owes you" list. Pure: no clock, no I/O. Callers pass today's date and the
 * invoice facts. Aggregates ONLY engine results (stored invoice totals), never
 * recalculates tax.
 */

/** Credit terms the controller can be set to. */
export const CREDIT_TERMS_DAYS = [30, 60, 90] as const;

/** The minimum an invoice must tell us to be counted. Money is a decimal string. */
export interface CollectionInvoiceFact {
  /** Sales-side document (not a purchase bill). */
  isSale: boolean;
  status: 'DRAFT' | 'FINALIZED' | 'CANCELLED';
  /** yyyy-mm-dd */
  invoiceDate: string;
  invoiceNumber: string;
  /** Finalized grand total; null for a draft. */
  grandTotal: string | null;
  /** Amount still unpaid on a finalized invoice ("0.00" when paid). */
  openAmount: string;
  partyName: string;
}

type Amount = InstanceType<typeof Money>;

interface OpenInvoice {
  invoice_number: string;
  invoice_date: string;
  age_days: number;
  open: Amount;
}

const MS_PER_DAY = 86_400_000;
const UNNAMED = 'Unnamed customer';

function utcDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** Whole days between an invoice date and today; never negative. */
export function ageInDays(invoiceDate: string, todayIso: string): number {
  const from = utcDay(invoiceDate);
  const to = utcDay(todayIso);
  if (from === null || to === null) return 0;
  return Math.max(0, Math.round((to - from) / MS_PER_DAY));
}

/**
 * Customers ranked by what they owe, biggest first. `olderThanDays` keeps only
 * invoices strictly older than that many days; -1 keeps every open invoice.
 * Each customer's invoices are listed oldest first.
 */
function rankCustomers(
  byCustomer: ReadonlyMap<string, readonly OpenInvoice[]>,
  olderThanDays: number,
): OweCustomer[] {
  const rows: { name: string; total: Amount; invoices: OweInvoice[] }[] = [];
  for (const [name, all] of byCustomer) {
    const kept = all.filter((i) => i.age_days > olderThanDays);
    if (kept.length === 0) continue;
    const total = kept.reduce((sum, i) => sum.plus(i.open), new Money(0));
    const invoices = [...kept]
      .sort((a, b) => b.age_days - a.age_days || a.invoice_number.localeCompare(b.invoice_number))
      .map((i) => ({
        invoice_number: i.invoice_number,
        invoice_date: i.invoice_date,
        age_days: i.age_days,
        amount: i.open.toFixed(2),
      }));
    rows.push({ name, total, invoices });
  }
  return rows
    .sort((a, b) => b.total.comparedTo(a.total) || a.name.localeCompare(b.name))
    .map((r) => ({ name: r.name, total: r.total.toFixed(2), invoices: r.invoices }));
}

export function buildCollectionReport(
  facts: readonly CollectionInvoiceFact[],
  todayIso: string,
): CollectionReport {
  let outstanding = new Money(0);
  let weighted = new Money(0);
  let invoicedToday = new Money(0);
  let finalizedToday = 0;
  let draftsWaiting = 0;
  const pastDue = new Map<number, Amount>(CREDIT_TERMS_DAYS.map((days) => [days, new Money(0)]));
  const byCustomer = new Map<string, OpenInvoice[]>();

  for (const f of facts) {
    if (f.status === 'DRAFT') draftsWaiting += 1;
    if (!f.isSale || f.status !== 'FINALIZED') continue;

    if (f.invoiceDate === todayIso && f.grandTotal !== null) {
      invoicedToday = invoicedToday.plus(f.grandTotal);
      finalizedToday += 1;
    }

    const open = new Money(f.openAmount || '0');
    if (open.lessThanOrEqualTo(0)) continue;
    const age = ageInDays(f.invoiceDate, todayIso);
    outstanding = outstanding.plus(open);
    weighted = weighted.plus(open.times(age));
    const name = f.partyName.trim() || UNNAMED;
    const list = byCustomer.get(name) ?? [];
    list.push({
      invoice_number: f.invoiceNumber,
      invoice_date: f.invoiceDate,
      age_days: age,
      open,
    });
    byCustomer.set(name, list);
    for (const days of CREDIT_TERMS_DAYS) {
      if (age > days) pastDue.set(days, (pastDue.get(days) ?? new Money(0)).plus(open));
    }
  }

  const avg = outstanding.isZero()
    ? 0
    : weighted.dividedBy(outstanding).toDecimalPlaces(0, Money.ROUND_HALF_UP).toNumber();

  return {
    avg_age_days: avg,
    outstanding_total: outstanding.toFixed(2),
    customers_owing: byCustomer.size,
    past_due: CREDIT_TERMS_DAYS.map((days) => ({
      terms_days: days,
      amount: (pastDue.get(days) ?? new Money(0)).toFixed(2),
    })),
    owing: {
      all: rankCustomers(byCustomer, -1),
      overdue: CREDIT_TERMS_DAYS.map((days) => ({
        terms_days: days,
        customers: rankCustomers(byCustomer, days),
      })),
    },
    invoiced_today: invoicedToday.toFixed(2),
    finalized_today: finalizedToday,
    drafts_waiting: draftsWaiting,
  };
}
