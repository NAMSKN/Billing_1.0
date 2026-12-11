import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { CollectionReport, OweCustomer } from '@shared/reportDto';
import { unwrap, errorMessage } from '../lib/api';
import { formatDate, rupees } from '../lib/format';
import { useToast } from './Toast';
import type { Terms } from './CollectionController';

type View = 'late' | 'all';

const plurals = new Intl.PluralRules('en-IN');
const count = (n: number, one: string, many: string) =>
  `${n} ${plurals.select(n) === 'one' ? one : many}`;
const wholeRupees = (v: string) => rupees(v).replace(/\.\d+$/, '');

/** Age of money: 0-30, 31-60, 61-90, over 90 days. Colours are the age-0..3 tokens. */
const AGE_LABEL = ['0–30 days', '31–60 days', '61–90 days', 'Over 90 days'] as const;
const ageClass = (days: number): 0 | 1 | 2 | 3 =>
  days > 90 ? 3 : days > 60 ? 2 : days > 30 ? 1 : 0;

const BEAD_STEPS = [5000, 10000, 20000, 25000, 50000, 100000, 200000, 500000];
/** Rupees per bead, chosen so the biggest customer needs at most 12 beads. Display only. */
function beadUnit(largest: number): number {
  return BEAD_STEPS.find((s) => largest / s <= 12) ?? 1_000_000;
}

const BEAD_SIZE = 16;
const MAX_STEP = 18;
const MIN_STEP = 10;

/** One customer's beads: a bead per `unit` rupees, oldest on the left, strung on a wire. */
function Beads({ customer, unit }: { customer: OweCustomer; unit: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(240);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth || 240);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 240));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const beads: number[] = [];
  for (const inv of customer.invoices) {
    const n = Math.max(1, Math.round(Number(inv.amount) / unit));
    for (let i = 0; i < n; i += 1) beads.push(ageClass(inv.age_days));
  }
  const step = Math.min(
    MAX_STEP,
    Math.max(MIN_STEP, (width - BEAD_SIZE) / Math.max(1, beads.length - 1)),
  );

  return (
    <div ref={box} className="q-beads min-w-0" aria-hidden="true">
      {beads.map((cls, i) => (
        <i
          key={i}
          className="q-bead"
          style={
            {
              left: i * step,
              '--c': `hsl(var(--age-${cls}))`,
              '--from': `${Math.max(0, width - i * step - BEAD_SIZE)}px`,
              '--i': i,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

function reminderText(c: OweCustomer): string {
  const lines = c.invoices
    .map((i) => `${i.invoice_number} dated ${formatDate(i.invoice_date)}: ${rupees(i.amount)}`)
    .join('\n');
  return `Hello ${c.name},\n\nThis is a friendly reminder that ${rupees(c.total)} is due:\n${lines}\n\nThank you.`;
}

function CopyReminder({ customer }: { customer: OweCustomer }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onCopy = async () => {
    try {
      await unwrap(window.api.clipboardWrite(reminderText(customer)));
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not copy the reminder.'));
    }
  };

  return (
    <button
      type="button"
      className="q-btn"
      aria-label={`Copy payment reminder for ${customer.name}`}
      onClick={() => void onCopy()}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{copied ? 'Copied' : 'Copy reminder'}</span>
    </button>
  );
}

/**
 * "Who owes you": customers ranked by unpaid money, one bead per slice of it, coloured by
 * how old it is. Every amount comes from the main-process report; this only lays it out.
 */
export function WhoOwesYou({ report, terms }: { report: CollectionReport; terms: Terms }) {
  const [view, setView] = useState<View>('late');
  const late = view === 'late';
  const customers = useMemo(
    () =>
      (late
        ? report.owing.overdue.find((o) => o.terms_days === terms)?.customers
        : report.owing.all) ?? [],
    [late, report, terms],
  );
  const total = late
    ? (report.past_due.find((p) => p.terms_days === terms)?.amount ?? '0.00')
    : report.outstanding_total;

  const largest = Number(customers[0]?.total ?? 0); // display scale only
  const unit = beadUnit(largest);

  // Legend lists only the ages actually on screen.
  const used = new Set<number>();
  for (const c of customers) for (const i of c.invoices) used.add(ageClass(i.age_days));

  // Re-rank animation: rows that stay glide from their old spot to the new one.
  const rows = useRef(new Map<string, HTMLLIElement>());
  const tops = useRef(new Map<string, number>());
  const mounted = useRef(false);
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    rows.current.forEach((el, key) => {
      const top = el.getBoundingClientRect().top;
      const before = tops.current.get(key);
      if (mounted.current && before !== undefined && before !== top) {
        el.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], {
          duration: 380,
          easing: 'cubic-bezier(0.77, 0, 0.175, 1)',
        });
      }
      next.set(key, top);
    });
    tops.current = next;
    mounted.current = true;
  }, [customers]);

  return (
    <section className="q-card" aria-labelledby="owe-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="owe-title" className="text-heading">
            Who owes you
          </h3>
          <p className="mt-1 text-body text-muted-foreground">
            Biggest amounts first. Overdue means older than your {terms}-day terms.
          </p>
        </div>
        <div role="group" aria-label="Show" className="flex gap-1.5">
          <button
            type="button"
            className="q-btn"
            aria-pressed={late}
            onClick={() => setView('late')}
          >
            Overdue
          </button>
          <button
            type="button"
            className="q-btn"
            aria-pressed={!late}
            onClick={() => setView('all')}
          >
            All
          </button>
        </div>
      </div>

      {customers.length === 0 ? (
        <p className="mt-5 text-body text-muted-foreground" role="status">
          {late
            ? `Nothing is overdue on your ${terms}-day terms.`
            : 'Nobody owes you anything right now.'}
        </p>
      ) : (
        <>
          <p role="status" className="mb-1 mt-[18px] font-semibold tabular-nums">
            {wholeRupees(total)} {late ? 'overdue from' : 'owed by'}{' '}
            {count(customers.length, 'customer', 'customers')}
          </p>
          <div className="q-legend">
            <span>Each bead is about {wholeRupees(String(unit))}</span>
            {[0, 1, 2, 3]
              .filter((c) => used.has(c))
              .map((c) => (
                <span key={c}>
                  <i style={{ background: `hsl(var(--age-${c}))` }} />
                  {AGE_LABEL[c]}
                </span>
              ))}
          </div>
          <ul className="q-owe">
            {customers.map((c, idx) => {
              const oldest = c.invoices[0]?.age_days ?? 0;
              return (
                <li
                  key={c.name}
                  ref={(el) => {
                    if (el) rows.current.set(c.name, el);
                    else rows.current.delete(c.name);
                  }}
                  className="q-owe-row"
                  style={
                    {
                      '--row-d': `${idx * 80}ms`,
                      animationDelay: `${idx * 80}ms`,
                    } as React.CSSProperties
                  }
                >
                  <div className="min-w-0">
                    <div className="font-semibold">{c.name}</div>
                    <div className="text-small text-muted-foreground">
                      {count(c.invoices.length, 'invoice', 'invoices')}, oldest{' '}
                      <span className={oldest > 90 ? 'font-semibold text-danger' : undefined}>
                        {count(oldest, 'day', 'days')}
                      </span>
                    </div>
                  </div>
                  <Beads customer={c} unit={unit} />
                  <div className="text-right font-bold tabular-nums">
                    <span className="sr-only">{rupees(c.total)}</span>
                    <span aria-hidden="true">{wholeRupees(c.total)}</span>
                  </div>
                  <CopyReminder customer={c} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
