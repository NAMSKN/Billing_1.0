import { Component, type ErrorInfo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from './ui';

interface Props {
  children: ReactNode;
  /** Shown in the fallback, e.g. "This screen". */
  scope?: string;
}

interface State {
  failed: boolean;
}

/**
 * Catches render errors so one broken screen shows a recovery panel instead of
 * blanking the whole window. It does not catch async errors; screens handle
 * those with LoadError. No stack trace is shown to the user.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Record it in the local log for diagnostics; never shown to the user.
    void window.api
      .logRendererError(error.message, `${error.stack ?? ''}\n${info.componentStack ?? ''}`)
      .catch(() => undefined);
  }

  private retry = (): void => {
    this.setState({ failed: false });
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const scope = this.props.scope ?? 'This screen';
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center rounded-lg border border-danger/30 bg-surface px-6 py-16 text-center"
      >
        <TriangleAlert className="mb-3 h-8 w-8 text-danger" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">{scope} ran into a problem.</p>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Your saved data is not affected. Try again, or reload the app if the problem continues.
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={this.retry}>
            Try again
          </Button>
          <Button onClick={() => window.location.reload()}>Reload app</Button>
        </div>
      </div>
    );
  }
}
