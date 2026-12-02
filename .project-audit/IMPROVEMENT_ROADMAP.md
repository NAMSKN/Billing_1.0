# Improvement Roadmap

Complexity: Small (under a day), Medium (a few days), Large (a week or more). Dependencies refer to task numbers. Ordering inside a priority is suggested, not required.

Status (updated 2026-11-30): Done, Partly done, Open, Waiting on decision, Not started. "Done" means implemented with tests passing, type checks clean, and not yet tried in the running app.

## P0: critical correctness, security, reliability

| # | Task | Reason | Expected outcome | Depends on | Complexity | Status |
|---|---|---|---|---|---|---|
| P0-1 | Stack decided: Electron/TS. Rewrite the stale Python/PySide6 docs and steering files (list in GAPS section 0) | Rules and architecture docs still describe the removed Python app | One source of truth; rules checkable against the code | none | Medium | Done (D-038; steering, ARCHITECTURE, smoke/install tests, feature docs updated; Python-era records labelled as history) |
| P0-2 | Rebuild GSTR-1/GSTR-3B export on invoice snapshot data; remove hardcoded GSTIN, `INV-001`, state `29`, rate `18`, HSN `8480`; classify B2B/B2CS by buyer GSTIN; block on missing data | Export can emit wrong buyer, rate and HSN data into filings | Exports reflect finalized invoices only, or refuse with a clear reason | P0-1 (location of code) | Medium | Done (`gstr1Builder.ts`) |
| P0-3 | Add golden tests for GST return output using the two reference invoices (043, 089) | `GSTReturns.tsx` has no test coverage | Regression protection for P0-2 | P0-2 | Medium | Done (`gstr1Builder.test.ts`) |
| P0-4 | Move money aggregation out of renderer (`Number()` sums) into main/shared Decimal code | Float sums break the exact-money rule | Totals match the calculation engine to the paisa | P0-2 | Small | Done (`sumAmounts`/`checkAllocations` in `shared/domain/allocationCheck.ts`, used by Challan, Order and Payment editors) |
| P0-5 | Remove renderer-controlled paths from IPC (`savePath`, `RevealPath.path`, `BackupRestore.backupDir`); validate sender frame | A compromised renderer can write or restore from arbitrary locations | Main process decides every filesystem target | none | Medium | Done (`ipcSecurity.ts`) |
| P0-6 | Add `requestSingleInstanceLock` | Two instances can write one SQLite file and the invoice sequence | Second launch focuses the first window | none | Small | Done |
| P0-7 | Add a top-level `ErrorBoundary` and handle loader rejections (`InvoiceHistory`, `Dashboard`, other History screens) | A render or IPC failure leaves a blank or permanently loading screen | Visible error state with retry | none | Small | Done |

### P0 added after reviewing the 2026-11-25 modules (see NEW_MODULES_REVIEW.md)

| # | Task | Reason | Expected outcome | Depends on | Complexity | Status |
|---|---|---|---|---|---|---|
| P0-8 | Fix Cost Centres repository/schema mismatch (N1) | Every save and archive fails | Cost centres can be created and archived; persistence test added | none | Small | Done |
| P0-9 | Fix wrong invoice fields in Purchase Bills, Party Aging and Cost Centre reports (N2) | Totals always Rs 0; aging always empty | Reports show real figures computed with Decimal | none | Medium | Done; cost centre tagging on invoices added (migration 18, DECISIONS D-037) |
| P0-10 | Make App Lock enforce in main, require the current PIN to change or disable it, throttle attempts, remove DevTools in production (N3) | Lock is bypassable in seconds | Locked app rejects data access | none | Medium | Done (migrations 16-17; "Lock now" button; auto-lock on idle, Windows lock and sleep) |
| P0-11 | Fix OCR Apply to create a real purchase draft (N4) | Creates stray SALES drafts and loses OCR data | OCR fills a purchase draft or shows an error | supplier bill number decision | Medium | Done; OCR in the packaged app still unverified (N5) |
| — | Thermal receipt from the finalized snapshot, receipt-only printing (N6); Manufacturing on exact Decimal (N7); OCR asset paths and CSP for the packaged app (N5) | Wrong seller details and float math; OCR broken when packaged | Receipts match the invoice; exact stock and cost; OCR works from file:// | none | Medium | Done; N5 and thermal printing still need a check in the packaged build |
| — | Opt-in online mode; WhatsApp sharing only when it is on and internet is available (N10) | WhatsApp sent data out with no user setting | Offline by default; internet features are a deliberate choice | none | Small | Done (DECISIONS D-036) |
| — | Supplier bill number and date on purchase invoices; GSTR-2B matched on them | GSTR-2B had no real books data | Reconciliation uses supplier GSTIN and bill number | none | Medium | Done (migration 15, `gstr2bBooks.ts`) |

