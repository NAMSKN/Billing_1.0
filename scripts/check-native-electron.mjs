// Loads better-sqlite3 inside Electron's own runtime (ELECTRON_RUN_AS_NODE) and
// runs a query, to prove the native module works in the shipped runtime too.
// better-sqlite3 13+ uses N-API, so one prebuilt binary serves Node (tests) and
// Electron (the app) with no rebuild step.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const dir = mkdtempSync(join(tmpdir(), 'native-check-'));
const out = join(dir, 'result.json');

try {
  const run = spawnSync(electronPath, ['scripts/check-native-electron.cjs', out], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
  });
  if (run.status !== 0) {
    console.error(run.stderr || `electron exited with ${run.status}`);
    process.exit(1);
  }
  const result = JSON.parse(readFileSync(out, 'utf8'));
  if (result.json !== 1) throw new Error('SQLite JSON functions are not available');
  console.log(`better-sqlite3 OK in Electron ${result.electron} (SQLite ${result.sqlite})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
