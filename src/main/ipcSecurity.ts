import { fileURLToPath } from 'node:url';
import { isAbsolute, relative, resolve } from 'node:path';
import { IpcChannel } from '@shared/ipc';

/** The only channels that work while App Lock is locked: what the lock screen needs. */
const CHANNELS_ALLOWED_WHILE_LOCKED: ReadonlySet<string> = new Set<string>([
  IpcChannel.AppLockGetStatus,
  IpcChannel.AppLockVerifyPin,
]);

/** False for every channel except the lock screen's own while the app is locked. */
export function isChannelAllowed(channel: string, locked: boolean): boolean {
  return !locked || CHANNELS_ALLOWED_WHILE_LOCKED.has(channel);
}

/**
 * IPC hardening helpers. Pure functions so they can be unit tested without
 * Electron.
 */

export interface TrustedOrigin {
  /** Vite dev server URL in development, otherwise undefined. */
  devServerUrl?: string;
  /** Absolute path of the packaged renderer entry (dist/index.html). */
  indexHtmlPath: string;
  /** Case-insensitive path comparison (true on Windows). */
  caseInsensitive: boolean;
}

function samePath(a: string, b: string, caseInsensitive: boolean): boolean {
  const x = resolve(a);
  const y = resolve(b);
  return caseInsensitive ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/**
 * True when an IPC message comes from the app's own renderer page: the dev
 * server origin in development, or the packaged dist/index.html file. Any other
 * frame (a navigated page, an injected iframe, a missing frame) is rejected.
 */
export function isTrustedSenderUrl(url: string | undefined, origin: TrustedOrigin): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (origin.devServerUrl) {
    try {
      return parsed.origin === new URL(origin.devServerUrl).origin;
    } catch {
      return false;
    }
  }
  if (parsed.protocol !== 'file:') return false;
  parsed.hash = '';
  parsed.search = '';
  let filePath: string;
  try {
    filePath = fileURLToPath(parsed);
  } catch {
    return false;
  }
  return samePath(filePath, origin.indexHtmlPath, origin.caseInsensitive);
}

/** True when `target` is `root` itself or a path inside it. */
export function isInsideDir(target: string, root: string, caseInsensitive: boolean): boolean {
  const t = caseInsensitive ? resolve(target).toLowerCase() : resolve(target);
  const r = caseInsensitive ? resolve(root).toLowerCase() : resolve(root);
  const rel = relative(r, t);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}
