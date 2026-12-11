# Dashboard: reference demo vs real app

Read-only investigation. Nothing in the repo was changed.

- Demo: `docs/lekka-app-demo.html` (662 lines, about 1.1 MB, one bundled build).
- Real Dashboard: `src/renderer/screens/Dashboard.tsx` (410 lines).
- Backing code: `src/main/app/reportService.ts`, `dashboard:report` in `src/shared/ipcContract.ts`, `DashboardReport` in `src/shared/reportDto.ts`.

## 1. Summary

The demo's bundled app screens are the real app's screens. The demo's `IF` nav array matches `BASE_NAV` in `src/renderer/App.tsx` item for item (15 entries, plus `STOCK_NAV` when inventory is on). All of those screens, including the OCR scanner, already exist in the real app.

Everything visually new in the demo's Dashboard sits in a hand-written vanilla-JS IIFE at the bottom of the file (lines 279-660, plus CSS at lines 40-174). The IIFE injects `#q-panel` directly after the "Dashboard" `<h1>` header. The original React dashboard (KPI cards, charts, Best/Least Selling, Low Stock, Top Customers) stays below it. The real app has **none** of the injected panel, the brand mark, the steam toast, the printer or the light-mode texture.

| Demo item | Real app | Status |
|---|---|---|
| Hero: "₹X is still out in the yard", date, customer count, average age | none | Missing |
| Collection controller (PV/SV Doto LED readouts, terms stepper 30/60/90, lamps, "Over terms" indicator) | none | Missing |
| Printer lamp + "Print day slip" / "Tear off slip" paper slip | none (only PDF and thermal receipt printing for invoices) | Missing |
| "Who owes you" ranked list: Overdue/All toggle, bead strips, legend, per-customer "Copy reminder" | none | Missing |
| Quick GST calculator (amount, 5/12/18/28%, same/other state, odometer total, CGST/SGST/IGST split bar) | none | Missing |
| Ageing timeline with dots and band filters | not rendered in the demo either (see 3.1) | Dead code in demo |
| Lekka brand mark in the sidebar | "Moulder / GST Billing" with a `ReceiptIndianRupee` icon (`App.tsx` lines 152-160) | Different |
| Steam / "quenched and finalized" toast | none | Missing |
| Graphite sidebar and brushed-steel background in light mode | none | Missing |
| Narrow-window top-bar sidebar layout (`@media`, lines ~88-102) | none | Missing |
| KPI cards, charts, Best/Least Selling, Low Stock, Top Customers | present | Equivalent, but see 2.9 for colour |

This explains the user's report that the background texture, the printer and other sections "were not created". Step 1 (tokens, fonts) is in the repo. Step 2 (the components) is not built.

## 2. Evidence: demo section vs real app

### 2.1 Hero and "out in the yard" headline
- Demo: `render(panel)` builds `<section class="q-hero">` with the long date (`Intl.DateTimeFormat('en-IN')`), the headline `inr(d.total) + ' is still out in the yard'` (or "Every finalized invoice is paid"), and a line with the customer count and PV days.
- Data in `load()` (lines ~306-323): calls `window.api.invoices.listSummaries()`, keeps invoices where `kind !== 'PURCHASE' && status === 'FINALIZED' && Number(outstanding) > 0`. `pv` is the amount-weighted average age: `Σ(amt × age) / Σ amt`, rounded.
- Real: `Dashboard.tsx` has no hero. It has `PageHeader` ("Dashboard" and "Live analytics from your finalized invoices and catalogue.") with Refresh and New Invoice buttons. The demo keeps the same header (the panel is inserted after it).
- The real data source exists. `InvoiceDto` in `src/shared/dto.ts` (about lines 150-170) has `party_name?`, `outstanding?`, `kind`, `status` and `invoice_date`. `ipc-handlers.ts` (lines ~238 and ~252) fills `outstanding` from `paymentService.outstandingForInvoice`. So a future component could use `window.api.invoice.listSummaries()` with no main-process change. This is a factual note, not a recommendation.

