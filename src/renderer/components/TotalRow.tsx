import { rupees } from '../lib/format';

/** One "label ... amount" line in an editor's totals panel. */
export function TotalRow({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex items-center justify-between text-muted-foreground">
      <span>{label}</span>
      <span className="tabular-nums text-foreground">{rupees(value)}</span>
    </div>
  );
}
