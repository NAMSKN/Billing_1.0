import { Upload, AlertTriangle } from 'lucide-react';
import { rupees } from '../../lib/format';
import { Card } from '../../components/ui';
import type { ReconciliationResult } from '@shared/domain/gst/gstr2b';
import type { purchaseBooksForPeriod } from '@shared/domain/gst/gstr2bBooks';

export type RecoFilter = 'all' | 'matched' | 'amount_mismatch' | 'books_only' | 'two_b_only';

interface Gstr2bTabProps {
  recoResult: ReconciliationResult | null;
  recoFilter: RecoFilter;
  onRecoFilterChange: (filter: RecoFilter) => void;
  recoSearch: string;
  onRecoSearchChange: (search: string) => void;
  filteredRecoRows: ReconciliationResult['rows'];
  purchaseBooks: ReturnType<typeof purchaseBooksForPeriod>;
  /** e.g. "August 2026" */
  periodLabel: string;
  onFileSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

/** GSTR-2B upload and reconciliation against the finalized purchase bills. */
export function Gstr2bTab({
  recoResult,
  recoFilter,
  onRecoFilterChange,
  recoSearch,
  onRecoSearchChange,
  filteredRecoRows,
  purchaseBooks,
  periodLabel,
  onFileSelected,
}: Gstr2bTabProps) {
  return (
    <div className="space-y-4">
      <Card className="p-5 border-dashed border-2 border-border text-center">
        <Upload className="h-8 w-8 text-accent mx-auto mb-2" />
        <h4 className="text-sm font-semibold text-foreground">
          Drop GSTR-2B JSON file here or browse
        </h4>
        <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
          Download your monthly GSTR-2B JSON from the GST Portal (Returns &gt; GSTR-2B &gt; Download
          JSON) to auto-match your purchases.
        </p>
        <div className="mt-3">
          <input
            type="file"
            accept=".json"
            id="gstr2b-file"
            className="hidden"
            onChange={onFileSelected}
          />
          <label
            htmlFor="gstr2b-file"
            className="inline-flex items-center justify-center rounded-md font-medium transition-colors border border-input bg-surface hover:bg-muted text-foreground h-8 px-3 text-xs gap-1.5 cursor-pointer"
          >
            Select JSON File
          </label>
        </div>
      </Card>

      <p className="text-xs text-muted-foreground">
        {purchaseBooks.records.length} finalized purchase bill(s) in {periodLabel} will be matched
        by supplier GSTIN and supplier bill number.
      </p>

      {purchaseBooks.skipped.length > 0 && (
        <Card className="border-warning/40 p-3" role="alert">
          <div className="flex items-start gap-2 text-xs">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div>
              <p className="font-semibold text-foreground">
                These purchase bills cannot be matched and are left out:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                {purchaseBooks.skipped.slice(0, 8).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              {purchaseBooks.skipped.length > 8 && (
                <p className="mt-1 text-muted-foreground">
                  and {purchaseBooks.skipped.length - 8} more.
                </p>
              )}
            </div>
          </div>
        </Card>
      )}

      {recoResult && (
        <div className="space-y-4">
          {/* Metric summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card
              onClick={() => onRecoFilterChange('matched')}
              className={`p-3 cursor-pointer border-l-4 border-l-success transition-colors ${
                recoFilter === 'matched' ? 'ring-2 ring-success' : ''
              }`}
            >
              <div className="text-xs text-muted-foreground">Matched</div>
              <div className="text-lg font-bold text-success mt-0.5">
                {recoResult.summary.matchedCount} bills
              </div>
              <div className="text-[11px] text-muted-foreground">
                Tax: {rupees(String(recoResult.summary.matchedTax))}
              </div>
            </Card>

            <Card
              onClick={() => onRecoFilterChange('amount_mismatch')}
              className={`p-3 cursor-pointer border-l-4 border-l-amber-500 transition-colors ${
                recoFilter === 'amount_mismatch' ? 'ring-2 ring-amber-500' : ''
              }`}
            >
              <div className="text-xs text-muted-foreground">Amount Mismatch</div>
              <div className="text-lg font-bold text-amber-500 mt-0.5">
                {recoResult.summary.amountMismatchCount} bills
              </div>
              <div className="text-[11px] text-muted-foreground">Value difference</div>
            </Card>

            <Card
              onClick={() => onRecoFilterChange('books_only')}
              className={`p-3 cursor-pointer border-l-4 border-l-danger transition-colors ${
                recoFilter === 'books_only' ? 'ring-2 ring-danger' : ''
              }`}
            >
              <div className="text-xs text-muted-foreground">Books Only (At Risk)</div>
              <div className="text-lg font-bold text-danger mt-0.5">
                {recoResult.summary.booksOnlyCount} bills
              </div>
              <div className="text-[11px] text-muted-foreground">
                Tax: {rupees(String(recoResult.summary.atRiskTax))}
              </div>
            </Card>

            <Card
              onClick={() => onRecoFilterChange('two_b_only')}
              className={`p-3 cursor-pointer border-l-4 border-l-sky-500 transition-colors ${
                recoFilter === 'two_b_only' ? 'ring-2 ring-sky-500' : ''
              }`}
            >
              <div className="text-xs text-muted-foreground">2B Only (Unclaimed)</div>
              <div className="text-lg font-bold text-sky-500 mt-0.5">
                {recoResult.summary.twoBOnlyCount} bills
              </div>
              <div className="text-[11px] text-muted-foreground">
                Tax: {rupees(String(recoResult.summary.unclaimedTax))}
              </div>
            </Card>
          </div>

          {/* Filter and Table */}
          <Card className="overflow-hidden">
            <div className="p-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium mr-1">Filter:</span>
                {(['all', 'matched', 'amount_mismatch', 'books_only', 'two_b_only'] as const).map(
                  (f) => (
                    <button
                      key={f}
                      onClick={() => onRecoFilterChange(f)}
                      className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                        recoFilter === f
                          ? 'bg-accent text-accent-foreground'
                          : 'bg-muted text-muted-foreground hover:bg-muted/80'
                      }`}
                    >
                      {f === 'all'
                        ? 'All'
                        : f === 'matched'
                          ? 'Matched'
                          : f === 'amount_mismatch'
                            ? 'Mismatch'
                            : f === 'books_only'
                              ? 'Books Only'
                              : '2B Only'}
                    </button>
                  ),
                )}
              </div>
              <input
                type="text"
                placeholder="Search invoice or GSTIN..."
                className="h-8 text-xs px-2 rounded border border-input bg-surface"
                value={recoSearch}
                onChange={(e) => onRecoSearchChange(e.target.value)}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted text-muted-foreground font-medium border-b border-border">
                  <tr>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Supplier GSTIN</th>
                    <th className="p-2.5">Supplier Name</th>
                    <th className="p-2.5">Invoice #</th>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5 text-right">Books Taxable</th>
                    <th className="p-2.5 text-right">2B Taxable</th>
                    <th className="p-2.5 text-right">Books Tax</th>
                    <th className="p-2.5 text-right">2B Tax</th>
                    <th className="p-2.5 text-center">ITC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredRecoRows.map((r, i) => (
                    <tr key={i} className="hover:bg-muted/30">
                      <td className="p-2.5 font-medium">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            r.status === 'matched'
                              ? 'bg-success/20 text-success'
                              : r.status === 'amount_mismatch'
                                ? 'bg-amber-500/20 text-amber-600'
                                : r.status === 'books_only'
                                  ? 'bg-danger/20 text-danger'
                                  : 'bg-sky-500/20 text-sky-600'
                          }`}
                        >
                          {r.status === 'matched'
                            ? 'Matched'
                            : r.status === 'amount_mismatch'
                              ? 'Mismatch'
                              : r.status === 'books_only'
                                ? 'Books Only'
                                : '2B Only'}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono">{r.supplierGstin}</td>
                      <td className="p-2.5">{r.supplierName}</td>
                      <td className="p-2.5 font-medium">{r.invoiceNumber}</td>
                      <td className="p-2.5 text-muted-foreground">{r.invoiceDate}</td>
                      <td className="p-2.5 text-right">{rupees(String(r.bookTaxable))}</td>
                      <td className="p-2.5 text-right">{rupees(String(r.twoBTaxable))}</td>
                      <td className="p-2.5 text-right">{rupees(String(r.bookTax))}</td>
                      <td className="p-2.5 text-right">{rupees(String(r.twoBTax))}</td>
                      <td className="p-2.5 text-center font-semibold">
                        {r.itcAvailable === false ? (
                          <span className="text-danger">No</span>
                        ) : (
                          <span className="text-success">Yes</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
