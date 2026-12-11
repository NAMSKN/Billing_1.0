import { InvoiceStatus, PaymentStatus } from '@shared/domain/enums';
import { Money, type MoneyValue } from '@shared/domain/money';
import { AllocationStatus } from '@shared/domain/payment';
import type { DemoStore } from './store';

/**
 * Payment allocations against invoices. An invoice's paid amount is the sum of its
 * CONFIRMED allocations (a cancelled voucher's allocations are reset to DRAFT);
 * payment status and outstanding are derived from that sum, never typed in.
 */

/** Sum of CONFIRMED allocations against an invoice, optionally leaving one voucher out. */
export function confirmedPaid(
  store: DemoStore,
  invoiceId: string,
  excludePaymentId?: string,
): MoneyValue {
  let sum = new Money(0);
  for (const payment of store.payments.values()) {
    if (payment.id === excludePaymentId) continue;
    for (const allocation of payment.allocations) {
      if (allocation.invoice_id === invoiceId && allocation.status === AllocationStatus.CONFIRMED) {
        sum = sum.plus(allocation.amount);
      }
    }
  }
  return sum;
}

/** Grand total minus confirmed allocations; null unless the invoice is finalized with totals. */
export function outstandingFor(store: DemoStore, invoiceId: string): MoneyValue | null {
  const invoice = store.invoices.get(invoiceId);
  if (!invoice || invoice.status !== InvoiceStatus.FINALIZED || !invoice.totals) return null;
  const left = new Money(invoice.totals.grand_total).minus(confirmedPaid(store, invoice.id));
  return left.isNegative() ? new Money(0) : left;
}

/** Re-derives payment_status of each affected invoice from its confirmed allocations. */
export function rederiveInvoices(store: DemoStore, invoiceIds: readonly string[]): void {
  for (const id of new Set(invoiceIds)) {
    const invoice = store.invoices.get(id);
    if (!invoice || !invoice.totals) continue;
    const paid = confirmedPaid(store, id);
    const grand = new Money(invoice.totals.grand_total);
    let status: PaymentStatus;
    if (paid.lessThanOrEqualTo(0)) status = PaymentStatus.UNPAID;
    else if (paid.greaterThanOrEqualTo(grand)) status = PaymentStatus.PAID;
    else status = PaymentStatus.PARTIAL;
    if (status !== invoice.payment_status)
      store.invoices.set(id, { ...invoice, payment_status: status });
  }
}
