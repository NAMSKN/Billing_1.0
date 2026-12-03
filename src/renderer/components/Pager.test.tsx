import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Pager } from './Pager';

describe('Pager', () => {
  it('is hidden when everything fits on the first page', () => {
    const { container } = render(<Pager offset={0} limit={50} total={12} onChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the visible range and total', () => {
    render(<Pager offset={50} limit={50} total={230} onChange={vi.fn()} />);
    expect(screen.getByText('Showing 51–100 of 230')).toBeInTheDocument();
  });

  it('moves one page forward and back', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Pager offset={50} limit={50} total={230} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: /Next/ }));
    expect(onChange).toHaveBeenLastCalledWith(100);
    await user.click(screen.getByRole('button', { name: /Previous/ }));
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('disables Previous on the first page and Next on the last', () => {
    const { rerender } = render(<Pager offset={0} limit={50} total={120} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Next/ })).toBeEnabled();
    rerender(<Pager offset={100} limit={50} total={120} onChange={vi.fn()} />);
    expect(screen.getByText('Showing 101–120 of 120')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
  });
});
