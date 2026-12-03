import type React from 'react';
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Lock, AlertCircle } from 'lucide-react';
import { Button, Card, Input } from './ui';
import { useToast } from './Toast';

interface AppLockApi {
  /** True when a PIN is set (so "Lock now" makes sense). */
  enabled: boolean;
  /** Lock the app now. */
  lock: () => Promise<void>;
  /** Re-read the lock status, e.g. after the PIN is set or disabled in Settings. */
  refresh: () => Promise<void>;
}

const AppLockContext = createContext<AppLockApi | null>(null);

export function useAppLock(): AppLockApi {
  const ctx = useContext(AppLockContext);
  if (!ctx) throw new Error('useAppLock must be used within AppLockGate');
  return ctx;
}

interface LockStatus {
  enabled: boolean;
  length: number;
  autoLockMinutes: number;
  unlocked: boolean;
  retryAfterSeconds: number;
}

/**
 * Lock screen. The lock itself is enforced in the main process (every data
 * channel is refused while locked); this component only asks for the PIN.
 * Its state comes from main, so a reload keeps the session's lock state.
 * If the status can't be read, it stays locked rather than opening the app.
 */
export const AppLockGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [statusError, setStatusError] = useState('');
  const [inputPin, setInputPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [verifying, setVerifying] = useState(false);
  // Once unlocked, the app stays mounted under the lock screen so a later
  // "Lock now" keeps unsaved edits. Before the first unlock nothing is mounted.
  const [hasUnlocked, setHasUnlocked] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const applyStatus = (res: Awaited<ReturnType<typeof window.api.appLock.getStatus>>) => {
    if (res.ok) {
      setStatus(res.data);
      setStatusError('');
    } else {
      setStatusError(res.error.message);
    }
  };
  const statusFailed = () => setStatusError('Could not read the lock status.');

  const checkStatus = async () => {
    try {
      applyStatus(await window.api.appLock.getStatus());
    } catch {
      statusFailed();
    }
  };

  // State is set only from the request's callback, never during the effect.
  const loadInitialStatus = useEffectEvent(() => {
    window.api.appLock.getStatus().then(applyStatus, statusFailed);
  });
  const onLockedByMain = useEffectEvent(() => {
    setInputPin('');
    setErrorMsg('');
    void checkStatus();
  });

  useEffect(() => {
    loadInitialStatus();
    // Main locks the app by itself on idle timeout, Windows lock or sleep.
    return window.api.appLock.onLocked(() => onLockedByMain());
  }, []);

  const pinLength = status?.length || 4;

  const handleVerify = async (pinToTest = inputPin) => {
    if (verifying) return;
    setVerifying(true);
    setErrorMsg('');
    try {
      const res = await window.api.appLock.verifyPin(pinToTest);
      if (res.ok && res.data) {
        setInputPin('');
        await checkStatus();
        return;
      }
      setErrorMsg(res.ok ? 'Incorrect PIN. Please try again.' : res.error.message);
      setInputPin('');
      await checkStatus();
      setTimeout(() => inputRef.current?.focus(), 100);
    } finally {
      setVerifying(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/\D/g, '').slice(0, pinLength);
    setInputPin(val);
    setErrorMsg('');
    if (val.length === pinLength) void handleVerify(val);
  };

  // Remember the first unlock (adjusted during render; runs once).
  if (status?.unlocked && !hasUnlocked) setHasUnlocked(true);

  const lock = async () => {
    const res = await window.api.appLock.lock();
    if (!res.ok) toast.error(res.error.message);
    setInputPin('');
    setErrorMsg('');
    await checkStatus();
  };

  const api: AppLockApi = { enabled: Boolean(status?.enabled), lock, refresh: checkStatus };
  const locked = !status?.unlocked;
  const showLockScreen = locked && (status !== null || statusError !== '');

  return (
    <AppLockContext.Provider value={api}>
      {hasUnlocked && (
        // inert: nothing behind the lock screen can be focused, clicked or typed into.
        <div className="h-full" inert={locked} aria-hidden={locked || undefined}>
          {children}
        </div>
      )}
      {showLockScreen && (
        <LockScreen
          status={status}
          statusError={statusError}
          pinLength={pinLength}
          inputPin={inputPin}
          errorMsg={errorMsg}
          verifying={verifying}
          inputRef={inputRef}
          onRetryStatus={() => void checkStatus()}
          onChange={handleChange}
          onSubmit={() => void handleVerify()}
        />
      )}
    </AppLockContext.Provider>
  );
};

function LockScreen({
  status,
  statusError,
  pinLength,
  inputPin,
  errorMsg,
  verifying,
  inputRef,
  onRetryStatus,
  onChange,
  onSubmit,
}: {
  status: LockStatus | null;
  statusError: string;
  pinLength: number;
  inputPin: string;
  errorMsg: string;
  verifying: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onRetryStatus: () => void;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: () => void;
}) {
  const waiting = (status?.retryAfterSeconds ?? 0) > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950 p-4"
    >
      <Card className="w-full max-w-sm p-8 text-center space-y-6 shadow-2xl border-slate-800 bg-surface">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/10 text-accent">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </div>

        <div>
          <h2 id="app-lock-title" className="text-xl font-bold text-foreground">
            App Locked
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Enter your {pinLength}-digit security PIN to unlock Moulder Billing.
          </p>
        </div>

        {statusError ? (
          <div className="space-y-3" role="alert">
            <p className="text-xs text-danger">{statusError}</p>
            <Button variant="outline" onClick={onRetryStatus}>
              Try again
            </Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
            className="space-y-4"
          >
            <Input
              ref={inputRef}
              type="password"
              inputMode="numeric"
              // The PIN box is the only control on the full-screen lock, so
              // focusing it on show is the expected behaviour.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              aria-label="Security PIN"
              placeholder={'•'.repeat(pinLength)}
              value={inputPin}
              onChange={onChange}
              maxLength={pinLength}
              disabled={verifying}
              className="text-center text-2xl tracking-[0.5em] font-mono h-12"
            />

            {(errorMsg || waiting) && (
              <div
                role="alert"
                className="text-xs text-danger flex items-center justify-center gap-1.5 font-medium"
              >
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <span>
                  {errorMsg ||
                    `Too many wrong PINs. Try again in ${status?.retryAfterSeconds} seconds.`}
                </span>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              disabled={inputPin.length !== pinLength || verifying}
              className="w-full"
            >
              {verifying ? 'Verifying...' : 'Unlock'}
            </Button>
          </form>
        )}

        <p className="text-[11px] text-muted-foreground">
          The PIN stops other people at this computer from using the app. It does not encrypt the
          database file.
        </p>
      </Card>
    </div>
  );
}
