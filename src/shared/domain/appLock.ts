/** App Lock state as reported to the renderer (no PIN data). */
export interface AppLockStatus {
  enabled: boolean;
  length: number;
  /** Minutes of system idle time before the app locks itself; 0 = off. */
  autoLockMinutes: number;
  /** True when the lock is off or this app session has been unlocked. */
  unlocked: boolean;
  /** Seconds until another PIN attempt is accepted; 0 when not throttled. */
  retryAfterSeconds: number;
}
