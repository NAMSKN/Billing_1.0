import { TriangleAlert, RefreshCw } from 'lucide-react';
import { Button } from './ui';

/** Inline panel for a failed data load, with a retry action. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-lg border border-danger/30 py-12 text-center"
    >
      <TriangleAlert className="mb-3 h-7 w-7 text-danger" aria-hidden="true" />
      <p className="text-sm font-medium text-foreground">Could not load data</p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{message}</p>
      <Button className="mt-4" variant="outline" onClick={onRetry}>
        <RefreshCw className="h-4 w-4" /> Retry
      </Button>
    </div>
  );
}
