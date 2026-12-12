import { useState } from 'react';
import { Truck, Copy, Ban, Trash2, Plus } from 'lucide-react';
import type { ChallanDto } from '@shared/challanDto';
import { InvoiceStatus } from '@shared/domain/enums';
import { CHALLAN_DIRECTION_LABEL } from '@shared/domain/challan';
import { unwrap, ApiError } from '../lib/api';
import { useDebouncedValue, usePagedList } from '../lib/usePagedList';
import { rupees, formatDate } from '../lib/format';
import { Button, Badge } from '../components/ui';
import { StatusBadge } from '../components/badges';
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

export function ChallanHistory({
  onOpen,
  onNew,
}: {
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const toast = useToast();
  const askConfirm = useConfirm();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [cancelling, setCancelling] = useState<ChallanDto | null>(null);

  // Search, status filter and paging run in the database (challan:listPage).
  const search = useDebouncedValue(query.trim());
  const status = statusFilter === 'ALL' ? undefined : statusFilter;
  const list = usePagedList(
    (offset, limit) =>
      unwrap(window.api.challans.listPage({ search: search || undefined, status, offset, limit })),
    [search, status],
    'Delivery challans could not be loaded.',
  );

  const duplicate = async (c: ChallanDto) => {
    try {
      const dup = await unwrap<ChallanDto>(window.api.challans.duplicate(c.id));
      toast.success('Duplicated into a new draft');
      onOpen(dup.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to duplicate');
    }
  };

  const deleteDraft = async (c: ChallanDto) => {
    const ok = await askConfirm({
      title: 'Delete draft challan?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await unwrap(window.api.challans.deleteDraft(c.id));
      toast.info('Draft deleted');
      void list.reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to delete draft');
    }
  };

  return (
    <DocumentHistory<ChallanDto>
      title="Delivery Challans"
      description="Search, filter, view, duplicate, or cancel delivery challans."
      headerActions={
        <Button onClick={onNew}>
          <Plus className="h-4 w-4" /> New Challan
        </Button>
      }
      search={{
        value: query,
        onChange: setQuery,
        placeholder: 'Search by challan number or party…',
      }}
      filters={[
        {
          label: 'Status',
          value: statusFilter,
          onChange: setStatusFilter,
          options: statusOptions(STATUSES),
        },
      ]}
      list={list}
      rowKey={(c) => c.id}
      onOpen={(c) => onOpen(c.id)}
      columns={[
        {
          header: 'Number',
          cellClassName: 'font-medium',
          cell: (c) => <DocumentNumber number={c.challan_number} />,
        },
        { header: 'Date', cell: (c) => formatDate(c.challan_date) },
        {
          header: 'Direction',
          cellClassName: '',
          cell: (c) => (
            <Badge tone={c.direction === 'OUTWARD' ? 'accent' : 'neutral'}>
              {CHALLAN_DIRECTION_LABEL[c.direction]}
            </Badge>
          ),
        },
        { header: 'Party', cell: (c) => c.party.name || '—' },
        { header: 'Status', cellClassName: '', cell: (c) => <StatusBadge status={c.status} /> },
        {
          header: 'Total',
          align: 'right',
          cellClassName: '',
          cell: (c) => (c.totals ? rupees(c.totals.grand_total) : '—'),
        },
      ]}
      renderActions={(c) => (
        <>
          <RowAction label="Duplicate" icon={Copy} onClick={() => void duplicate(c)} />
          {c.status === InvoiceStatus.DRAFT && (
            <RowAction label="Delete draft" icon={Trash2} onClick={() => void deleteDraft(c)} />
          )}
          {c.status === InvoiceStatus.FINALIZED && (
            <RowAction label="Cancel challan" icon={Ban} onClick={() => setCancelling(c)} />
          )}
        </>
      )}
      empty={{
        icon: <Truck className="h-8 w-8" />,
        title: 'No delivery challans found',
        description: 'Adjust your search or create a new challan.',
      }}
    >
      {cancelling && (
        <CancelDocumentModal
          noun="challan"
          number={cancelling.challan_number}
          cancel={(reason) => unwrap(window.api.challans.cancel({ id: cancelling.id, reason }))}
          onClose={() => setCancelling(null)}
          onCancelled={() => {
            setCancelling(null);
            void list.reload();
            toast.info('Challan cancelled');
          }}
        />
      )}
    </DocumentHistory>
  );
}