## P1: important engineering improvements

| # | Task | Reason | Expected outcome | Depends on | Complexity | Status |
|---|---|---|---|---|---|---|
| P1-1 | Schema-validate every IPC payload in `handle()` and stop returning raw error text | About 79 unchecked casts; leaks internals | Typed, validated inputs; stable error codes | none | Medium | Done (`main/ipcValidate.ts`: every handler checks ids, dates, enums, lists and decimal strings; bad input returns code `VALIDATION`. SQLite, runtime and file-system error text is replaced by a generic message and logged. Full DTOs are checked to be objects; their fields are still validated by the mappers and services) |
| P1-2 | Add CI (lint, typecheck, tests, build) | Nothing runs automatically today | Every push checked | none | Small | Done (`.github/workflows/ci.yml`, Windows runner; not yet run on GitHub) |
| P1-3 | Create a shared async data hook (loading, error, refetch, stale-response guard, effect cleanup) and migrate screens | 49 effects without cleanup, repeated fetch code, race risk | One consistent loading/error pattern | P0-7 | Medium | Done for list screens (`useAsyncData` used by Parties, Products and the Invoice, Challan, Order and Payment History screens; editors keep their own load code) |
| P1-4 | Accessible `Modal`, `Field`, `Label`, nav `aria-current`, toast `aria-live`; replace `window.confirm` with a shared confirm dialog | Keyboard and screen-reader users cannot use dialogs or forms reliably | Dialogs trap and restore focus, labels linked to controls | none | Medium | Done (`ConfirmDialog` replaces every `window.confirm`/`alert`) |
| P1-5 | Add component test setup (jsdom + Testing Library) and cover shared components plus each editor's finalize path | 0 renderer tests | Safety net for refactors | P1-2 | Medium | Not started |
| P1-6 | Typed IPC contract (one map of channel -> request/response types used by preload, handlers and `unwrap`) | `unknown` end to end | Compile-time checks across the boundary | P1-1 | Medium | Done (`shared/ipcContract.ts` maps every channel to its request and response; preload `invoke`, main `handle` and renderer `unwrap` use it; a missing or extra channel fails to compile. Found 3 screens passing an unused argument and 4 places treating a possibly missing record as present; `unwrapFound` now reports "not found") |
| P1-7 | Verify and fix CSP in a packaged build; make meta tag strict in production | Effective prod policy unconfirmed | Documented, tested policy | none | Small | Not started |
| P1-8 | Local file logging and global `uncaughtException`/`unhandledRejection` handlers in main | No diagnostics today | Support can read a log; no data leaves the machine | none | Small | Done (`main/logger.ts`; IPC failures, renderer crashes and ErrorBoundary errors logged) |
| P1-9 | Run `npm audit`, pin and integrity-check `xlsx`, review Electron support status, add import size limits | Dependency risk NOT VERIFIED | Known vulnerability list and a pinned dependency source | none | Small | Partly done (`npm audit fix`: 33 → 21 advisories, 0 in production deps; the rest need major upgrades of Electron, electron-builder, Vitest; waiting on decision) |
| P1-10 | Remove dead items: unused `framer-motion`, `_pagecheck.ts`, `tests/**` include, tracked `*.tsbuildinfo`; fix misleading comments | Debt and confusion | Clean dependency and file list | none | Small | Done (`framer-motion` removed, `_pagecheck.ts` deleted, `tests/**` include dropped, Modal now handles Escape) |

