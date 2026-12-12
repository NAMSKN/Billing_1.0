/**
 * Builds a GSTR-1 payload from finalized invoice snapshots.
 *
 * Pure and deterministic. Money is summed with Decimal, never JS numbers. The
 * builder never invents data: when a required value is missing or inconsistent
 * it records a blocking reason and returns no payload, so a wrong return can
 * not be exported.
 *
 * Scope (V1): outward taxable supplies only (SALES, JOB_WORK and CUSTOM, a plain
 * sales invoice with no source document, e.g. a walk-in sale). Reverse
 * charge, exempt, nil-rated, export and SEZ are out of scope (D-008), so
 * `rchrg` is always 'N' and `inv_typ` is always 'R'. B2CL, credit/debit notes
 * and cess are not produced; invoices that would need them are blocked.
 */
import { Money, type MoneyValue } from '../money';
import {
  HSN_DESC_MAX,
  formatDateGST,
  isHsnSplitRequired,
  round2,
  stripEmpty,
  validateGstr1Preflight,
  type Gstr1B2bCustomer,
  type Gstr1B2bInvoice,
  type Gstr1B2csRow,
  type Gstr1DocDetail,
  type Gstr1HsnRow,
  type Gstr1ItemDetail,
  type Gstr1Payload,
} from './gstr1';
import type { Gstr3bSupplyDetail } from './gstr3b';

export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const FP_PATTERN = /^(0[1-9]|1[0-2])\d{4}$/;
/** B2CL threshold: inter-state sale to an unregistered buyer above this value. */
const B2CL_THRESHOLD = new Money('250000');
/** Largest tolerated gap between stated rate x taxable and the tax amounts. */
const RATE_TOLERANCE = new Money('1.00');

export interface Gstr1SourceLine {
  hsn_sac: string;
  description: string;
  quantity: string;
  unit: string;
  tax_rate: string;
  taxable_amount: string | null;
  cgst_amount: string | null;
  sgst_amount: string | null;
  igst_amount: string | null;
}

export interface Gstr1SourceInvoice {
  kind: string;
  status: string;
  invoice_number: string | null;
  invoice_date: string;
  party_name?: string;
  party_gstin?: string;
  place_of_supply: { state_code: string; state_name?: string };
  totals: {
    total_taxable: string;
    total_cgst: string;
    total_sgst: string;
    total_igst: string;
    grand_total: string;
  } | null;
  tax_summary?: Array<{
    tax_rate: string;
    taxable_value: string;
    cgst_amount: string;
    sgst_amount: string;
    igst_amount: string;
  }>;
  snapshot_lines?: Gstr1SourceLine[];
}

/** Period totals of the invoices that passed validation. Money as exact 2-dp strings. */
export interface Gstr1Summary {
  invoiceCount: number;
  b2bCount: number;
  b2csCount: number;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  cgstSgst: string;
  totalTax: string;
  grandTotal: string;
}

export interface Gstr1B2bRow {
  ctin: string;
  name: string;
  inum: string;
  idt: string;
  val: number;
  pos: string;
  posName: string;
  rt: number;
  txval: number;
}

export interface Gstr1BuildResult {
  /** Null whenever `blocked` is non-empty. */
  payload: Gstr1Payload | null;
  blocked: string[];
  warnings: string[];
  summary: Gstr1Summary;
  b2bRows: Gstr1B2bRow[];
  /** GSTR-3B table 3.1(a) figures derived from the same validated invoices. */
  outward: Gstr3bSupplyDetail;
}

export interface Gstr1BuildOptions {
  filerGstin: string;
  /** Return period as MMYYYY. */
  fp: string;
}

const OUTWARD_KINDS = new Set(['SALES', 'JOB_WORK', 'CUSTOM']);

/** UQC for the app's four units. mm and inch have no GST UQC, so they use OTH. */
export function uqcForUnit(unit: string): string {
  switch (unit.trim().toLowerCase()) {
    case 'nos':
      return 'NOS';
    case 'cm':
      return 'CMS';
    default:
      return 'OTH';
  }
}

/** MMYYYY for a YYYY-MM-DD date, or null when the date is not in that form. */
export function returnPeriodOf(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? `${m[2]}${m[1]}` : null;
}

/** Invoice kinds that belong in GSTR-1 (outward supplies). */
export function isOutwardKind(kind: string): boolean {
  return OUTWARD_KINDS.has(kind);
}

function emptySummary(): Gstr1Summary {
  return {
    invoiceCount: 0,
    b2bCount: 0,
    b2csCount: 0,
    taxable: '0.00',
    cgst: '0.00',
    sgst: '0.00',
    igst: '0.00',
    cgstSgst: '0.00',
    totalTax: '0.00',
    grandTotal: '0.00',
  };
}