### 2.2 Collection controller
- Demo: a `.q-ctl` panel (dark gradient, `.q-lcd`, `.q-led` using the Doto font). PV shows in orange `#FF6A3D` with a 0 to PV count-up. SV (credit terms) shows in green. Up/down `.q-key` buttons step `TERMS = [30, 60, 90]`, default 30. Lamps show "Over terms" or "Within terms". A `role="status"` line says "₹X is past your N-day terms."
- Real: nothing. The only related pieces are the Doto font import (`src/renderer/main.tsx`: `@fontsource/doto/900.css`) and the `--font-led` token (`index.css` line 72). Nothing uses them yet.
- Credit terms are in-memory in the demo (`S.sv`). The real app has no persisted setting for them.

### 2.3 Printer and day slip
- Demo: a "Print day slip" button runs a CSS `clip-path` animation. A paper `#q-slip` slides out below the controller. It shows Invoiced today, Finalized today, Drafts waiting, Past N days and Total outstanding. "Tear off slip" and Escape dismiss it. It does not call real printing.
- "Invoiced today" is the sum of `totals.grand_total` for today's finalized invoices. "Drafts waiting" counts `status === 'DRAFT'`.
- Real: absent. No `slip`, `printer` or `day slip` string exists in `src/renderer`.

### 2.4 Who owes you
- Demo: `updateOwe(panel, mode)` (lines ~450-488) groups open invoices by party. It has an Overdue/All toggle (`data-view`), a summary line ("₹X overdue from N customers"), a legend ("Each bead is about ₹unit", bucket colours), and a `<ul class="q-owe">`. Each row shows the party name, the invoice count and oldest age, a bead strip (one bead per `unit`, coloured by age class 0-3), the amount, and a "Copy reminder" button. Rows are animated with FLIP and WAAPI. `beadUnit()` picks a unit from 5k to 500k so the largest row has 12 beads or fewer.
- "Copy reminder" writes a plain-text message (`Hello <party>, ... is due: <no> dated <date>: <amount>`) to the clipboard, with an `execCommand` fallback.
- Real: absent. The closest items are:
  - `Top Customers` (`Dashboard.tsx`, bottom card), which ranks by billed grand total, not by what is owed.
  - The `Receivables` KPI card.
  - The "Party Outstanding & Aging Matrix" screen (`PartyOutstandingReport.tsx`, nav `aging`), which has aging buckets and Excel export.
  - `src/renderer/lib/whatsapp.ts` and `invoiceShare.ts` for sharing invoices (online-mode only), which is not a reminder text.
- Different semantics: the real `Receivables` KPI (`reportService.ts` lines ~107-115) adds the full `grand` total for UNPAID and PARTIAL invoices. The demo uses the allocation-derived `outstanding`. A partly paid invoice therefore counts differently.

### 2.5 Ageing timeline and band filters
- Demo CSS exists (`.q-tl`, `.q-zone`, `.q-terms`, `.q-dot`, `.q-axis`, lines 131-153). JS has `timeline(d)`, `bandOf`, `xOf`, `bandTable(b)` and click handlers for `data-dot` and `data-band`.
- None of these is called. A scan of the script shows `timeline(`, `oweList(` and `bandTable(` each appear once, as the definition. `render()` never emits `.q-tl`, `.q-axis` or `[data-band]`. The "Who owes you" list notes "plain ranked list", and the beads replaced the timeline.
- So the draggable/clickable timeline the brief describes is **not rendered by the demo**. It is leftover code. Draggable behaviour does not exist anywhere in the script, only click and focus.
- Real: absent. The `aging` screen has aging buckets as a table, not a timeline.

### 2.6 Quick GST
- Demo: an amount field (default `10000`), rate buttons 5/12/18/28, a same-state/other-state toggle. It shows "You collect" as an odometer digit-strip total, a tax line ("Includes ₹X GST, split between centre and state"), and a breakdown bar and rows: Taxable value, CGST/SGST (half rate each) or IGST, Invoice total. "Nothing is saved." The `gst()` function (line ~340) treats the typed amount as pre-tax and computes the tax from it.
- Real: absent from the renderer. GST logic lives in `src/shared/domain` (the single calculation engine, DECISIONS D-006). The demo's version is a separate JS float computation, which conflicts with the real rules (see section 5).

