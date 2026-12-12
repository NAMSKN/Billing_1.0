import type { ReactNode } from 'react';
import { Eye, Search, type LucideIcon } from 'lucide-react';
import type { PagedList } from '../lib/usePagedList';
import { Button, Card, EmptyState, Input, Select } from './ui';
import { CopyButton } from './CopyButton';
import { LoadError } from './LoadError';
import { PageHeader } from './PageHeader';
import { Pager } from './Pager';

/** One column of a document list. Cells are muted text unless `cellClassName` says otherwise. */
export interface HistoryColumn<T> {
  header: string;
  align?: 'right';
  cellClassName?: string;
  cell: (row: T) => ReactNode;
}

/** A dropdown filter; the caller supplies every option, including the "All" one. */
export interface HistoryFilter {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  className?: string;
}

export interface DocumentHistoryProps<T> {
  title: string;
  description: string;
  headerActions: ReactNode;
  search: { value: string; onChange: (value: string) => void; placeholder: string };
  filters: readonly HistoryFilter[];
  list: PagedList<T>;
  columns: readonly HistoryColumn<T>[];
  rowKey: (row: T) => string;
  onOpen: (row: T) => void;
  /** Extra per-row actions, shown after "Open". Build them with `RowAction`. */
  renderActions: (row: T) => ReactNode;
  empty: { icon: ReactNode; title: string; description: string };
  /** Modals and other overlays owned by the screen. */
  children?: ReactNode;
}

/** The invoice-style list screen: header, search and filters, paged table, empty and error states. */
export function DocumentHistory<T>({
  title,
  description,
  headerActions,
  search,
  filters,
  list,
  columns,
  rowKey,
  onOpen,
  renderActions,
  empty,
  children,
}: DocumentHistoryProps<T>) {
  return (
    <div>
      <PageHeader title={title} description={description} actions={headerActions} />

      <div className="mb-4 flex items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label={search.placeholder.replace(/(…|\.\.\.)$/, '')}
            placeholder={search.placeholder}
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
          />
        </div>
        {filters.map((filter) => (
          <Select
            key={filter.label}
            className={filter.className ?? 'w-44'}
            aria-label={filter.label}
            value={filter.value}
            onChange={(e) => filter.onChange(e.target.value)}
          >
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        ))}
      </div>

      {list.error ? (
        <LoadError message={list.error} onRetry={() => void list.reload()} />
      ) : list.rows.length === 0 ? (
        <EmptyState icon={empty.icon} title={empty.title} description={empty.description} />
      ) : (
        <Card>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                {columns.map((column) => (
                  <th
                    key={column.header}
                    className={`px-5 py-3 font-medium ${column.align === 'right' ? 'text-right' : ''}`}
                  >
                    {column.header}
                  </th>
                ))}
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.rows.map((row) => (
                <tr key={rowKey(row)} className="transition-colors hover:bg-muted/40">
                  {columns.map((column) => (
                    <td
                      key={column.header}
                      className={`px-5 py-3 ${column.align === 'right' ? 'text-right tabular-nums' : ''} ${
                        column.cellClassName ?? 'text-muted-foreground'
                      }`}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => onOpen(row)}>
                        <Eye className="h-3.5 w-3.5" /> Open
                      </Button>
                      {renderActions(row)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager
            offset={list.offset}
            limit={list.limit}
            total={list.total}
            onChange={list.setOffset}
          />
        </Card>
      )}

      {children}
    </div>
  );
}

/** An icon-only row button. The label is its accessible name and tooltip. */
export function RowAction({
  label,
  icon: Icon,
  onClick,
  disabled,
  title,
  iconClassName,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  iconClassName?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className={`h-3.5 w-3.5 ${iconClassName ?? ''}`} />
    </Button>
  );
}

/** A document number with a copy button, or "Draft" until one is issued. */
export function DocumentNumber({ number }: { number: string | null }) {
  return (
    <div className="flex items-center gap-1.5">
      <span>{number ?? 'Draft'}</span>
      {number && <CopyButton text={number} size={13} />}
    </div>
  );
}

/** The "All" option plus one option per status, for the status filter. */
export function statusOptions(
  statuses: readonly { value: string; label: string }[],
  allLabel = 'All statuses',
): { value: string; label: string }[] {
  return [{ value: 'ALL', label: allLabel }, ...statuses];
}
