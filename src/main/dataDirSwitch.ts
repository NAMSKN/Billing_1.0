import { isAbsolute, normalize } from 'node:path';

/**
 * `--data-dir=<absolute path>` on the command line moves all app data
 * (database, backups, exports, logs) to that folder instead of the per-user
 * app-data folder. It exists so automated end-to-end tests can run the
 * installed app against a throwaway folder and never touch real data.
 *
 * Only an absolute path is accepted; anything else is ignored, so a typo can
 * never resolve against the current directory and scatter data around.
 * The value is the parent folder: the app still creates `MoulderBilling`
 * inside it, exactly as it does inside the normal app-data folder.
 */
export const DATA_DIR_SWITCH = '--data-dir=';

export function dataDirFromArgv(argv: readonly string[]): string | null {
  const arg = argv.find((a) => a.startsWith(DATA_DIR_SWITCH));
  if (!arg) return null;
  const value = arg
    .slice(DATA_DIR_SWITCH.length)
    .trim()
    .replace(/^"(.*)"$/, '$1');
  if (!value || !isAbsolute(value)) return null;
  return normalize(value);
}
