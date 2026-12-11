import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { CollectionReport } from '@shared/reportDto';
import { rupees } from '../lib/format';

/** Credit terms the keys step through (mirrors CREDIT_TERMS_DAYS in the shared domain). */
export const TERMS = [30, 60, 90] as const;
export type Terms = (typeof TERMS)[number];
/** How long the printer lamp stays lit while the slip feeds out. */
const PRINT_MS = 950;

const ledDigits = (n: number): string => String(Math.min(999, Math.max(0, n))).padStart(3, '0');

/**
 * The collection controller: PV (how old the unpaid money is on average), SV (the
 * credit terms the owner sets), and a printer that feeds out a day slip. Display
 * only: every figure comes from the main-process report.
 */
export function CollectionController({
  report,
  terms,
  onTermsChange,
}: {
  report: CollectionReport;
  terms: Terms;
  onTermsChange: (terms: Terms) => void;
}) {
  const termsIndex = TERMS.indexOf(terms);
  const [slipOut, setSlipOut] = useState(false);
  const [printing, setPrinting] = useState(false);
  const printKey = useRef<HTMLButtonElement>(null);
  const tearKey = useRef<HTMLButtonElement>(null);
  const lampTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(lampTimer.current), []);

  const pastDue = report.past_due.find((p) => p.terms_days === terms)?.amount ?? '0.00';
  const isOver = Number(pastDue) > 0; // display branch only, no arithmetic

  const today = new Date();
  const slipDate = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(today);

  const feedSlip = () => {
    setSlipOut(true);
    setPrinting(true);
    window.clearTimeout(lampTimer.current);
    lampTimer.current = window.setTimeout(() => {
      setPrinting(false);
      tearKey.current?.focus({ preventScroll: true });
    }, PRINT_MS);
  };
  const tearSlip = () => {
    setSlipOut(false);
    setPrinting(false);
    window.clearTimeout(lampTimer.current);
    printKey.current?.focus();
  };

  // Escape tears the slip off, from anywhere on the page, while it is out.
  const closeOnEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') tearSlip();
  });
  useEffect(() => {
    if (!slipOut) return;
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [slipOut]);

  return (
    <div className="relative">
      <div className="q-ctl" role="group" aria-labelledby="ctl-title">
        <div className="mb-3 flex items-center justify-between">
          <h3 id="ctl-title" className="text-caption font-semibold text-[color:var(--ctl-label)]">
            Collection controller
          </h3>
          <span className="flex items-center gap-1.5 text-caption text-[color:var(--ctl-label)]">
            <i className="q-lamp" data-state={printing ? 'over' : 'off'} aria-hidden="true" />
            Printer
          </span>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <div className="q-lcd flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-caption text-[color:var(--ctl-readout)]">
                PV, average age of unpaid
              </span>
              <span
                className="q-led text-[40px] text-led-red [text-shadow:0_0_12px_hsl(var(--led-red)/0.6)]"
                aria-hidden="true"
              >
                {ledDigits(report.avg_age_days)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-caption text-[color:var(--ctl-readout)]">
                SV, your credit terms
              </span>
              <span
                className="q-led text-[28px] text-led-green [text-shadow:0_0_10px_hsl(var(--led-green)/0.5)]"
                aria-hidden="true"
              >
                {ledDigits(terms)}
              </span>
            </div>
            <span className="sr-only">
              Unpaid money is {report.avg_age_days} days old on average. Your credit terms are{' '}
              {terms} days.
            </span>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="q-key"
              aria-label="Lengthen credit terms"
              disabled={termsIndex === TERMS.length - 1}
              onClick={() =>
                onTermsChange(TERMS[Math.min(TERMS.length - 1, termsIndex + 1)] ?? terms)
              }
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="currentColor"
              >
                <path d="M8 4l6 8H2z" />
              </svg>
            </button>
            <button
              type="button"
              className="q-key"
              aria-label="Shorten credit terms"
              disabled={termsIndex === 0}
              onClick={() => onTermsChange(TERMS[Math.max(0, termsIndex - 1)] ?? terms)}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="currentColor"
              >
                <path d="M8 12L2 4h12z" />
              </svg>
            </button>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-small">
            <i className="q-lamp" data-state={isOver ? 'over' : 'ok'} aria-hidden="true" />
            {isOver ? 'Over terms' : 'Within terms'}
          </span>
          <button ref={printKey} type="button" className="q-key text-small" onClick={feedSlip}>
            Print day slip
          </button>
        </div>

        <p
          role="status"
          className="mt-3 border-t border-[color:var(--ctl-edge)] pt-3 text-body tabular-nums"
        >
          {isOver
            ? `${rupees(pastDue)} is past your ${terms}-day terms.`
            : `Nothing is past your ${terms}-day terms.`}
        </p>
      </div>

      <div className="q-slip" data-out={slipOut} aria-hidden={!slipOut}>
        <div className="q-paper">
          <strong className="text-center text-lead">Day slip, {slipDate}</strong>
          <hr />
          <SlipRow label="Invoiced today" value={rupees(report.invoiced_today)} />
          <SlipRow label="Finalized today" value={String(report.finalized_today)} />
          <SlipRow label="Drafts waiting" value={String(report.drafts_waiting)} />
          <SlipRow label={`Past ${terms} days`} value={rupees(pastDue)} />
          <SlipRow label="Total outstanding" value={rupees(report.outstanding_total)} />
          <hr />
          <button
            ref={tearKey}
            type="button"
            onClick={tearSlip}
            className="min-h-8 self-center text-small text-paper-muted underline"
          >
            Tear off slip
          </button>
        </div>
      </div>
    </div>
  );
}

function SlipRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
