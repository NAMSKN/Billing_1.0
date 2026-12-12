import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { installFakeApi } from '../test/fakeApi';
import { renderWithProviders } from '../test/render';
import { CancelDocumentModal } from './CancelDocumentModal';

function setup(cancel = vi.fn(() => Promise.resolve())) {
  installFakeApi();
  const onClose = vi.fn();
  const onCancelled = vi.fn();
  const rendered = renderWithProviders(
    <CancelDocumentModal
      noun="invoice"
      number="SE/26-27/043"
      cancel={cancel}
      onClose={onClose}
      onCancelled={onCancelled}
    />,
  );
  return { cancel, onClose, onCancelled, ...rendered };
}

describe('CancelDocumentModal', () => {
  it('names the document and explains that the number is kept', () => {
    setup();
    expect(screen.getByText('Cancel SE/26-27/043')).toBeInTheDocument();
    expect(screen.getByText(/never reused/)).toBeInTheDocument();
  });

  it('refuses to cancel without a reason', async () => {
    const { user, cancel, onCancelled } = setup();
    await user.click(screen.getByRole('button', { name: 'Cancel Invoice' }));
    expect(cancel).not.toHaveBeenCalled();
    expect(onCancelled).not.toHaveBeenCalled();
  });

  it('cancels with the typed reason', async () => {
    const { user, cancel, onCancelled } = setup();
    await user.type(screen.getByLabelText('Reason for cancellation'), 'Wrong party');
    await user.click(screen.getByRole('button', { name: 'Cancel Invoice' }));
    await waitFor(() => expect(onCancelled).toHaveBeenCalled());
    expect(cancel).toHaveBeenCalledWith('Wrong party');
  });

  it('stays open when the cancellation fails', async () => {
    const { user, onCancelled } = setup(vi.fn(() => Promise.reject(new Error('boom'))));
    await user.type(screen.getByLabelText('Reason for cancellation'), 'x');
    await user.click(screen.getByRole('button', { name: 'Cancel Invoice' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel Invoice' })).toBeEnabled(),
    );
    expect(onCancelled).not.toHaveBeenCalled();
  });
});