## P2: performance, maintainability, scalability

| # | Task | Reason | Expected outcome | Depends on | Complexity | Status |
|---|---|---|---|---|---|---|
| P2-1 | Split `InvoiceEditor`, `ChallanEditor`, `OrderEditor`, `GSTReturns` and `registerIpcHandlers` | 850-1200 line units | Smaller testable modules | P1-5 | Large | Not started |
| P2-2 | Extract shared `DocumentHistory`/`DataTable` and confirm patterns | Four near-identical History screens | Less duplication | P1-3, P1-4 | Medium | Not started |
| P2-3 | Server-side pagination, search and status filters for invoices, challans, orders, vouchers | Full-list load and client filtering | Constant-cost lists | P1-6 | Medium | Done (new `*:listPage` channels; status, order type, voucher direction, search on number and party name, and paging run in SQLite, 50 rows per page with Previous/Next. Search folds ASCII letters only. Other screens that need every invoice, such as reports, still use `listSummaries`) |
| P2-4 | Fix N+1 party-name lookups in `InvoiceListSummaries` (join in repository) | One lookup per draft | Single query | P2-3 | Small | Done for party names (customer and party lists loaded at most once per call). The outstanding balance is still computed per invoice |
| P2-5 | Memoize `ToastProvider` value, clear timers, fetch inventory flag once | Avoidable re-renders and calls | Fewer renders and IPC calls | none | Small | Done |
| P2-6 | Measure first: build analyzer, React Profiler on editors, time `dashboard.report` with large data | Bundle and runtime costs not measured | Data to decide on lazy loading and worker offload | none | Small | Not started |
| P2-7 | Lazy-load heavy screens and Recharts if P2-6 shows startup cost | Static import of all screens | Faster first paint if needed | P2-6 | Small | Not started |
| P2-8 | Add Prettier, `eslint-plugin-react`, `jsx-a11y`, make `exhaustive-deps` an error and remove the 7 suppressions | Style drift, hook bugs, a11y regressions | Consistent, enforced standards | P1-2 | Medium | Not started |
| P2-9 | Add git hooks (lint-staged) | Catch issues before CI | Faster feedback | P2-8 | Small | Not started |
| P2-10 | Ship the Inter font locally or remove it from the font stack | Inconsistent typography | Predictable rendering | none | Small | Not started |

## P3: advanced and optional

| # | Task | Reason | Expected outcome | Depends on | Complexity | Status |
|---|---|---|---|---|---|---|
| P3-1 | Playwright E2E for the packaged Electron app (create, finalize, PDF export, backup/restore) | Only a manual smoke-test document exists | Automated acceptance | P1-2 | Large | Not started |
| P3-2 | Accessibility test automation (axe) and `prefers-reduced-motion` support | No a11y regression protection | WCAG indicators measurable | P1-4, P1-5 | Medium | Not started |
| P3-3 | Windows code signing and a documented update/rollback path | SmartScreen warnings, no rollback story | Trusted installer, safe upgrades | none | Medium | Not started |
| P3-4 | Follow OS theme (`prefers-color-scheme`) | Minor UX | Theme default matches OS | none | Small | Not started |
| P3-5 | Virtualized tables, only if P2-6 shows large lists remain slow after paging | Optional | Smooth very large lists | P2-3, P2-6 | Medium | Not started |
| P3-6 | i18n scaffolding | Only if non-English UI is a requirement | Translatable strings | product decision | Large | Not started |
| P3-7 | Visual regression tests | Optional | Catches UI drift | P3-1 | Medium | Not started |
