import { useRef } from 'react';
import { Trash2 } from 'lucide-react';
import type { InvoiceLineDto } from '@shared/dto';
import { LineItemType } from '@shared/domain/enums';
import { rupees } from '../../lib/format';
import { Field, Input, Select } from '../../components/ui';
import { UnitSelect } from '../../components/UnitSelect';

export function LineRow({
  line,
  index,
  readOnly,
  amount,
  onChange,
  onRemove,
  canRemove,
  onEnter,
}: {
  line: InvoiceLineDto;
  index: number;
  readOnly: boolean;
  amount?: string;
  onChange: (patch: Partial<InvoiceLineDto>) => void;
  onRemove: () => void;
  canRemove: boolean;
  onEnter: () => void;
}) {
  const rateRef = useRef<HTMLInputElement>(null);
  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Line {index + 1}</span>
          <Select
            className="h-7 w-28 text-xs"
            value={line.item_type}
            onChange={(e) => onChange({ item_type: e.target.value as LineItemType })}
            disabled={readOnly}
          >
            <option value={LineItemType.PRODUCT}>Product</option>
            <option value={LineItemType.SERVICE}>Service</option>
          </Select>
        </div>
        {!readOnly && canRemove && (
          <button
            onClick={onRemove}
            className="text-muted-foreground transition-colors hover:text-danger"
            aria-label="Remove line"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="grid grid-cols-12 gap-2">
        <Field label="Job / Mould" className="col-span-3">
          <Input
            value={line.job_or_mould_reference}
            onChange={(e) => onChange({ job_or_mould_reference: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field label="Operation" className="col-span-4">
          <Input
            value={line.operation}
            onChange={(e) => onChange({ operation: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field label="HSN/SAC" className="col-span-2">
          <Input
            value={line.hsn_sac}
            onChange={(e) => onChange({ hsn_sac: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field label="Unit" className="col-span-3">
          <UnitSelect
            value={line.unit}
            onChange={(unit) => onChange({ unit })}
            disabled={readOnly}
          />
        </Field>

        <Field label="Description" className="col-span-12">
          <Input
            value={line.description}
            onChange={(e) => onChange({ description: e.target.value })}
            disabled={readOnly}
            placeholder="e.g. DRILL DIA 9X307MM DEEP"
          />
        </Field>

        <Field label="Qty" className="col-span-3">
          <Input
            value={line.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            disabled={readOnly}
            inputMode="decimal"
          />
        </Field>
        <Field label="Rate" className="col-span-3">
          <Input
            ref={rateRef}
            value={line.rate}
            onChange={(e) => onChange({ rate: e.target.value })}
            disabled={readOnly}
            inputMode="decimal"
          />
        </Field>
        <Field label="Disc %" className="col-span-2">
          <Input
            value={line.discount_percent}
            onChange={(e) => onChange({ discount_percent: e.target.value })}
            disabled={readOnly}
            inputMode="decimal"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !readOnly) onEnter();
            }}
          />
        </Field>
        <Field label="Amount" className="col-span-4">
          <div className="flex h-10 items-center justify-end rounded-md bg-muted px-3 text-sm font-medium tabular-nums">
            {rupees(amount)}
          </div>
        </Field>
      </div>
    </div>
  );
}
