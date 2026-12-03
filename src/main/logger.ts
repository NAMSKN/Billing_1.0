import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Local, append-only text log (`<logsDir>/app.log`). Offline by design: nothing
 * is ever sent anywhere. When the file passes `maxBytes` it is rotated to
 * `app.log.1` (the previous `.1` is dropped), so the log can't grow without
 * bound. Logging never throws: a failure to write is ignored rather than
 * breaking the operation being logged.
 *
 * Callers must not pass PINs, passwords, or customer personal data.
 */
export interface Logger {
  info(message: string, detail?: unknown): void;
  warn(message: string, detail?: unknown): void;
  error(message: string, detail?: unknown): void;
}

export interface FileLoggerOptions {
  maxBytes?: number;
  now?: () => Date;
}

const DEFAULT_MAX_BYTES = 1024 * 1024;
/** Longest detail kept per entry (stack traces are long). */
const MAX_DETAIL = 4000;

/** Error message and stack, or a short string for other values. */
export function describe(detail: unknown): string {
  if (detail === undefined) return '';
  if (detail instanceof Error)
    return (detail.stack || `${detail.name}: ${detail.message}`).slice(0, MAX_DETAIL);
  if (typeof detail === 'string') return detail.slice(0, MAX_DETAIL);
  if (typeof detail === 'number' || typeof detail === 'boolean' || typeof detail === 'bigint') {
    return String(detail);
  }
  try {
    // JSON.stringify returns undefined for functions and symbols.
    return (JSON.stringify(detail) ?? typeof detail).slice(0, MAX_DETAIL);
  } catch {
    // Circular or otherwise unserializable: record only its type tag.
    return Object.prototype.toString.call(detail);
  }
}

export function createFileLogger(logsDir: string, options: FileLoggerOptions = {}): Logger {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const now = options.now ?? (() => new Date());
  const file = join(logsDir, 'app.log');
  const previous = join(logsDir, 'app.log.1');

  const write = (level: 'INFO' | 'WARN' | 'ERROR', message: string, detail?: unknown) => {
    try {
      mkdirSync(logsDir, { recursive: true });
      if (existsSync(file) && statSync(file).size >= maxBytes) {
        if (existsSync(previous)) rmSync(previous, { force: true });
        renameSync(file, previous);
      }
      const extra = describe(detail);
      const line = `${now().toISOString()} ${level} ${message.replace(/\s+/g, ' ').trim()}${
        extra ? `\n  ${extra.replace(/\n/g, '\n  ')}` : ''
      }\n`;
      appendFileSync(file, line, 'utf8');
    } catch {
      // Never let logging break the app.
    }
  };

  return {
    info: (m, d) => write('INFO', m, d),
    warn: (m, d) => write('WARN', m, d),
    error: (m, d) => write('ERROR', m, d),
  };
}

/** Discards everything; for tests and for code paths created before the log exists. */
export const nullLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
