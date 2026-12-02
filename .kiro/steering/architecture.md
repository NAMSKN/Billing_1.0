# Architecture Rules

Persistent architecture constraints. Kiro is the development environment, not the application runtime — never describe a Kiro runtime, framework, or widgets.

## Allowed runtime technologies (DECISIONS D-038)

- Language: TypeScript (strict), on Node.js inside Electron.
- Desktop shell: Electron (Windows-first). UI: React in the Electron renderer, styled with Tailwind CSS.
- Persistence: SQLite (embedded, local) via `better-sqlite3`, main process only.
- PDF: PDFKit (main process), with bundled Noto Sans fonts.
- Money: `decimal.js` (`Money` in `src/shared/domain/money.ts`) in the domain; exact integer paise in SQLite (DECISIONS D-004). Money crosses IPC as decimal strings.
- Supporting local libs: `qrcode`, `xlsx` (Excel import/export), `tesseract.js` with bundled language data (offline OCR), `recharts`, `lucide-react`.
- Tooling: Vite, Vitest, ESLint, `tsc --noEmit`; packaging via electron-builder (NSIS, x64).

## Forbidden

- No REST API, backend server, WebSockets/SSE/MQTT, Redis, Kafka, PostgreSQL, cloud infrastructure, hosted web app, mobile framework, or online payment gateway.
- The app itself makes no network calls. Internet features are opt-in through Online mode and only hand a link to the system browser (WhatsApp share); core workflows never depend on them (DECISIONS D-036).

## Processes, layers and dependency direction

```
Renderer (React, sandboxed, no Node)
   │  window.api (preload, allow-listed IPC channels only)
   ▼
Main process: ipc-handlers (validate, gate) → Application services → Domain (rules, pure calc) → Repository ports
                                                                                                  ↑
                                         Infrastructure (better-sqlite3, PDFKit, printing, backup, fs)
```

- `src/shared/domain` is pure: no Electron, Node I/O, SQLite or React. Main and renderer both depend on it, never the reverse.
- Services (`src/main/app`) depend on repository interfaces (ports in `shared/domain/repositories.ts`) where they exist, not concrete SQLite classes.
- The renderer reaches data only through `window.api`; it has no Node access (`contextIsolation`, `sandbox`, `nodeIntegration: false`).

## Hard boundaries

- UI must not execute SQL and must not implement business calculations. Display helpers may format the engine's decimal strings; they never add, multiply or round money.
- Exactly one calculation engine owns tax, discount, totals, and round-off (DECISIONS D-006). No other layer recalculates money. Reports aggregate engine results with Decimal in `shared/domain`.
- The PDF renderer must not query the database, resolve asset IDs, load mutable company settings, or recalculate anything. The PDF service resolves pinned asset IDs and builds the immutable render DTO first. Flow: finalized snapshot → PDF service resolves pinned assets → immutable render DTO → PDFKit renderer → PDF (DECISIONS D-011, D-031-boundary). The same applies to the thermal receipt: it is built from the finalized snapshot only.
- For a finalized invoice, the stored snapshot is the authoritative source for document reproduction; structured columns exist only for search/listing/reporting. Reproduction never reads live Company/Customer master tables.
- Reprint/re-export must reproduce identical invoice content, not byte-for-byte identical PDF files (DECISIONS D-031).
- Persistence is reached only through repositories.

## IPC and Electron security

- Every IPC handler is registered through the shared `handle()` wrapper, which rejects senders other than the app's own page and, while App Lock is locked, every channel except the lock screen's (`src/main/ipcSecurity.ts`).
- Treat every IPC payload as untrusted: validate it in main before it reaches a service or SQL. Never trust a renderer-supplied file path; the main process picks save/open locations with its own dialogs.
- Errors cross IPC as `IpcResult` codes and messages, never stack traces.
- DevTools are disabled in packaged builds; the CSP allows only `'self'` scripts plus `'wasm-unsafe-eval'` for the bundled OCR engine.

## Identity

- Every persistent domain entity uses an application-generated UUID4 as its internal id, stored as canonical lowercase TEXT in SQLite. No `AUTOINCREMENT`/INTEGER primary keys for domain entities (DECISIONS D-023, D-024).
- The invoice UUID (internal identity) is distinct from the invoice number (human-readable business number). Never call a UUID an "invoice number" (DECISIONS D-025).

## Transactions and integrity

- Application use cases own transaction boundaries. Repositories and the numbering service participate in the caller's transaction and MUST NOT begin or commit their own transaction when called within a use-case transaction (DECISIONS D-026).
- Finalization is one outer transaction: validate → resolve PoS → determine tax → calculate → allocate number → snapshot → pin asset/template → persist invoice/items/snapshot/sequence → commit; any failure rolls back completely.
- A business invoice number is issued only when the finalization transaction commits; a rolled-back allocation is not issued and may be reused by a later successful transaction. A committed number is never reused, even after cancellation (DECISIONS D-027).
- Sequence locking uses SQLite semantics: open the transaction with `BEGIN IMMEDIATE` (`withImmediateTransaction`), then read/update the sequence row. Do not use `SELECT ... FOR UPDATE`. The `UNIQUE` constraint on invoice_number is the final backstop (DECISIONS D-028).
- Invoice numbering uses a dedicated sequence with a persisted high-water mark. Restore reconciliation uses the pre-restore trusted numbering state captured from the current DB (not the older backup's internal mark), reconciling each numbering scope independently before new numbers are issued (DECISIONS D-029; supersedes the earlier reading of D-018).
- Backups use SQLite's online backup API (`db.backup`), never a raw file copy during writes (DECISIONS D-018).
- Only one app instance may run (single-instance lock), so one process owns the database file.
- Schema changes are new numbered migrations in `src/main/db/migrations.ts`; never edit a migration that may already have run.

## Composition and simplicity

- Wire dependencies in one small composition root (`src/main/app/composition.ts`) using constructor injection (DECISIONS D-021). No service locator, no global mutable container/state.
- Keep modules small and focused. Avoid unnecessary abstractions, generic repository frameworks, plugin systems, and background workers without a confirmed need.
- Isolate platform-specific code (paths, printing) behind thin adapters (`src/main/paths.ts`).
