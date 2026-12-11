import { InvoiceKind, InvoiceStatus, PaymentStatus } from '@shared/domain/enums';
import { Money, type MoneyValue } from '@shared/domain/money';
import { tracksStock } from '@shared/domain/product';
import { buildCollectionReport } from '@shared/domain/collection';
import type {
  DashboardReport,
  LowStockItem,
  MonthPoint,
  NamedAmount,
  ProductRank,
} from '@shared/reportDto';
import type { RendererApi } from '../../preload';
import { wrap } from '../result';
import { currentStock } from '../stockLedger';
import { outstandingFor } from '../allocations';
import type { DemoStore } from '../store';

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const MONTHS_BACK = 12;
const LOW_STOCK_LIST_LIMIT = 10;
const RANK_LIMIT = 5;

function monthKey(isoDate: string): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(isoDate);
  return m ? `${m[1]}-${m[2]}` : null;
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  return `${MONTH_LABELS[Number(month) - 1]} ${year}`;
}

/** The last `count` month keys ending at the month of `todayIso`, oldest first. */
function recentMonthKeys(todayIso: string, count: number): string[] {
  const year = Number(todayIso.slice(0, 4));
  const month = Number(todayIso.slice(5, 7));
  const keys: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const d = new Date(Date.UTC(year, month - 1 - back, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

/**
 * Dashboard report over the finalized, non-cancelled invoices of the store, using the
 * frozen invoice values. Purchase bills are expenses and are left out of sales figures;
 * low stock uses the live stock ledger.
 */
export function buildDashboardReport(store: DemoStore): DashboardReport {
  const sales = [...store.invoices.values()].filter(
    (i) =>
      i.status === InvoiceStatus.FINALIZED && i.totals !== null && i.kind !== InvoiceKind.PURCHASE,
  );
  const thisMonth = monthKey(store.today());

  let salesThisMonth = new Money(0);
  let taxThisMonth = new Money(0);
  let invoicesThisMonth = 0;
  let totalSales = new Money(0);
  let totalTax = new Money(0);
  let receivablesTotal = new Money(0);
  let receivablesUnpaid = new Money(0);
  let receivablesPartial = new Money(0);

  const monthMap = new Map<string, { count: number; amount: MoneyValue }>();
  const productAgg = new Map<string, { qty: MoneyValue; amount: MoneyValue }>();
  const customerAgg = new Map<string, { amount: MoneyValue; count: number }>();

  for (const invoice of sales) {
    const totals = invoice.totals;
    if (!totals) continue;
    const grand = new Money(totals.grand_total);
    const tax = new Money(totals.total_cgst).plus(totals.total_sgst).plus(totals.total_igst);
    totalSales = totalSales.plus(grand);
    totalTax = totalTax.plus(tax);

    const key = monthKey(invoice.invoice_date);
    if (key) {
      const entry = monthMap.get(key) ?? { count: 0, amount: new Money(0) };
      monthMap.set(key, { count: entry.count + 1, amount: entry.amount.plus(grand) });
    }
    if (key === thisMonth) {
      salesThisMonth = salesThisMonth.plus(grand);
      taxThisMonth = taxThisMonth.plus(tax);
      invoicesThisMonth += 1;
    }

    if (invoice.payment_status === PaymentStatus.UNPAID) {
      receivablesTotal = receivablesTotal.plus(grand);
      receivablesUnpaid = receivablesUnpaid.plus(grand);
    } else if (invoice.payment_status === PaymentStatus.PARTIAL) {
      receivablesTotal = receivablesTotal.plus(grand);
      receivablesPartial = receivablesPartial.plus(grand);
    }

    const customerName = invoice.party_name || 'Unknown';
    const customer = customerAgg.get(customerName) ?? { amount: new Money(0), count: 0 };
    customerAgg.set(customerName, {
      amount: customer.amount.plus(grand),
      count: customer.count + 1,
    });

    for (const line of invoice.snapshot_lines ?? []) {
      const name = line.description.trim() || '(unnamed)';
      const agg = productAgg.get(name) ?? { qty: new Money(0), amount: new Money(0) };
      productAgg.set(name, {
        qty: agg.qty.plus(line.quantity || '0'),
        amount: agg.amount.plus(line.taxable_amount ?? '0'),
      });
    }
  }

  const months: MonthPoint[] = recentMonthKeys(store.today(), MONTHS_BACK).map((key) => {
    const entry = monthMap.get(key);
    return {
      key,
      label: monthLabel(key),
      sales_count: entry?.count ?? 0,
      sales_amount: (entry?.amount ?? new Money(0)).toFixed(2),
    };
  });

  const ranked = [...productAgg.entries()].map(([name, v]) => ({
    name,
    qty: v.qty,
    quantity: v.qty.toString(),
    amount: v.amount.toFixed(2),
  }));
  const toRank = (r: (typeof ranked)[number]): ProductRank => ({
    name: r.name,
    quantity: r.quantity,
    amount: r.amount,
  });
  const bestSelling = [...ranked]
    .sort((a, b) => b.qty.comparedTo(a.qty))
    .slice(0, RANK_LIMIT)
    .map(toRank);
  const leastSelling = [...ranked]
    .sort((a, b) => a.qty.comparedTo(b.qty))
    .slice(0, RANK_LIMIT)
    .map(toRank);

  const lowAll = [...store.products.values()]
    .filter((p) => p.is_active && tracksStock(p.item_type) && p.low_stock_alert !== null)
    .map((p) => ({ product: p, current: currentStock(store, p.id) }))
    .filter(({ product, current }) => current.lessThanOrEqualTo(product.low_stock_alert ?? '0'));
  const lowStock: LowStockItem[] = lowAll
    .slice(0, LOW_STOCK_LIST_LIMIT)
    .map(({ product, current }) => ({
      name: product.name,
      available: current.toString(),
      threshold: new Money(product.low_stock_alert ?? '0').toString(),
      unit: product.unit_of_measurement,
    }));

  const topCustomers: NamedAmount[] = [...customerAgg.entries()]
    .map(([name, v]) => ({ name, amount: v.amount, count: v.count }))
    .sort((a, b) => b.amount.comparedTo(a.amount))
    .slice(0, RANK_LIMIT)
    .map((c) => ({ name: c.name, amount: c.amount.toFixed(2), count: c.count }));

  const collection = buildCollectionReport(
    [...store.invoices.values()].map((invoice) => {
      const unpaid =
        invoice.payment_status === PaymentStatus.UNPAID ||
        invoice.payment_status === PaymentStatus.PARTIAL;
      const grand = invoice.totals?.grand_total ?? null;
      return {
        isSale: invoice.kind !== InvoiceKind.PURCHASE,
        status: invoice.status,
        invoiceDate: invoice.invoice_date,
        grandTotal: grand,
        openAmount:
          grand !== null && unpaid
            ? (outstandingFor(store, invoice.id)?.toFixed(2) ?? '0.00')
            : '0.00',
        invoiceNumber: invoice.invoice_number ?? '',
        partyName: invoice.party_name ?? '',
      };
    }),
    store.today(),
  );
  return {
    kpi: {
      sales_this_month: salesThisMonth.toFixed(2),
      tax_this_month: taxThisMonth.toFixed(2),
      invoices_this_month: invoicesThisMonth,
      total_sales: totalSales.toFixed(2),
      total_tax: totalTax.toFixed(2),
      finalized_count: sales.length,
      receivables_total: receivablesTotal.toFixed(2),
      receivables_unpaid: receivablesUnpaid.toFixed(2),
      receivables_partial: receivablesPartial.toFixed(2),
    },
    collection,
    months,
    best_selling: bestSelling,
    least_selling: leastSelling,
    low_stock: lowStock,
    low_stock_total: lowAll.length,
    top_customers: topCustomers,
    has_data: sales.length > 0 || lowAll.length > 0,
  };
}

export function dashboardApi(store: DemoStore): RendererApi['dashboard'] {
  return { report: () => wrap(() => buildDashboardReport(store)) };
}
