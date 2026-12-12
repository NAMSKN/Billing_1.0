import { useRef } from 'react';
import { Trash2, PackageSearch } from 'lucide-react';
import type { OrderLineDto } from '@shared/orderDto';
import { OrderLineItemType, ORDER_LINE_ITEM_TYPE_LABEL } from '@shared/domain/order';
import { rupees } from '../../lib/format';
import { sumAmounts } from '@shared/domain/allocationCheck';
import { Badge, Button, Field, Input, Select } from '../../components/ui';
import { UnitSelect } from '../../components/UnitSelect';

/** Compact caption style for the fields inside a line-item row. */
export const LINE_LABEL = 'mb-1 block text-[10px] uppercase text-muted-foreground';

export function LineRow({
  line,
  index,
  readOnly,
  serviceOnly,
  amount,
  tax,
  interState,
  onChange,
  onRemove,
  canRemove,
  onPick,
  onEnter,
}: {
  line: OrderLineDto;
  index: number;
  readOnly: boolean;
  serviceOnly: boolean;
  amount?: string;
  tax?: { cgst: string; sgst: string; igst: string };
  interState?: boolean;
  onChange: (patch: Partial<OrderLineDto>) => void;
  onRemove: () => void;
  canRemove: boolean;
  onPick: () => void;
  onEnter: () => void;
}) {
  const rateRef = useRef<HTMLInputElement>(null);
  // Exact decimal sum of the engine's CGST and SGST (display only).
  const taxDisplay = interState ? tax?.igst : tax ? sumAmounts([tax.cgst, tax.sgst]) : undefined;
  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">SR {index + 1}</span>
          {serviceOnly ? (
            <Badge tone="neutral">Service</Badge>
          ) : (
            <Select
              className="h-7 w-28 text-xs"
              value={line.item_type}
              onChange={(e) =>
                onChange({ item_type: e.target.value as OrderLineItemType, product_id: null })
              }
              disabled={readOnly}
            >
              {Object.values(OrderLineItemType).map((t) => (
                <option key={t} value={t}>
                  {ORDER_LINE_ITEM_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!readOnly && (
            <Button variant="ghost" size="sm" onClick={onPick}>
              <PackageSearch className="h-3.5 w-3.5" /> Pick
            </Button>
          )}
          {!readOnly && canRemove && (
            <Button variant="ghost" size="sm" onClick={onRemove}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-12 gap-2">
        <div className="col-span-12">
          <Input
            placeholder={
              line.item_type === OrderLineItemType.SERVICE ? 'Service description' : 'Product name'
            }
            value={line.description}
            onChange={(e) => onChange({ description: e.target.value })}
            disabled={readOnly}
          />
        </div>
        <div className="col-span-12">
          <Input
            placeholder="Item note (optional)"
            value={line.note}
            onChange={(e) => onChange({ note: e.target.value })}
            disabled={readOnly}
          />
        </div>
        <Field className="col-span-3" label="HSN/SAC" labelClassName={LINE_LABEL}>
          <Input
            value={line.hsn_sac}
            onChange={(e) => onChange({ hsn_sac: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field className="col-span-2" label="Qty" labelClassName={LINE_LABEL}>
          <Input
            inputMode="decimal"
            value={line.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field className="col-span-2" label="UOM" labelClassName={LINE_LABEL}>
          <UnitSelect
            value={line.unit}
            onChange={(unit) => onChange({ unit })}
            disabled={readOnly}
          />
        </Field>
        <Field className="col-span-2" label="Price" labelClassName={LINE_LABEL}>
          <Input
            ref={rateRef}
            inputMode="decimal"
            value={line.rate}
            onChange={(e) => onChange({ rate: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && onEnter()}
            disabled={readOnly}
          />
        </Field>
        <Field className="col-span-3" label="Discount %" labelClassName={LINE_LABEL}>
          <Input
            inputMode="decimal"
            value={line.discount_percent}
            onChange={(e) => onChange({ discount_percent: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        {/* Read-only amounts: plain captions, not form labels. */}
        <div className="col-span-4">
          <span className={LINE_LABEL}>{interState ? 'IGST' : 'GST'}</span>
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm tabular-nums text-muted-foreground">
            {rupees(taxDisplay)}
          </div>
        </div>
        <div className="col-span-8">
          <span className={LINE_LABEL}>Total</span>
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-right text-sm font-medium tabular-nums">
            {rupees(amount)}
          </div>
        </div>
      </div>
    </div>
  );
}
