/**
 * Daily Cash Book Domain Engine.
 * Tracks cash in, cash out, cash in hand, and running balance for workshop operations.
 */

export const CASH_CATEGORIES = [
  'Opening balance',
  'Sales',
  'Advance',
  'Salary',
  'Tea & snacks',
  'Transport',
  'Owner drawing',
  'Deposit to bank',
  'Raw Material / Tooling',
  'Electricity / Utilities',
  'Other',
] as const;

export type CashCategory = (typeof CASH_CATEGORIES)[number];

export interface CashEntry {
  id: string;
  type: 'in' | 'out';
  amount: number; // in Rupees
  date: string; // YYYY-MM-DD
  name: string;
  note: string;
  category: string;
  createdAt: string;
}

export interface CashLine {
  key: string;
  source: 'own' | 'invoice' | 'receipt' | 'payment';
  label: string;
  type: 'in' | 'out';
  date: string;
  amount: number;
  name: string;
  note: string;
  category: string;
  balance?: number;
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function validateCashEntry(e: Partial<CashEntry>): string {
  if (!e || typeof e !== 'object') return 'Invalid entry';
  if (e.type !== 'in' && e.type !== 'out') return 'Select Money In or Money Out';
  const amt = Number(e.amount);
  if (!Number.isFinite(amt) || round2(amt) <= 0) return 'Enter an amount greater than 0';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.date || ''))) return 'Enter a valid date (YYYY-MM-DD)';
  return '';
}

/** Row shape of the cash_entries table, as sent over IPC (amount in integer paise). */
export interface CashEntryRecord {
  id: string;
  type: 'in' | 'out';
  amount_paise: number;
  entry_date: string;
  name: string;
  note: string;
  category: string;
  created_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CASH_TEXT_MAX = 200;
/** Rs 1 crore. Larger single cash entries are almost certainly typing errors. */
export const CASH_AMOUNT_MAX_PAISE = 1_000_000_000;

/** Cash book save request as stored (amount in integer paise). */
export interface CashEntryInput {
  id: string;
  type: 'in' | 'out';
  amount_paise: number;
  entry_date: string;
  name: string;
  note: string;
  category: CashCategory;
  created_at: string;
}

function isRealIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() === Number(m[2]) - 1 &&
    d.getUTCDate() === Number(m[3])
  );
}

/**
 * Validates a cash book save request from the renderer before it reaches SQL.
 * The renderer's validateCashEntry is a convenience; this is the enforced check.
 */
export function parseCashEntryInput(
  payload: unknown,
): { ok: true; value: CashEntryInput } | { ok: false; error: string } {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

  const id = str(p.id);
  if (!UUID_RE.test(id)) return { ok: false, error: 'Cash entry id is invalid.' };
  if (p.type !== 'in' && p.type !== 'out')
    return { ok: false, error: 'Select Money In or Money Out.' };

  const amount = p.amount_paise;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    return { ok: false, error: 'Enter an amount greater than 0.' };
  }
  if (amount > CASH_AMOUNT_MAX_PAISE) {
    return { ok: false, error: 'Amount is too large for a single cash entry.' };
  }

  const entryDate = str(p.entry_date);
  if (!isRealIsoDate(entryDate)) return { ok: false, error: 'Enter a valid date.' };

  const category = str(p.category);
  if (!(CASH_CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false, error: 'Select a category from the list.' };
  }

  const name = str(p.name);
  const note = str(p.note);
  if (name.length > CASH_TEXT_MAX || note.length > CASH_TEXT_MAX) {
    return { ok: false, error: `Name and note must be at most ${CASH_TEXT_MAX} characters.` };
  }

  const createdAt = str(p.created_at);
  if (Number.isNaN(Date.parse(createdAt))) return { ok: false, error: 'Created date is invalid.' };

  return {
    ok: true,
    value: {
      id: id.toLowerCase(),
      type: p.type,
      amount_paise: amount,
      entry_date: entryDate,
      name,
      note,
      category: category as CashCategory,
      created_at: createdAt,
    },
  };
}

export function cashTotals(lines: CashLine[]): { in: number; out: number; net: number } {
  let tIn = 0;
  let tOut = 0;
  for (const l of lines) {
    if (l.type === 'in') tIn += l.amount;
    else tOut += l.amount;
  }
  return {
    in: round2(tIn),
    out: round2(tOut),
    net: round2(tIn - tOut),
  };
}

/**
 * Computes running balance for a list of lines ordered by date,
 * calculating opening balance, period lines, and closing balance.
 */
export function cashBookView(
  lines: CashLine[],
  options: { from?: string; to?: string; search?: string } = {},
): {
  opening: number;
  rows: CashLine[];
  totals: { in: number; out: number; net: number };
  closing: number;
} {
  const { from = '', to = '', search = '' } = options;

  // Sort lines chronologically (oldest first)
  const sorted = [...lines].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    if (cmp !== 0) return cmp;
    if (a.type === b.type) return a.key.localeCompare(b.key);
    return a.type === 'in' ? -1 : 1; // 'in' before 'out' on same date
  });

  let running = 0;
  const withBalance: CashLine[] = sorted.map((l) => {
    running = round2(running + (l.type === 'out' ? -l.amount : l.amount));
    return { ...l, balance: running };
  });

  const opening = round2(
    withBalance
      .filter((l) => from && l.date < from)
      .reduce((s, l) => s + (l.type === 'out' ? -l.amount : l.amount), 0),
  );

  const periodLines = withBalance.filter((l) => (!from || l.date >= from) && (!to || l.date <= to));

  const q = search.trim().toLowerCase();
  const rows = q
    ? periodLines.filter((l) =>
        [l.name, l.note, l.category, l.label, String(l.amount)].some((field) =>
          String(field || '')
            .toLowerCase()
            .includes(q),
        ),
      )
    : periodLines;

  const totals = cashTotals(rows);
  const closing = round2(opening + totals.net);

  return { opening, rows, totals, closing };
}

/** Computes summary metrics: cash in hand currently, today's in/out, and month's in/out. */
export function cashSummary(
  lines: CashLine[],
  today = new Date().toISOString().split('T')[0],
): {
  inHand: number;
  today: { in: number; out: number; net: number };
  month: { in: number; out: number; net: number };
} {
  const monthPrefix = today.slice(0, 7);
  return {
    inHand: cashTotals(lines.filter((l) => l.date <= today)).net,
    today: cashTotals(lines.filter((l) => l.date === today)),
    month: cashTotals(lines.filter((l) => l.date.slice(0, 7) === monthPrefix)),
  };
}