### 2.7 Brand mark
- Demo: `ensureBrand()` injects a `.q-brand` SVG gradient mark, "Lekka" in Fraunces with the Kannada "ಲೆಕ್ಕ" in `#F2B94B`, and the tagline "Keep your lekka right." It replaces the first sidebar block. Its CSS hides the original children.
- Real: `App.tsx` lines 152-160 still show "Moulder" and "GST Billing" with a `ReceiptIndianRupee` icon on `bg-accent`. The `--brand-*` tokens and `--font-display` / `--font-kannada` exist in `index.css` but no component uses them.

### 2.8 Steam / finalize toast
- Demo: `boot()` wraps `window.api.invoices.finalize`. On `r.ok` it calls `steam(number)`. That appends `#q-steam`, three radial-gradient puffs and a pill "INV-… quenched and finalized", removed after 2.4 s. Reduced motion shows only the pill.
- Real: `InvoiceEditor.tsx` has a `finalize` function (line 324) that uses the shared `Toast`. There is no steam. The real IPC is `invoice:finalize` and the preload path is `window.api.invoice…`. The demo wraps `window.api.invoices.finalize`, so the demo's mock API naming differs from the real preload. Check `src/preload` before reusing the wrapper idea.

### 2.9 Theme, texture and charts
- `src/renderer/lib/theme.ts` already defaults to dark and has the `theme-switching` guard. `index.css` already defines the tokens, with `:root` as "Quench daylight" and `.dark`.
- Demo-only CSS (lines 104-120) that the real app lacks:
  - Light-mode graphite sidebar (`html:not(.dark) #root aside.w-60{...}`).
  - The brushed-steel texture on `#root .flex.h-full.bg-background`: a `repeating-linear-gradient(90deg, rgb(255 255 255/.18) 0 1px, transparent 1px 3px)` plus an ember radial gradient.
  - `.shadow-soft` light highlights, a `main h1` colour, and a `bg-accent` "button depth" shadow.
  - Recharts overrides that force bar and line colours to `hsl(var(--accent))`.
- Real `Dashboard.tsx` hardcodes `const ACCENT = '#4f46e5'` (indigo) and `MUTED = '#94a3b8'` for both charts (bars, line, dots) and `MiniBars` uses `bg-accent/50`. The charts therefore stay **indigo** while the rest of the theme is orange. The demo hides this with the CSS overrides, which is why the demo's charts look orange. This is a concrete visible difference on the real Dashboard today.
- Tooltip style in the real file already uses `hsl(var(--surface))` and `--border`.

### 2.10 Responsive layout
- The demo has a `@media` block (lines ~88-102) that turns the sidebar into a top bar and forces grids to one column. The real app has a fixed `w-60` sidebar and `grid-cols-4/2/3` with no breakpoints. This is probably for the demo's browser use and not an Electron concern.

## 3. Demo-only observations

1. The aging timeline is dead code in the demo (2.5).
2. The demo panel reads data through `window.api.invoices.listSummaries()` and `invoices.finalize`. The real preload exposes `invoice:*` channels (`ipcContract.ts` lines 147-153). This difference comes from the demo's mock API in `src/demo/mockApi.ts` and the build in `scripts/build-demo.mjs`.
3. The panel depends on DOM-selector hacks (`#root aside.w-60 > div:first-child`, finding the `h1` whose text is "Dashboard"). They only work on the minified bundle, so a real implementation would be React components instead.
4. The file has Windows-1252/UTF-8 mojibake in the output of this tool (for example `â‚¹`). That is the console encoding, not necessarily the file.

## 4. Other screens in the demo's nav vs the real app

The demo's `IF` array (line 246) and the real `BASE_NAV` (`App.tsx` lines 82-97) are identical:

