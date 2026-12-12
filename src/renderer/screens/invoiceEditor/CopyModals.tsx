import { useState } from 'react';
import { InvoiceCopyType, INVOICE_COPY_LABEL, INVOICE_COPY_ORDER } from '@shared/domain/enums';
import { Modal } from '../../components/Modal';
import { Button, Field, Select } from '../../components/ui';

/** Single-choice copy picker (used for Preview). */
export function CopyPickerModal({
  title,
  description,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (copyType: InvoiceCopyType) => void;
}) {
  const [copyType, setCopyType] = useState<InvoiceCopyType>(InvoiceCopyType.ORIGINAL);
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm(copyType)}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">{description}</p>
      <Field label="Copy">
        <Select value={copyType} onChange={(e) => setCopyType(e.target.value as InvoiceCopyType)}>
          {INVOICE_COPY_ORDER.map((t) => (
            <option key={t} value={t}>
              {INVOICE_COPY_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
    </Modal>
  );
}

/** Export picker: one copy (a chosen type) or multiple copies in one PDF. */
export function ExportCopyModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: (opts: { copyType?: InvoiceCopyType; copies?: InvoiceCopyType[] }) => void;
}) {
  const [mode, setMode] = useState<'single' | 'multiple'>('single');
  const [copyType, setCopyType] = useState<InvoiceCopyType>(InvoiceCopyType.ORIGINAL);
  const [selected, setSelected] = useState<Set<InvoiceCopyType>>(
    () => new Set<InvoiceCopyType>([InvoiceCopyType.ORIGINAL, InvoiceCopyType.DUPLICATE]),
  );

  const toggle = (t: InvoiceCopyType) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  const confirm = () => {
    if (mode === 'single') {
      onConfirm({ copyType });
    } else {
      const copies = INVOICE_COPY_ORDER.filter((t) => selected.has(t));
      onConfirm({ copies: copies.length > 0 ? copies : [InvoiceCopyType.ORIGINAL] });
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Export PDF"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={mode === 'multiple' && selected.size === 0}>
            Export
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">
        Export a single copy or several copies (each on its own labelled page) in one PDF.
      </p>
      <div className="mb-4 space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="export-copy-mode"
            checked={mode === 'single'}
            onChange={() => setMode('single')}
          />
          <span>Single copy</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="export-copy-mode"
            checked={mode === 'multiple'}
            onChange={() => setMode('multiple')}
          />
          <span>Multiple copies</span>
        </label>
      </div>

      {mode === 'single' ? (
        <Field label="Copy">
          <Select value={copyType} onChange={(e) => setCopyType(e.target.value as InvoiceCopyType)}>
            {INVOICE_COPY_ORDER.map((t) => (
              <option key={t} value={t}>
                {INVOICE_COPY_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <div className="space-y-2">
          {INVOICE_COPY_ORDER.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={selected.has(t)} onChange={() => toggle(t)} />
              <span>{INVOICE_COPY_LABEL[t]}</span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}
