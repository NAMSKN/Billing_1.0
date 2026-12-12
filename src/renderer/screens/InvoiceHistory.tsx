import { useState } from 'react';
import { FileText, Copy, Ban, Trash2, Plus, Share2 } from 'lucide-react';
import type { InvoiceDto } from '@shared/dto';
import { InvoiceStatus, InvoiceKind } from '@shared/domain/enums';
import { unwrap, ApiError, errorMessage } from '../lib/api';
import { useDebouncedValue, usePagedList } from '../lib/usePagedList';
import { rupees, formatDate } from '../lib/format';
import { shareInvoiceOnWhatsApp } from '../lib/invoiceShare';
import { useOnlineMode } from '../lib/onlineMode';
import { Button } from '../components/ui';
import { StatusBadge, PaymentBadge } from '../components/badges';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { CancelDocumentModal } from '../components/CancelDocumentModal';
import {
  DocumentHistory,
  DocumentNumber,
  RowAction,
  statusOptions,
} from '../components/DocumentHistory';

const STATUSES = [
  { value: InvoiceStatus.DRAFT, label: 'Draft' },
  { value: InvoiceStatus.FINALIZED, label: 'Finalized' },
  { value: InvoiceStatus.CANCELLED, label: 'Cancelled' },
];

export function InvoiceHistory({
  onOpen,
  onNew,
}: {
  onOpen: (id: string) => void;
  onNew: (kind: InvoiceKind) => void;
}) {
  const toast = useToast();
  const askConfirm = useConfirm();
  const online = useOnlineMode();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [cancelling, setCancelling] = useState<InvoiceDto | null>(null);

  // Search, status filter and paging run in the database (invoice:listPage).
  const search = useDebouncedValue(query.trim());
  const status = statusFilter === 'ALL' ? undefined : statusFilter;
  const list = usePagedList(
    (offset, limit) =>
      unwrap(window.api.invoices.listPage({ search: search || undefined, status, offset, limit })),
    [search, status],
    'Invoices could not be loaded.',
  );

  const duplicate = async (inv: InvoiceDto) => {
    try {
      const dup = await unwrap<InvoiceDto>(window.api.invoices.duplicate(inv.id));
      toast.success('Duplicated into a new draft');
      onOpen(dup.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to duplicate');
    }
  };

  const deleteDraft = async (inv: InvoiceDto) => {
    const ok = await askConfirm({
      title: 'Delete draft invoice?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await unwrap(window.api.invoices.deleteDraft(inv.id));
      toast.info('Draft deleted');
      void list.reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to delete draft');
    }
  };

  return (
    <DocumentHistory<InvoiceDto>
      title="Invoices"
      description="Search, filter, view, duplicate, or cancel invoices."
      headerActions={
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => onNew(InvoiceKind.SALES)}>
            <Plus className="h-4 w-4" /> Sales Invoice
          </Button>
          <Button variant="outline" onClick={() => onNew(InvoiceKind.PURCHASE)}>
            <Plus className="h-4 w-4" /> Purchase Invoice
          </Button>
          <Button variant="outline" onClick={() => onNew(InvoiceKind.JOB_WORK)}>
            <Plus className="h-4 w-4" /> Job Work Invoice
          </Button>
        </div>
      }
      search={{ value: query, onChange: setQuery, placeholder: 'Search by number or company…' }}
      filters={[
        {
          label: 'Status',
          value: statusFilter,
          onChange: setStatusFilter,
          options: statusOptions(STATUSES),
        },
      ]}
      list={list}
      rowKey={(inv) => inv.id}
      onOpen={(inv) => onOpen(inv.id)}
      columns={[
        {
          header: 'Number',
          cellClassName: 'font-medium',
          cell: (inv) => <DocumentNumber number={inv.invoice_number} />,
        },
        { header: 'Company', cell: (inv) => inv.party_name || '—' },
        { header: 'Date', cell: (inv) => formatDate(inv.invoice_date) },
        { header: 'Status', cellClassName: '', cell: (inv) => <StatusBadge status={inv.status} /> },
        {
          header: 'Payment',
          cellClassName: '',
          cell: (inv) =>
            inv.status === InvoiceStatus.DRAFT ? (
              <span className="text-xs text-muted-foreground">—</span>
            ) : (
              <PaymentBadge status={inv.payment_status} />
            ),
        },
        {
          header: 'Total',
          align: 'right',
          cellClassName: '',
          cell: (inv) => (inv.totals ? rupees(inv.totals.grand_total) : '—'),
        },
      ]}
      renderActions={(inv) => (
        <>
          {inv.invoice_number && online.enabled && (
            <RowAction
              label="Share via WhatsApp"
              title={online.internet ? 'Share via WhatsApp' : 'No internet connection'}
              icon={Share2}
              iconClassName="text-emerald-600"
              disabled={!online.internet}
              onClick={() => {
                void shareInvoiceOnWhatsApp({
                  invoice_number: inv.invoice_number,
                  invoice_date: inv.invoice_date,
                  party_name: inv.party_name ?? '',
                  grand_total: inv.totals?.grand_total,
                }).catch((err: unknown) =>
                  toast.error(errorMessage(err, 'Could not share on WhatsApp')),
                );
              }}
            />
          )}
          <RowAction label="Duplicate" icon={Copy} onClick={() => void duplicate(inv)} />
          {inv.status === InvoiceStatus.DRAFT && (
            <RowAction label="Delete draft" icon={Trash2} onClick={() => void deleteDraft(inv)} />
          )}
          {inv.status === InvoiceStatus.FINALIZED && (
            <RowAction label="Cancel invoice" icon={Ban} onClick={() => setCancelling(inv)} />
          )}
        </>
      )}
      empty={{
        icon: <FileText className="h-8 w-8" />,
        title: 'No invoices found',
        description: 'Adjust your search or create a new invoice.',
      }}
    >
      {cancelling && (
        <CancelDocumentModal
          noun="invoice"
          number={cancelling.invoice_number}
          cancel={(reason) => unwrap(window.api.invoices.cancel({ id: cancelling.id, reason }))}
          onClose={() => setCancelling(null)}
          onCancelled={() => {
            setCancelling(null);
            void list.reload();
            toast.info('Invoice cancelled');
          }}
        />
      )}
    </DocumentHistory>
  );
}
