import { screen, within } from '@testing-library/react';
import { Trash2 } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import type { PagedList } from '../lib/usePagedList';
import { renderWithProviders } from '../test/render';
import { DocumentHistory, DocumentNumber, RowAction, statusOptions } from './DocumentHistory';

interface Row {
  id: string;
  number: string | null;
  party: string;
}

function list(rows: Row[], overrides: Partial<PagedList<Row>> = {}): PagedList<Row> {
  return {
    rows,
    total: rows.length,
    offset: 0,
    limit: 50,
    error: null,
    loading: false,
    setOffset: vi.fn(),
    reload: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

function setup(
  pagedList: PagedList<Row>,
  handlers = { onOpen: vi.fn<(row: Row) => void>(), onDelete: vi.fn<(row: Row) => void>() },
) {
  const onSearch = vi.fn();
  const onFilter = vi.fn();
  const rendered = renderWithProviders(
    <DocumentHistory<Row>
      title="Things"
      description="All the things."
      headerActions={<button type="button">New thing</button>}
      search={{ value: '', onChange: onSearch, placeholder: 'Search things...' }}
      filters={[
        {
          label: 'Status',
          value: 'ALL',
          onChange: onFilter,
          options: statusOptions([{ value: 'DRAFT', label: 'Draft' }]),
        },
      ]}
      list={pagedList}
      rowKey={(row) => row.id}
      onOpen={handlers.onOpen}
      columns={[
        { header: 'Number', cell: (row) => <DocumentNumber number={row.number} /> },
        { header: 'Party', cell: (row) => row.party },
      ]}
      renderActions={(row) => (
        <RowAction label="Delete draft" icon={Trash2} onClick={() => handlers.onDelete(row)} />
      )}
      empty={{ icon: <span />, title: 'No things found', description: 'Create one.' }}
    />,
  );
  return { onSearch, onFilter, ...handlers, ...rendered };
}

const ROWS: Row[] = [
  { id: 'a', number: 'INV/1', party: 'Acme' },
  { id: 'b', number: null, party: 'Beta' },
];

describe('DocumentHistory', () => {
  it('renders the header, a row per document and "Draft" for an unnumbered one', () => {
    setup(list(ROWS));
    expect(screen.getByRole('heading', { name: 'Things' })).toBeInTheDocument();
    expect(screen.getByText('INV/1')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
  });

  it('opens the clicked row', async () => {
    const { user, onOpen } = setup(list(ROWS));
    await user.click(screen.getAllByRole('button', { name: /Open/ })[1]);
    expect(onOpen).toHaveBeenCalledWith(ROWS[1]);
  });

  it('gives icon-only row actions an accessible name', async () => {
    const { user, onDelete } = setup(list(ROWS));
    const buttons = screen.getAllByRole('button', { name: 'Delete draft' });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[0]);
    expect(onDelete).toHaveBeenCalledWith(ROWS[0]);
  });

  it('labels the search box and the filter for assistive technology', async () => {
    const { user, onSearch, onFilter } = setup(list(ROWS));
    await user.type(screen.getByRole('textbox', { name: 'Search things' }), 'x');
    expect(onSearch).toHaveBeenCalledWith('x');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'DRAFT');
    expect(onFilter).toHaveBeenCalledWith('DRAFT');
  });

  it('shows the empty state when there are no rows', () => {
    setup(list([]));
    expect(screen.getByText('No things found')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a retryable error instead of the table', async () => {
    const pagedList = list(ROWS, { error: 'Database is busy' });
    const { user } = setup(pagedList);
    expect(screen.getByText('Database is busy')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(pagedList.reload).toHaveBeenCalled();
  });
});