| Nav item | Demo | Real app (screen file) |
|---|---|---|
| Dashboard | yes | yes (`Dashboard.tsx`) |
| Invoices | yes | yes (`InvoiceHistory.tsx`, `InvoiceEditor.tsx`) |
| Purchase Bills | yes | yes (`PurchaseBillsScreen.tsx`) |
| GST Returns | yes | yes (`GSTReturns.tsx`) |
| Orders | yes | yes (`OrderHistory.tsx`, `OrderEditor.tsx`) |
| Delivery Challans | yes | yes (`ChallanHistory.tsx`, `ChallanEditor.tsx`) |
| Receipts / Payments | yes | yes (`PaymentHistory.tsx`, `PaymentEditor.tsx`) |
| Customers / Vendors | yes | yes (`Parties.tsx`, `PartyEditor.tsx`) |
| Products / Services | yes | yes (`Products.tsx`, `ProductEditor.tsx`, `ProductView.tsx`) |
| Manufacturing (BOM) | yes | yes (`Manufacturing.tsx`) |
| Cash Book | yes | yes (`CashBook.tsx`) |
| Party Aging Matrix | yes | yes (`PartyOutstandingReport.tsx`) |
| Cost Centres | yes | yes (`CostCentres.tsx`) |
| Settings | yes | yes (`Settings.tsx`) |
| Manage Stock (when inventory is on) | yes | yes (`ManageStock.tsx`) |
| Purchase-bill OCR scanner | yes (modal in the bundle, creates a purchase draft) | yes (`BillOcrModal.tsx`) |

Nothing in the demo's navigation is missing from the real app. Screens beyond the dashboard layer were not compared line by line, only by identity of the bundled build.

## 5. Scope notes (context only)

- `docs/PRODUCT_REQUIREMENTS.md` (line ~1610) lists the Dashboard as New Invoice, Recent invoices, Quick search and Basic counts. The real Dashboard is already broader than that (KPIs, charts, analytics), so the document lags the code. No document mentions a collection controller, day slip, beads, Quick GST, steam or the Lekka brand. `DECISIONS.md` has D-031 (dashboard low-stock) only.
- `docs/OPEN_QUESTIONS.md` has no entry for these either.
- Rules that the demo's panel would need to meet if built for real: money must use `Money`/`Decimal` and never JS `number` (coding-standards), and no GST calculation may sit in React components (D-006, architecture rules). The demo's `gst()`, `pv` and bead maths use floats and `Math.round`.
- An "ageing" or "payment reminder" text does not conflict with offline-first as long as it only copies to the clipboard. The demo's WhatsApp-style text is clipboard-only.
- The demo mock invents data. `src/demo/**` is demo scaffolding, not product scope.

## 6. Conclusions

1. Missing from the real Dashboard: hero, Collection controller, day slip and printer lamp, Who owes you with beads and copy-reminder, Quick GST, steam toast, Lekka brand in the sidebar, light-mode graphite sidebar and steel texture.
2. Different: chart colours (hardcoded indigo `ACCENT`), sidebar branding ("Moulder"), receivable maths (grand total vs allocation-derived outstanding).
3. Equivalent: all nav screens, KPI cards, charts, Best/Least Selling, Low Stock and Top Customers.
4. The demo's aging timeline is not shown by the demo, so there is nothing to compare there.

## 7. Recommendations (not implemented)

- Replace `ACCENT = '#4f46e5'` and `MUTED` in `Dashboard.tsx` with `hsl(var(--accent))` / `hsl(var(--muted-foreground))`. This is a small fix with no scope impact.
- If the user wants the new pieces, build them as React components under `src/renderer` and take data from `window.api.invoice.listSummaries()`. Put PV, bead counts and the GST split in `src/shared/domain` with Decimal and unit tests, as the testing rules require. Record the new dashboard scope in `DECISIONS.md`, since `PRODUCT_REQUIREMENTS.md` does not cover it.
- Port the CSS from the demo's `<style>` blocks (lines 40-174) into `index.css` or Tailwind layers. They hold the texture, the controller styling and the brand.