function outwardOf(s: Gstr1Summary): Gstr3bSupplyDetail {
  return {
    txval: Number(s.taxable),
    iamt: Number(s.igst),
    camt: Number(s.cgst),
    samt: Number(s.sgst),
    csamt: 0,
  };
}

function money(v: string | null | undefined): MoneyValue {
  return new Money(v && v.trim() !== '' ? v : '0');
}

function cmp(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

/** Combine two HSN tables by key, summing rows that appear in both. */
function mergeHsn(
  a: Map<string, Gstr1HsnRow>,
  b: Map<string, Gstr1HsnRow>,
): Map<string, Gstr1HsnRow> {
  const out = new Map<string, Gstr1HsnRow>();
  for (const [k, v] of a) out.set(k, { ...v });
  for (const [k, v] of b) {
    const cur = out.get(k);
    if (!cur) {
      out.set(k, { ...v });
      continue;
    }
    cur.qty = round2(cur.qty + v.qty);
    cur.txval = round2(cur.txval + v.txval);
    cur.iamt = round2(cur.iamt + v.iamt);
    cur.camt = round2(cur.camt + v.camt);
    cur.samt = round2(cur.samt + v.samt);
  }
  return out;
}

/** Builds the GSTR-1 payload for `opts.fp` from the given invoices. */
export function buildGstr1(
  all: readonly Gstr1SourceInvoice[],
  opts: Gstr1BuildOptions,
): Gstr1BuildResult {
  const blocked: string[] = [];
  const warnings: string[] = [];
  const result = (
    payload: Gstr1Payload | null,
    summary: Gstr1Summary,
    b2bRows: Gstr1B2bRow[],
  ): Gstr1BuildResult => ({
    payload: blocked.length ? null : payload,
    blocked,
    warnings,
    summary,
    b2bRows,
    outward: outwardOf(summary),
  });

  const filer = opts.filerGstin.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(filer)) {
    blocked.push('Company GSTIN is missing or not a valid 15-character GSTIN. Set it in Settings.');
  }
  if (!FP_PATTERN.test(opts.fp)) {
    blocked.push(`Return period "${opts.fp}" is not in MMYYYY form.`);
  }
  if (blocked.length) return result(null, emptySummary(), []);

  const filerState = filer.slice(0, 2);
  const inPeriod = all.filter(
    (i) => isOutwardKind(i.kind) && returnPeriodOf(i.invoice_date) === opts.fp,
  );
  const active = inPeriod.filter((i) => i.status === 'FINALIZED');
  const cancelled = inPeriod.filter((i) => i.status === 'CANCELLED');
  for (const i of all) {
    if (
      returnPeriodOf(i.invoice_date) === opts.fp &&
      !isOutwardKind(i.kind) &&
      i.kind !== 'PURCHASE'
    ) {
      blocked.push(
        `Invoice "${i.invoice_number ?? 'draft'}" has kind ${i.kind}, which GSTR-1 export does not support.`,
      );
    }
  }

  const pre = validateGstr1Preflight(
    active.map((i) => ({
      invoice_number: i.invoice_number,
      invoice_date: i.invoice_date,
      totals: i.totals,
      customer: { gstin: i.party_gstin },
    })),
  );
  blocked.push(...pre.blocked);

  const b2b = new Map<string, Gstr1B2bCustomer>();
  const b2cs = new Map<string, Gstr1B2csRow>();
  const hsnB2b = new Map<string, Gstr1HsnRow>();
  const hsnB2c = new Map<string, Gstr1HsnRow>();
  const b2bRows: Gstr1B2bRow[] = [];
  const sum = {
    taxable: new Money(0),
    cgst: new Money(0),
    sgst: new Money(0),
    igst: new Money(0),
    grand: new Money(0),
  };
  let b2bCount = 0;
  let b2csCount = 0;

  for (const inv of active) {
    const num = inv.invoice_number ?? 'UNKNOWN';
    const before = blocked.length;
    const ctin = (inv.party_gstin ?? '').trim().toUpperCase();
    const registered = ctin !== '';
    const pos = (inv.place_of_supply?.state_code ?? '').trim();

    if (registered && !GSTIN_PATTERN.test(ctin)) {
      blocked.push(`Invoice "${num}": buyer GSTIN "${ctin}" is not a valid GSTIN.`);
    }
    if (!/^\d{2}$/.test(pos)) {
      blocked.push(`Invoice "${num}": place of supply state code is missing.`);
    }
    if (!inv.totals) blocked.push(`Invoice "${num}": totals are missing.`);
    const rows = inv.tax_summary ?? [];
    const lines = inv.snapshot_lines ?? [];
    if (rows.length === 0) blocked.push(`Invoice "${num}": tax summary is missing.`);
    if (lines.length === 0) blocked.push(`Invoice "${num}": line items are missing.`);
    if (blocked.length > before || !inv.totals) continue;

    // The engine's tax summary must reconcile to the invoice totals.
    const t = inv.totals;
    const rowTaxable = rows.reduce((a, r) => a.plus(money(r.taxable_value)), new Money(0));
    if (!rowTaxable.equals(money(t.total_taxable))) {
      blocked.push(`Invoice "${num}": tax summary taxable value does not match invoice totals.`);
      continue;
    }
    const lineTaxable = lines.reduce((a, l) => a.plus(money(l.taxable_amount)), new Money(0));
    if (!lineTaxable.equals(money(t.total_taxable))) {
      blocked.push(`Invoice "${num}": line taxable values do not match invoice totals.`);
      continue;
    }

    const sply = pos === filerState ? 'INTRA' : 'INTER';
    const igstTotal = money(t.total_igst);
    const intraTax = money(t.total_cgst).plus(money(t.total_sgst));
    if (
      (sply === 'INTRA' && igstTotal.greaterThan(0)) ||
      (sply === 'INTER' && intraTax.greaterThan(0))
    ) {
      blocked.push(`Invoice "${num}": tax type does not match place of supply ${pos}.`);
      continue;
    }
    if (!registered && sply === 'INTER' && money(t.grand_total).greaterThan(B2CL_THRESHOLD)) {
      blocked.push(
        `Invoice "${num}": inter-state sale to an unregistered buyer above Rs 2,50,000 needs B2CL, which is not supported.`,
      );
      continue;
    }

    // Group the tax summary by rate; each rate becomes one item row.
    const byRate = new Map<
      string,
      { rt: number; txval: MoneyValue; i: MoneyValue; c: MoneyValue; s: MoneyValue }
    >();
    let rateOk = true;
    for (const r of rows) {
      const key = money(r.tax_rate).toFixed(2);
      const g = byRate.get(key) ?? {
        rt: Number(key),
        txval: new Money(0),
        i: new Money(0),
        c: new Money(0),
        s: new Money(0),
      };
      g.txval = g.txval.plus(money(r.taxable_value));
      g.i = g.i.plus(money(r.igst_amount));
      g.c = g.c.plus(money(r.cgst_amount));
      g.s = g.s.plus(money(r.sgst_amount));
      byRate.set(key, g);
    }
    for (const [key, g] of byRate) {
      const expected = g.txval.times(key).dividedBy(100);
      if (g.i.plus(g.c).plus(g.s).minus(expected).abs().greaterThan(RATE_TOLERANCE)) {
        blocked.push(`Invoice "${num}": tax amounts do not match the ${key}% rate.`);
        rateOk = false;
      }
    }
    if (!rateOk) continue;

    const itms: Gstr1ItemDetail[] = [...byRate.values()].map((g, idx) => ({
      num: idx + 1,
      itm_det: {
        rt: g.rt,
        txval: round2(g.txval.toNumber()),
        iamt: round2(g.i.toNumber()),
        camt: round2(g.c.toNumber()),
        samt: round2(g.s.toNumber()),
        csamt: 0,
      },
    }));

    const hsnTarget = registered ? hsnB2b : hsnB2c;
    let lineOk = true;
    for (const l of lines) {
      const hsn = (l.hsn_sac ?? '').trim();
      if (hsn === '') {
        blocked.push(`Invoice "${num}": a line item has no HSN/SAC code.`);
        lineOk = false;
        break;
      }
      const rt = money(l.tax_rate).toFixed(2);
      const uqc = uqcForUnit(l.unit);
      const key = `${hsn}|${uqc}|${rt}`;
      const row = hsnTarget.get(key) ?? {
        hsn_sc: hsn,
        desc: l.description.trim().slice(0, HSN_DESC_MAX),
        uqc,
        qty: 0,
        rt: Number(rt),
        txval: 0,
        iamt: 0,
        camt: 0,
        samt: 0,
        csamt: 0,
      };
      row.qty = round2(row.qty + money(l.quantity).toNumber());
      row.txval = round2(row.txval + money(l.taxable_amount).toNumber());
      row.iamt = round2(row.iamt + money(l.igst_amount).toNumber());
      row.camt = round2(row.camt + money(l.cgst_amount).toNumber());
      row.samt = round2(row.samt + money(l.sgst_amount).toNumber());
      hsnTarget.set(key, row);
    }
    if (!lineOk) continue;

    const idt = formatDateGST(inv.invoice_date);
    const val = round2(money(t.grand_total).toNumber());
    if (registered) {
      const entry: Gstr1B2bInvoice = { inum: num, idt, val, pos, rchrg: 'N', inv_typ: 'R', itms };
      const cust = b2b.get(ctin) ?? { ctin, inv: [] };
      cust.inv.push(entry);
      b2b.set(ctin, cust);
      b2bCount += 1;
      for (const it of itms) {
        b2bRows.push({
          ctin,
          name: inv.party_name ?? '',
          inum: num,
          idt,
          val,
          pos,
          posName: inv.place_of_supply.state_name ?? '',
          rt: it.itm_det.rt,
          txval: it.itm_det.txval,
        });
      }
    } else {
      for (const it of itms) {
        const key = `${sply}|${pos}|${it.itm_det.rt}`;
        const row = b2cs.get(key) ?? {
          sply_ty: sply,
          pos,
          typ: 'OE' as const,
          rt: it.itm_det.rt,
          txval: 0,
          iamt: 0,
          camt: 0,
          samt: 0,
          csamt: 0,
        };
        row.txval = round2(row.txval + it.itm_det.txval);
        row.iamt = round2(row.iamt + it.itm_det.iamt);
        row.camt = round2(row.camt + it.itm_det.camt);
        row.samt = round2(row.samt + it.itm_det.samt);
        b2cs.set(key, row);
      }
      b2csCount += 1;
    }

    sum.taxable = sum.taxable.plus(money(t.total_taxable));
    sum.cgst = sum.cgst.plus(money(t.total_cgst));
    sum.sgst = sum.sgst.plus(money(t.total_sgst));
    sum.igst = sum.igst.plus(igstTotal);
    sum.grand = sum.grand.plus(money(t.grand_total));
  }

  const summary: Gstr1Summary = {
    invoiceCount: active.length,
    b2bCount,
    b2csCount,
    taxable: sum.taxable.toFixed(2),
    cgst: sum.cgst.toFixed(2),
    sgst: sum.sgst.toFixed(2),
    igst: sum.igst.toFixed(2),
    cgstSgst: sum.cgst.plus(sum.sgst).toFixed(2),
    totalTax: sum.cgst.plus(sum.sgst).plus(sum.igst).toFixed(2),
    grandTotal: sum.grand.toFixed(2),
  };

  if (active.length === 0) {
    blocked.push('No finalized outward invoices found for this return period.');
    return result(null, summary, b2bRows);
  }

  const numberRows = (rows: Map<string, Gstr1HsnRow>): Gstr1HsnRow[] =>
    [...rows.values()].map((r, i) => ({ ...r, num: i + 1 }));
  const hsnB2bRows = numberRows(hsnB2b);
  const hsnB2cRows = numberRows(hsnB2c);

  // Table 13: one series per invoice kind (each kind has its own number prefix).
  const series = new Map<string, { numbers: string[]; canc: number }>();
  for (const i of active) {
    const s = series.get(i.kind) ?? { numbers: [], canc: 0 };
    if (i.invoice_number) s.numbers.push(i.invoice_number);
    series.set(i.kind, s);
  }
  for (const i of cancelled) {
    const s = series.get(i.kind) ?? { numbers: [], canc: 0 };
    if (i.invoice_number) s.numbers.push(i.invoice_number);
    s.canc += 1;
    series.set(i.kind, s);
  }
  const docs: Gstr1DocDetail['docs'] = [...series.values()].map((s, idx) => {
    const sorted = [...s.numbers].sort(cmp);
    return {
      num: idx + 1,
      from: sorted[0] ?? '',
      to: sorted[sorted.length - 1] ?? '',
      totnum: sorted.length,
      canc: s.canc,
      net_issue: sorted.length - s.canc,
    };
  });

  const payload: Gstr1Payload = {
    gstin: filer,
    fp: opts.fp,
    b2b: [...b2b.values()],
    b2cs: [...b2cs.values()],
    hsn: isHsnSplitRequired(opts.fp)
      ? { hsn_b2b: hsnB2bRows, hsn_b2c: hsnB2cRows }
      : { data: numberRows(mergeHsn(hsnB2b, hsnB2c)) },
    doc_issue: { doc_det: [{ doc_num: 1, doc_typ: 'Invoices for outward supply', docs }] },
  };

  warnings.push(...pre.warnings);
  const cleaned = stripEmpty(payload) ?? payload;
  return result(cleaned, summary, b2bRows);
}
