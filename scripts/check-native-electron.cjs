// Smoke check: load better-sqlite3 inside Electron's own runtime and run a query.
// Run with: ELECTRON_RUN_AS_NODE=1 electron scripts/check-native-electron.cjs
const Database = require('better-sqlite3');
const db = new Database(':memory:');
const row = db.prepare("SELECT sqlite_version() AS v, json_extract('{\"a\":1}', '$.a') AS j").get();
db.close();
const result = JSON.stringify({
  electron: process.versions.electron,
  node: process.versions.node,
  sqlite: row.v,
  json: row.j,
});
// electron.exe is a GUI-subsystem binary on Windows, so stdout may not reach the
// terminal; an optional output file makes the result readable there.
if (process.argv[2]) require('node:fs').writeFileSync(process.argv[2], result);
console.log(result);
