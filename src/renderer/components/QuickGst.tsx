import { useEffect, useId, useState } from 'react';
import type { CalcPreviewResponse } from '@shared/dto';
import { unwrap } from '../lib/api';
import { rupees } from '../lib/format';

/**
 * Quick GST: type a value, get the split. Nothing is saved. Every figure comes from the
 * same calculation engine that prices invoices (calc:preview); this only asks and lays out.
 */

/** Rates offered, with the centre/state halves as the tax config expects them. */
const RATES = {
  '5': { cgst: '2.5', sgst: '2.5' },
  '12': { cgst: '6', sgst: '6' },
  '18': { cgst: '9', sgst: '9' },
  '28': { cgst: '14', sgst: '14' },
} as const;
type Rate = keyof typeof RATES;
const RATE_KEYS = Object.keys(RATES) as Rate[];

type Supply = 'intra' | 'inter';
/** The engine decides intra/inter by comparing two state codes; these stand in for them. */
const SAME_STATE = { company: '01', supply: '01' };
const OTHER_STATE = { company: '01', supply: '02' };

/** A plain non-negative number, otherwise 0 (display input only, no arithmetic). */
const cleanAmount = (raw: string): string =>
  /^\d+(\.\d{0,2})?$/.test(raw.trim()) ? raw.trim() : '0';

export function QuickGst() {
  const inputId = useId();
  const [amount, setAmount] = useState('10000');
  const [rate, setRate] = useState<Rate>('18');
  const [supply, setSupply] = useState<Supply>('intra');
  const [result, setResult] = useState<CalcPreviewResponse | null>(null);

  useEffect(() => {
    let stale = false;
    const states = supply === 'intra' ? SAME_STATE : OTHER_STATE;
    const half = RATES[rate];
    void unwrap(
      window.api.calcPreview({
        companyStateCode: states.company,
        placeOfSupplyStateCode: states.supply,
        taxConfig: {
          total_rate: rate,
          cgst_rate: half.cgst,
          sgst_rate: half.sgst,
          igst_rate: rate,
        },
        lines: [{ hsn_sac: '', quantity: '1', rate: cleanAmount(amount), discount_percent: '0' }],
      }),
    ).then(
      (r) => {
        if (!stale) setResult(r);
      },
      () => {
        if (!stale) setResult(null);
      },
    );
    return () => {
      stale = true;
    };
  }, [amount, rate, supply]);

  const totals = result?.totals;
  const tax = result?.tax_summary[0]?.total_tax ?? '0.00';
  const taxable = totals?.total_taxable ?? '0.00';
  const showRoundOff = totals !== undefined && Number(totals.round_off) !== 0; // display branch only
  const rows: [string, string][] =
    supply === 'intra'
      ? [
          ['Taxable value', taxable],
          [`CGST ${RATES[rate].cgst}%`, totals?.total_cgst ?? '0.00'],
          [`SGST ${RATES[rate].sgst}%`, totals?.total_sgst ?? '0.00'],
        ]
      : [
          ['Taxable value', taxable],
          [`IGST ${rate}%`, totals?.total_igst ?? '0.00'],
        ];
  if (showRoundOff && totals) rows.push(['Round off', totals.round_off]);

  // Proportions for the bar only; the amounts themselves are the engine's.
  const taxShare = Number(tax);
  const baseShare = Number(taxable);

  return (
    <section className="q-card flex flex-col gap-3.5" aria-labelledby="gst-title">
      <div>
        <h3 id="gst-title" className="text-heading">
          Quick GST
        </h3>
        <p className="mt-1 text-body text-muted-foreground">
          Type a value, get the split. Nothing is saved.
        </p>
      </div>

      <label htmlFor={inputId} className="flex flex-col gap-1.5 text-small text-muted-foreground">
        Amount before tax
        <span className="q-field">
          <span aria-hidden="true" className="font-bold text-accent">
            ₹
          </span>
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </span>
      </label>

      <div className="flex flex-wrap justify-between gap-3">
        <div role="group" aria-label="GST rate" className="flex gap-1.5">
          {RATE_KEYS.map((r) => (
            <button
              key={r}
              type="button"
              className="q-btn"
              aria-pressed={rate === r}
              onClick={() => setRate(r)}
            >
              {r}%
            </button>
          ))}
        </div>
        <div role="group" aria-label="Supply type" className="flex gap-1.5">
          <button
            type="button"
            className="q-btn"
            aria-pressed={supply === 'intra'}
            onClick={() => setSupply('intra')}
          >
            Same state
          </button>
          <button
            type="button"
            className="q-btn"
            aria-pressed={supply === 'inter'}
            onClick={() => setSupply('inter')}
          >
            Other state
          </button>
        </div>
      </div>

      <div className="border-t border-border pt-3.5">
        <div className="text-small text-muted-foreground">You collect</div>
        <div className="q-total" role="status">
          {rupees(totals?.grand_total ?? '0.00')}
        </div>
        <p className="mt-1.5 text-body text-muted-foreground tabular-nums">
          Includes {rupees(tax)}{' '}
          {supply === 'intra' ? 'GST, split between centre and state' : 'IGST'}
        </p>
      </div>

      <div className="mt-auto flex flex-col gap-2 tabular-nums">
        <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
          <span className="bg-muted-foreground/45" style={{ flex: `${baseShare || 1} 0 0` }} />
          <span className="bg-accent" style={{ flex: `${taxShare} 0 0` }} />
        </div>
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex justify-between gap-3 border-b border-border py-1.5 text-body"
          >
            <span className="text-muted-foreground">{label}</span>
            <span className="font-semibold">{rupees(value)}</span>
          </div>
        ))}
        <div className="flex justify-between gap-3 pt-0.5 text-body">
          <span className="font-semibold">Invoice total</span>
          <span className="font-bold">{rupees(totals?.grand_total ?? '0.00')}</span>
        </div>
      </div>
    </section>
  );
}
