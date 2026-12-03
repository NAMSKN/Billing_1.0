# Manual Smoke-Test Checklist

**Purpose:** A manual check of the Electron app on Windows, covering what automated tests can't: the real window, Windows dialogs, printing, the packaged build, and OS events. Tick each item; note anything unexpected under Findings.

**Build under test:** Electron + React + TypeScript (DECISIONS D-038). Automated coverage: `npm test` (Vitest, 350+ tests). Those tests don't replace this checklist.

---

## How to run

Development (from the project root):

```
npm run rebuild:electron   # native SQLite module for Electron (after npm test)
npm run dev
```

Packaged build:

```
npm run dist               # produces release\MoulderBilling-Setup-<version>.exe
```

Install it and run **Moulder Billing** from the Start menu. Run sections 1 to 12 in dev at least once, and sections 1, 9, 10 and 11 again in the packaged build: those depend on packaging (file:// loading, CSP, DevTools, OCR assets).

User data lives in Electron's per-user `userData` folder (under `%APPDATA%`), in a `MoulderBilling` subfolder: `billing.sqlite3`, `backups\`, `exports\`, `previews\`, `assets\`, `logs\`.

---

## 1. Startup and single instance

| #   | Step                                          | Expected result                                                                     | ☐   |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------- | --- |
| 1.1 | Start the app with networking disabled.       | Window opens on the Dashboard; no error. Works fully offline.                       | ☐   |
| 1.2 | Start the app a second time while it is open. | No second window; the first window comes to the front.                              | ☐   |
| 1.3 | Packaged build: press Ctrl+Shift+I and F12.   | Developer tools do not open.                                                        | ☐   |
| 1.4 | After first start, open the data folder.      | `billing.sqlite3` exists; `backups\daily-<today>` was created with `manifest.json`. | ☐   |

## 2. Company, customers, vendors, products

| #   | Step                                                             | Expected result                  | ☐   |
| --- | ---------------------------------------------------------------- | -------------------------------- | --- |
| 2.1 | Settings: enter company name, address, state, GSTIN; save.       | Saved; invalid GSTIN is flagged. | ☐   |
| 2.2 | Add a customer and a vendor (with GSTIN) in Customers / Vendors. | Both listed; search finds them.  | ☐   |
| 2.3 | Add a product with HSN and tax rate.                             | Listed in Products / Services.   | ☐   |

## 3. Sales invoice lifecycle

| #   | Step                                                     | Expected result                                                                         | ☐   |
| --- | -------------------------------------------------------- | --------------------------------------------------------------------------------------- | --- |
| 3.1 | New Sales Invoice; pick customer; add lines; Save draft. | Draft saved; live totals shown.                                                         | ☐   |
| 3.2 | Reproduce golden invoice 043 totals.                     | Taxable ₹12,280.00; CGST ₹1,105.20; SGST ₹1,105.20; round-off −₹0.40; total ₹14,490.00. | ☐   |
| 3.3 | Finalize.                                                | Gets an `SE/...` number; fields become read-only.                                       | ☐   |
| 3.4 | Preview PDF, then Export PDF.                            | Preview opens in the PDF viewer; Export asks where to save via a Windows dialog.        | ☐   |
| 3.5 | Cancel a finalized invoice with a reason.                | Status Cancelled; number kept.                                                          | ☐   |
| 3.6 | Duplicate an invoice.                                    | A new draft with no number.                                                             | ☐   |

## 4. Purchase bills and supplier bill number

| #   | Step                                                                              | Expected result                                                                                                                  | ☐   |
| --- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --- |
| 4.1 | New Purchase Invoice; pick vendor; leave supplier bill no./date empty; Finalize.  | Blocked: supplier bill number and date are required.                                                                             | ☐   |
| 4.2 | Enter supplier bill no. and date; Finalize.                                       | Gets a `PB/...` number. Purchase Bills list shows the supplier bill no. above the PB number.                                     | ☐   |
| 4.3 | Purchase Bills: totals cards.                                                     | Total, tax and unpaid amounts are real (not ₹0).                                                                                 | ☐   |
| 4.4 | Scan Bill (OCR) with a clear bill image; Apply. **Repeat in the packaged build.** | A purchase draft opens with vendor (matched by GSTIN), supplier bill no./date and lines; anything unread is listed in a message. | ☐   |

## 5. GST returns

| #   | Step                                                                  | Expected result                                                                           | ☐   |
| --- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --- |
| 5.1 | GSTR-1 for a month with finalized sales.                              | Cards show totals; B2B and B2CS counts.                                                   | ☐   |
| 5.2 | Remove the company GSTIN, or leave a line without HSN; try to export. | Export blocked; the reasons are listed.                                                   | ☐   |
| 5.3 | Download GSTR-1 JSON and GSTR-3B JSON.                                | Files contain your GSTIN and real invoice numbers; no sample values.                      | ☐   |
| 5.4 | GSTR-2B: load a 2B JSON.                                              | Purchase bills match on supplier GSTIN + supplier bill no.; unmatchable bills are listed. | ☐   |

## 6. Receipts, payments and aging

| #   | Step                                                                | Expected result                    | ☐   |
| --- | ------------------------------------------------------------------- | ---------------------------------- | --- |
| 6.1 | Record a receipt and confirm an allocation against a sales invoice. | Invoice becomes Partial or Paid.   | ☐   |
| 6.2 | Party Aging Matrix: receivables and payables.                       | Shows real open balances by month. | ☐   |

## 7. Cost centres and cash book

| #   | Step                                                              | Expected result                                                          | ☐   |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------ | --- |
| 7.1 | Create a cost centre; archive another.                            | Both work; archived one shows as Archived.                               | ☐   |
| 7.2 | Tag a finalized invoice with a cost centre in the invoice screen. | Saved straight away; the Cost Centres report shows it under that centre. | ☐   |
| 7.3 | Cash Book: add money in and money out.                            | Running balance correct; zero or negative amounts are refused.           | ☐   |

## 8. Thermal receipt

| #   | Step                               | Expected result                                                                                               | ☐   |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------- | --- |
| 8.1 | Finalized invoice → Print Thermal. | Receipt shows your company name, address and GSTIN from the invoice, and exact line amounts (after discount). | ☐   |
| 8.2 | Print Receipt (58 mm and 80 mm).   | Only the receipt prints, at the chosen width; a long receipt is not cut off.                                  | ☐   |

## 9. App Lock

| #   | Step                                                                 | Expected result                                                     | ☐   |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------- | --- |
| 9.1 | Settings: set a PIN. Restart the app.                                | Lock screen; nothing loads behind it.                               | ☐   |
| 9.2 | Enter 5 wrong PINs.                                                  | Attempts paused for 30 seconds; restarting doesn't reset the pause. | ☐   |
| 9.3 | Change and disable the PIN.                                          | Both need the current PIN.                                          | ☐   |
| 9.4 | Start editing an invoice; click **Lock now** in the sidebar; unlock. | The edit is still there.                                            | ☐   |
| 9.5 | Set auto-lock to 1 minute; leave the computer idle.                  | Locks within about 75 seconds; moving the mouse doesn't unlock it.  | ☐   |
| 9.6 | Press Win+L, then sign back in to Windows.                           | The app is locked.                                                  | ☐   |

## 10. Online mode

| #    | Step                                            | Expected result                                       | ☐   |
| ---- | ----------------------------------------------- | ----------------------------------------------------- | --- |
| 10.1 | With Online mode off.                           | No WhatsApp buttons anywhere.                         | ☐   |
| 10.2 | Turn Online mode on; share a finalized invoice. | WhatsApp opens in the browser with your company name. | ☐   |
| 10.3 | Disconnect the network.                         | WhatsApp buttons show "no internet" and are disabled. | ☐   |

## 11. Backup and restore

| #    | Step                                     | Expected result                                                                                                                                    | ☐   |
| ---- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 11.1 | Settings: Create backup; Show in folder. | A `backup-...` folder with `billing.sqlite3` and `manifest.json`; Explorer opens it.                                                               | ☐   |
| 11.2 | Restore that backup.                     | App restarts with the restored data; a `safety-...` backup of the previous data exists; the next invoice number does not reuse one already issued. | ☐   |

## 12. Error handling

| #    | Step                                                                                                                           | Expected result                                                                                       | ☐   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | --- |
| 12.1 | Close the app, rename `billing.sqlite3` to make it unreadable (for example replace it with an empty text file), start the app. | Screens show "Could not load data" with Retry instead of a blank window. Restore the file afterwards. | ☐   |

---

## Findings

Record bugs, crashes, wrong values or confusing behaviour here, with the step number.
