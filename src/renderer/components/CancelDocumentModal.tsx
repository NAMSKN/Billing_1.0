import { useState } from 'react';
import { ApiError } from '../lib/api';
import { Button, Input } from './ui';
import { Modal } from './Modal';
import { useToast } from './Toast';

/**
 * Asks for a cancellation reason, then runs `cancel(reason)`. Cancelling keeps
 * the record and its number; the number is never reused.
 */
export function CancelDocumentModal({
  noun,
  number,
  cancel,
  onClose,
  onCancelled,
}: {
  /** Lower-case document name, e.g. "invoice". */
  noun: string;
  number: string | null;
  cancel: (reason: string) => Promise<unknown>;
  onClose: () => void;
  onCancelled: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1);

  const confirm = async () => {
    if (!reason.trim()) {
      toast.error('A cancellation reason is required');
      return;
    }
    setBusy(true);
    try {
      await cancel(reason);
      onCancelled();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to cancel');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel ${number ?? noun}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep {noun}
          </Button>
          <Button variant="danger" onClick={() => void confirm()} disabled={busy}>
            {busy ? 'Cancelling…' : `Cancel ${Noun}`}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-muted-foreground">
        Cancelling preserves the record and its number — it is never reused. This cannot be undone.
      </p>
      <Input
        aria-label="Reason for cancellation"
        placeholder="Reason for cancellation"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </Modal>
  );
}
