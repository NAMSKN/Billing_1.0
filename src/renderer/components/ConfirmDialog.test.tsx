import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ConfirmProvider, useConfirm } from './ConfirmDialog';

function Asker() {
  const confirm = useConfirm();
  const [answer, setAnswer] = useState('none');
  return (
    <>
      <button
        onClick={() =>
          void confirm({
            title: 'Delete draft?',
            message: 'This cannot be undone.',
            confirmLabel: 'Delete',
            danger: true,
          }).then((ok) => setAnswer(String(ok)))
        }
      >
        Ask
      </button>
      <output>{answer}</output>
    </>
  );
}

function renderAsker() {
  const user = userEvent.setup();
  render(
    <ConfirmProvider>
      <Asker />
    </ConfirmProvider>,
  );
  return user;
}

describe('useConfirm', () => {
  it('shows the question in a dialog', async () => {
    const user = renderAsker();
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete draft?' });
    expect(dialog).toHaveTextContent('This cannot be undone.');
  });

  it('resolves true on confirm', async () => {
    const user = renderAsker();
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('status')).toHaveTextContent('true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('resolves false on Cancel and on Escape', async () => {
    const user = renderAsker();
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('status')).toHaveTextContent('false');

    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('status')).toHaveTextContent('false');
  });
});
