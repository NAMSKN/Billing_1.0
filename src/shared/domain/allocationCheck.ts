/**
 * On-screen checks for the voucher allocation grid. Exact Decimal, no float
 * tolerances. The payment service applies the same rules again on save; this
 * only drives the warnings and the Save button.
 */
import { Money, type MoneyValue } from './money';

export interface AllocationCheck {
  /** Sum of the amounts typed into the grid (blank or invalid entries count as 0). */
  enteredTotal: string;
  /** enteredTotal minus the voucher amount, when positive; else "0.00". */
  overBy: string;
  overAllocated: boolean;
  /** Some line is more than its invoice's outstanding balance. */
  lineExceeded: boolean;
  /** Some line is negative or not a number. */
  invalidLine: boolean;
  canSave: boolean;
}

function parse(value: string | undefined): MoneyValue | null {
  const v = (value ?? '').trim();
  if (v === '') return new Money(0);
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  return new Money(v);
}

export function checkAllocations(
  voucherAmount: string,
  entered: Readonly<Record<string, string>>,
  outstandingByInvoice: ReadonlyMap<string, string>,
): AllocationCheck {
  let total = new Money(0);
  let lineExceeded = false;
  let invalidLine = false;

  for (const [invoiceId, raw] of Object.entries(entered)) {
    const amount = parse(raw);
    if (amount === null || amount.isNegative()) {
      invalidLine = true;
      continue;
    }
    total = total.plus(amount);
    const outstanding = outstandingByInvoice.get(invoiceId);
    if (outstanding !== undefined && amount.greaterThan(outstanding)) lineExceeded = true;
  }

  const voucher = parse(voucherAmount) ?? new Money(0);
  const over = total.minus(voucher);
  const overAllocated = over.greaterThan(0);
  return {
    enteredTotal: total.toFixed(2),
    overBy: overAllocated ? over.toFixed(2) : '0.00',
    overAllocated,
    lineExceeded,
    invalidLine,
    canSave: !overAllocated && !lineExceeded && !invalidLine,
  };
}

/** Exact sum of decimal-string amounts, as a 2-dp string. */
export function sumAmounts(amounts: readonly string[]): string {
  return amounts.reduce((s, a) => s.plus(parse(a) ?? 0), new Money(0)).toFixed(2);
}
