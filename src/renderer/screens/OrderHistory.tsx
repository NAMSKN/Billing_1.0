import { useState } from 'react';
import { ClipboardList, Ban, Trash2, FileText, Plus, Copy } from 'lucide-react';
import type { OrderDto } from '@shared/orderDto';
import { OrderStatus, OrderType, ORDER_TYPE_LABEL, ORDER_STATUS_LABEL } from '@shared/domain/order';
import { unwrap, ApiError } from '../lib/api';
import { useDebouncedValue, usePagedList } from '../lib/usePagedList';
import { rupees, formatDate } from '../lib/format';
import { Button, Badge } from '../components/ui';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { DocumentHistory, DocumentNumber, RowAction } from '../components/DocumentHistory';

/** Order status badge (DRAFT/CONFIRMED/COMPLETED/CANCELLED). */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  if (status === OrderStatus.CONFIRMED) return <Badge tone="accent">Confirmed</Badge>;
  if (status === OrderStatus.COMPLETED) return <Badge tone="success">Completed</Badge>;
  if (status === OrderStatus.CANCELLED) return <Badge tone="danger">Cancelled</Badge>;
  return <Badge tone="neutral">Draft</Badge>;
}

const TYPE_OPTIONS = [
  { value: 'ALL', label: 'All types' },
  ...Object.values(OrderType).map((t) => ({ value: t, label: ORDER_TYPE_LABEL[t] })),
];
const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  ...Object.values(OrderStatus).map((s) => ({ value: s, label: ORDER_STATUS_LABEL[s] })),
];

export function OrderHistory({
  onOpen,
  onNew,
  onOpenInvoice,
}: {
  onOpen: (id: string) => void;
  onNew: (type: OrderType) => void;
  onOpenInvoice?: (invoiceId: string) => void;
}) {
  const toast = useToast();
  const askConfirm = useConfirm();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Search, type/status filters and paging run in the database (order:listPage).
  const search = useDebouncedValue(query.trim());
  const status = statusFilter === 'ALL' ? undefined : statusFilter;
  const orderType = typeFilter === 'ALL' ? undefined : typeFilter;
  const list = usePagedList(
    (offset, limit) =>
      unwrap(
        window.api.orders.listPage({
          search: search || undefined,
          status,
          orderType,
          offset,
          limit,
        }),
      ),
    [search, status, orderType],
    'Orders could not be loaded.',
  );

  const deleteDraft = async (o: OrderDto) => {
    const ok = await askConfirm({
      title: 'Delete draft order?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await unwrap(window.api.orders.deleteDraft(o.id));
      toast.info('Draft deleted');
      void list.reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to delete draft');
    }
  };

  const cancel = async (o: OrderDto) => {
    const reason = window.prompt('Reason for cancelling this order?');
    if (reason === null) return;
    try {
      await unwrap(window.api.orders.cancel({ id: o.id, reason }));
      toast.info('Order cancelled');
      void list.reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to cancel');
    }
  };

  const convert = async (o: OrderDto) => {
    const target =
      o.order_type === OrderType.PURCHASE_ORDER
        ? 'purchase invoice'
        : o.order_type === OrderType.SERVICE_REQUEST
          ? 'job work invoice'
          : 'sales invoice';
    try {
      const res = await unwrap<{ invoiceId: string }>(window.api.orders.convertToInvoice(o.id));
      toast.success(`Converted to a new ${target} draft`);
      if (onOpenInvoice) onOpenInvoice(res.invoiceId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to convert');
    }
  };

  const duplicate = async (o: OrderDto) => {
    try {
      const dup = await unwrap<OrderDto>(window.api.orders.duplicate(o.id));
      toast.success('Duplicated into a new draft');
      onOpen(dup.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to duplicate');
    }
  };

  return (
    <DocumentHistory<OrderDto>
      title="Orders"
      description="Sales orders, purchase orders, and service requests."
      headerActions={
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => onNew(OrderType.SALES_ORDER)}>
            <Plus className="h-4 w-4" /> Sale Order
          </Button>
          <Button variant="outline" onClick={() => onNew(OrderType.PURCHASE_ORDER)}>
            <Plus className="h-4 w-4" /> Purchase Order
          </Button>
          <Button variant="outline" onClick={() => onNew(OrderType.SERVICE_REQUEST)}>
            <Plus className="h-4 w-4" /> Service Request
          </Button>
        </div>
      }
      search={{ value: query, onChange: setQuery, placeholder: 'Search by number or party…' }}
      filters={[
        {
          label: 'Type',
          value: typeFilter,
          onChange: setTypeFilter,
          options: TYPE_OPTIONS,
          className: 'w-48',
        },
        {
          label: 'Status',
          value: statusFilter,
          onChange: setStatusFilter,
          options: STATUS_OPTIONS,
          className: 'w-40',
        },
      ]}
      list={list}
      rowKey={(o) => o.id}
      onOpen={(o) => onOpen(o.id)}
      columns={[
        {
          header: 'Number',
          cellClassName: 'font-medium',
          cell: (o) => <DocumentNumber number={o.order_number} />,
        },
        { header: 'Type', cell: (o) => ORDER_TYPE_LABEL[o.order_type] },
        { header: 'Date', cell: (o) => formatDate(o.order_date) },
        { header: 'Party', cell: (o) => o.party.name || '—' },
        {
          header: 'Status',
          cellClassName: '',
          cell: (o) => <OrderStatusBadge status={o.status} />,
        },
        {
          header: 'Total',
          align: 'right',
          cellClassName: '',
          cell: (o) => (o.totals ? rupees(o.totals.grand_total) : '—'),
        },
      ]}
      renderActions={(o) => (
        <>
          {(o.status === OrderStatus.CONFIRMED || o.status === OrderStatus.COMPLETED) && (
            <RowAction label="Convert to invoice" icon={FileText} onClick={() => void convert(o)} />
          )}
          <RowAction label="Duplicate" icon={Copy} onClick={() => void duplicate(o)} />
          {o.status === OrderStatus.DRAFT && (
            <RowAction label="Delete draft" icon={Trash2} onClick={() => void deleteDraft(o)} />
          )}
          {(o.status === OrderStatus.DRAFT || o.status === OrderStatus.CONFIRMED) && (
            <RowAction label="Cancel order" icon={Ban} onClick={() => void cancel(o)} />
          )}
        </>
      )}
      empty={{
        icon: <ClipboardList className="h-8 w-8" />,
        title: 'No orders found',
        description: 'Create a sales order, purchase order, or service request.',
      }}
    />
  );
}
