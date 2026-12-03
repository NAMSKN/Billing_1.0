import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Download, Upload, AlertTriangle, FileCheck, RefreshCw, HelpCircle } from 'lucide-react';
import type { InvoiceDto, CompanyDto } from '@shared/dto';
import { unwrap } from '../lib/api';
import { rupees } from '../lib/format';
import { Button, Card, Select } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toast';
import { buildGstr1, isOutwardKind, returnPeriodOf } from '@shared/domain/gst/gstr1Builder';
import { buildGstr3bPayload } from '@shared/domain/gst/gstr3b';
import {
  parseGstr2bJson,
  reconcileGstr2b,
  type ReconciliationResult,
} from '@shared/domain/gst/gstr2b';
import { purchaseBooksForPeriod } from '@shared/domain/gst/gstr2bBooks';

function downloadFile(filename: string, content: string, mimeType = 'application/json') {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function toCsvLine(cells: (string | number | boolean | null | undefined)[]): string {
  return cells
    .map((c) => {
      const s = String(c ?? '').replace(/"/g, '""');
      return `"${s}"`;
    })
    .join(',');
}

export function GSTReturns() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<'gstr1' | 'gstr3b' | 'gstr2b' | 'guide'>('gstr1');
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [companyGstin, setCompanyGstin] = useState('');

  // Return period selection (month & year)
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth()); // 0-indexed
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());

  // GSTR-2B state
  const [twoBJson, setTwoBJson] = useState<string | null>(null);
  const [recoFilter, setRecoFilter] = useState<
    'all' | 'matched' | 'amount_mismatch' | 'books_only' | 'two_b_only'
  >('all');
  const [recoSearch, setRecoSearch] = useState('');

  const fetchData = () =>
    Promise.all([
      unwrap<InvoiceDto[]>(window.api.invoices.listSummaries()),
      unwrap<CompanyDto | null>(window.api.company.get()),
    ]);
  const applyData = ([invList, comp]: [InvoiceDto[], CompanyDto | null]) => {
    setInvoices(invList);
    if (comp?.gstin) setCompanyGstin(comp.gstin);
  };
  const loadFailed = () => toast.error('Failed to load data for GST returns');

  /** Refresh button. */
  const loadData = async () => {
    try {
      applyData(await fetchData());
    } catch {
      loadFailed();
    }
  };

  // Initial load; state is set only in the request's callbacks.
  const loadOnOpen = useEffectEvent(() => {
    fetchData().then(applyData, loadFailed);
  });

  useEffect(() => {
    loadOnOpen();
  }, []);

  // Return period MMYYYY, e.g. "082026".
  const fp = useMemo(() => {
    const mm = String(selectedMonth + 1).padStart(2, '0');
    return `${mm}${selectedYear}`;
  }, [selectedMonth, selectedYear]);

  // Finalized invoices of any kind dated in the period. Compared on the stored
  // YYYY-MM-DD string so the local timezone cannot shift an invoice's month.
  const periodAllInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) => inv.status === 'FINALIZED' && returnPeriodOf(inv.invoice_date) === fp,
      ),
    [invoices, fp],
  );

  // GSTR-1 covers outward supplies only (sales and job work, not purchases).
  const periodInvoices = useMemo(
    () => periodAllInvoices.filter((inv) => isOutwardKind(inv.kind)),
    [periodAllInvoices],
  );

  // One validated build drives the cards, the tables and every export.
  const gstr1 = useMemo(
    () => buildGstr1(invoices, { filerGstin: companyGstin, fp }),
    [invoices, companyGstin, fp],
  );
  const gstr1Data = gstr1.summary;

  const blockedMessage = (what: string): string =>
    `${what} blocked: ${gstr1.blocked[0]}${gstr1.blocked.length > 1 ? ` (+${gstr1.blocked.length - 1} more)` : ''}`;

  // Export GSTR-1 JSON
  const handleExportGstr1Json = () => {
    if (!gstr1.payload) {
      toast.error(blockedMessage('GSTR-1 export'));
      return;
    }
    const jsonStr = JSON.stringify(gstr1.payload, null, 2);
    downloadFile(`GSTR1_${gstr1.payload.gstin}_${fp}.json`, jsonStr);
    toast.success(`Exported GSTR-1 JSON for period ${fp}`);
  };

  // Export GSTR-3B JSON. Uses the same validated invoices as GSTR-1, so it is
  // blocked by the same problems.
  const handleExportGstr3bJson = () => {
    if (!gstr1.payload) {
      toast.error(blockedMessage('GSTR-3B export'));
      return;
    }

    const payload = buildGstr3bPayload({
      gstin: gstr1.payload.gstin,
      ret_period: fp,
      outwardTaxable: gstr1.outward,
      itcOther: {
        iamt: 0,
        camt: 0,
        samt: 0,
        csamt: 0,
      },
    });

    const jsonStr = JSON.stringify(payload, null, 2);
    downloadFile(`GSTR3B_${payload.gstin}_${fp}.json`, jsonStr);
    toast.success(`Exported GSTR-3B JSON for period ${fp}`);
  };

  // Export B2B CSV (registered buyers only, one row per invoice and rate).
  const handleExportB2bCsv = () => {
    if (!gstr1.payload) {
      toast.error(blockedMessage('B2B CSV export'));
      return;
    }
    if (gstr1.b2bRows.length === 0) {
      toast.info('No B2B invoices (buyers with a GSTIN) in this period');
      return;
    }
    const headers = [
      'GSTIN/UIN of Recipient',
      'Receiver Name',
      'Invoice Number',
      'Invoice Date',
      'Invoice Value',
      'Place of Supply',
      'Reverse Charge',
      'Invoice Type',
      'Rate',
      'Taxable Value',
      'Cess Amount',
    ];
    const rows: string[] = [toCsvLine(headers)];

    for (const r of gstr1.b2bRows) {
      const pos = r.posName ? `${r.pos}-${r.posName}` : r.pos;
      rows.push(
        toCsvLine([
          r.ctin,
          r.name,
          r.inum,
          r.idt,
          r.val.toFixed(2),
          pos,
          'N',
          'Regular',
          r.rt,
          r.txval.toFixed(2),
          '0',
        ]),
      );
    }

    downloadFile(`GSTR1_B2B_${fp}.csv`, rows.join('\n'), 'text/csv');
    toast.success('Downloaded B2B CSV');
  };

  // Handle GSTR-2B File upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        // readAsText always yields a string; guard the ArrayBuffer/null cases.
        const result = event.target?.result;
        const text = typeof result === 'string' ? result : '';
        setTwoBJson(text);
        toast.success(`Loaded GSTR-2B file: ${file.name}`);
      } catch {
        toast.error('Failed to parse 2B file. Ensure it is valid JSON from gst.gov.in');
      }
    };
    reader.readAsText(file);
  };

  // Books side of GSTR-2B: finalized purchase bills for the period, keyed by the
  // supplier's own bill number. Bills that can't be matched are listed, not dropped.
  const purchaseBooks = useMemo(() => purchaseBooksForPeriod(invoices, fp), [invoices, fp]);

  // Reconcile GSTR-2B when JSON is uploaded
  const recoResult: ReconciliationResult | null = useMemo(() => {
    if (!twoBJson) return null;
    try {
      const parsed: unknown = JSON.parse(twoBJson);
      const twoBItems = parseGstr2bJson(parsed);

      return reconcileGstr2b(purchaseBooks.records, twoBItems);
    } catch {
      return null;
    }
  }, [twoBJson, purchaseBooks]);

  const filteredRecoRows = useMemo(() => {
    if (!recoResult) return [];
    return recoResult.rows.filter((r) => {
      const matchStatus = recoFilter === 'all' || r.status === recoFilter;
      const q = recoSearch.toLowerCase();
      const matchSearch =
        !recoSearch ||
        r.supplierGstin.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });
  }, [recoResult, recoFilter, recoSearch]);

  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="GST Returns & Filing"
        description="Generate GSTR-1, GSTR-3B JSON exports for direct gst.gov.in portal upload, and reconcile GSTR-2B."
        actions={
          <div className="flex items-center gap-2">
            <Select
              className="w-36 text-xs h-9"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
            >
              {months.map((m, i) => (
                <option key={m} value={i}>
                  {m}
                </option>
              ))}
            </Select>
            <Select
              className="w-28 text-xs h-9"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
            >
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <Button variant="outline" size="sm" onClick={loadData}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
            </Button>
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex border-b border-border text-sm">
        <button
          onClick={() => setActiveTab('gstr1')}
          className={`px-4 py-2 font-medium border-b-2 -mb-px transition-colors ${
            activeTab === 'gstr1'
              ? 'border-accent text-accent'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          GSTR-1 (Outward Supplies)
        </button>
        <button
          onClick={() => setActiveTab('gstr3b')}
          className={`px-4 py-2 font-medium border-b-2 -mb-px transition-colors ${
            activeTab === 'gstr3b'
              ? 'border-accent text-accent'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          GSTR-3B (Tax Summary)
        </button>
        <button
          onClick={() => setActiveTab('gstr2b')}
          className={`px-4 py-2 font-medium border-b-2 -mb-px transition-colors ${
            activeTab === 'gstr2b'
              ? 'border-accent text-accent'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          GSTR-2B (Reconciliation)
        </button>
        <button
          onClick={() => setActiveTab('guide')}
          className={`px-4 py-2 font-medium border-b-2 -mb-px transition-colors ${
            activeTab === 'guide'
              ? 'border-accent text-accent'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Self-Filing Guide
        </button>
      </div>

      {/* ======================= GSTR-1 TAB ======================= */}
      {activeTab === 'gstr1' && (
        <div className="space-y-4">
          {/* Metric cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Period Outward Bills</div>
              <div className="text-xl font-bold mt-1 text-foreground">{periodInvoices.length}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Total Invoiced: {rupees(gstr1Data.grandTotal)}
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Total Taxable Value</div>
              <div className="text-xl font-bold mt-1 text-foreground">
                {rupees(gstr1Data.taxable)}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Outward Machining & Tooling
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Total Output Tax</div>
              <div className="text-xl font-bold mt-1 text-accent">{rupees(gstr1Data.totalTax)}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                IGST: {rupees(gstr1Data.igst)}
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-xs text-muted-foreground">CGST + SGST</div>
              <div className="text-xl font-bold mt-1 text-foreground">
                {rupees(gstr1Data.cgstSgst)}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Each: {rupees(gstr1Data.cgst)}
              </div>
            </Card>
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 p-3 rounded-lg border border-border">
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleExportGstr1Json}>
                <Upload className="h-3.5 w-3.5 mr-1" /> Download GSTR-1 JSON
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportB2bCsv}>
                <Download className="h-3.5 w-3.5 mr-1" /> B2B CSV
              </Button>
            </div>
            <div className="text-xs text-muted-foreground">
              Portal format: <strong>Schema v1.7</strong> (GST Offline Tool)
            </div>
          </div>

          {/* Blocking problems: exports stay disabled until these are fixed. */}
          {gstr1.blocked.length > 0 && (
            <Card className="border-warning/40 p-3" role="alert">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <div>
                  <p className="font-semibold text-foreground">
                    Exports are blocked for this period. Fix these first:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                    {gstr1.blocked.slice(0, 8).map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                  {gstr1.blocked.length > 8 && (
                    <p className="mt-1 text-muted-foreground">
                      and {gstr1.blocked.length - 8} more.
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Invoice Table */}
          <Card className="overflow-hidden">
            <div className="p-3 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Outward Invoices — B2B {gstr1Data.b2bCount} · B2CS {gstr1Data.b2csCount}
              </h3>
              <span className="text-xs text-muted-foreground">{periodInvoices.length} entries</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted text-muted-foreground font-medium border-b border-border">
                  <tr>
                    <th className="p-2.5">Invoice #</th>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Counterparty</th>
                    <th className="p-2.5">Buyer GSTIN</th>
                    <th className="p-2.5">Place of Supply</th>
                    <th className="p-2.5 text-right">Taxable</th>
                    <th className="p-2.5 text-right">IGST</th>
                    <th className="p-2.5 text-right">CGST</th>
                    <th className="p-2.5 text-right">SGST</th>
                    <th className="p-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {periodInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-6 text-center text-muted-foreground">
                        No outward invoices in {months[selectedMonth]} {selectedYear}.
                      </td>
                    </tr>
                  ) : (
                    periodInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-muted/30">
                        <td className="p-2.5 font-medium">{inv.invoice_number}</td>
                        <td className="p-2.5 text-muted-foreground">{inv.invoice_date}</td>
                        <td className="p-2.5">{inv.party_name || '—'}</td>
                        <td className="p-2.5 font-mono">{inv.party_gstin || 'Unregistered'}</td>
                        <td className="p-2.5">{inv.place_of_supply?.state_name || '—'}</td>
                        <td className="p-2.5 text-right">
                          {rupees(inv.totals?.total_taxable || '0')}
                        </td>
                        <td className="p-2.5 text-right">
                          {rupees(inv.totals?.total_igst || '0')}
                        </td>
                        <td className="p-2.5 text-right">
                          {rupees(inv.totals?.total_cgst || '0')}
                        </td>
                        <td className="p-2.5 text-right">
                          {rupees(inv.totals?.total_sgst || '0')}
                        </td>
                        <td className="p-2.5 text-right font-medium">
                          {rupees(inv.totals?.grand_total || '0')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* ======================= GSTR-3B TAB ======================= */}
      {activeTab === 'gstr3b' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 p-3 rounded-lg border border-border">
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={handleExportGstr3bJson}>
                <Upload className="h-3.5 w-3.5 mr-1" /> Download GSTR-3B JSON
              </Button>
            </div>
            <div className="text-xs text-muted-foreground">
              Direct upload for GST Portal &bull; Form GSTR-3B
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="p-3 border-b border-border">
              <h3 className="text-sm font-semibold">Table 3.1: Details of Outward Supplies</h3>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-muted text-muted-foreground font-medium border-b border-border">
                <tr>
                  <th className="p-2.5">Nature of Supply</th>
                  <th className="p-2.5 text-right">Taxable Value</th>
                  <th className="p-2.5 text-right">IGST</th>
                  <th className="p-2.5 text-right">CGST</th>
                  <th className="p-2.5 text-right">SGST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="p-2.5 font-medium">
                    (a) Outward taxable supplies (other than zero-rated, nil and exempted)
                  </td>
                  <td className="p-2.5 text-right">{rupees(gstr1Data.taxable)}</td>
                  <td className="p-2.5 text-right">{rupees(gstr1Data.igst)}</td>
                  <td className="p-2.5 text-right">{rupees(gstr1Data.cgst)}</td>
                  <td className="p-2.5 text-right">{rupees(gstr1Data.sgst)}</td>
                </tr>
                <tr>
                  <td className="p-2.5 font-medium">(b) Zero-rated supplies (Exports under LUT)</td>
                  <td className="p-2.5 text-right">{rupees('0')}</td>
                  <td className="p-2.5 text-right">{rupees('0')}</td>
                  <td className="p-2.5 text-right">{rupees('0')}</td>
                  <td className="p-2.5 text-right">{rupees('0')}</td>
                </tr>
                <tr>
                  <td className="p-2.5 font-medium">(c) Other outward supplies (Nil, Exempt)</td>
                  <td className="p-2.5 text-right">{rupees('0')}</td>
                  <td className="p-2.5 text-right text-muted-foreground" colSpan={3}>
                    N/A
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {/* ======================= GSTR-2B RECONCILIATION TAB ======================= */}
      {activeTab === 'gstr2b' && (
        <div className="space-y-4">
          <Card className="p-5 border-dashed border-2 border-border text-center">
            <Upload className="h-8 w-8 text-accent mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-foreground">
              Drop GSTR-2B JSON file here or browse
            </h4>
            <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
              Download your monthly GSTR-2B JSON from the GST Portal (Returns &gt; GSTR-2B &gt;
              Download JSON) to auto-match your purchases.
            </p>
            <div className="mt-3">
              <input
                type="file"
                accept=".json"
                id="gstr2b-file"
                className="hidden"
                onChange={handleFileUpload}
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
            {purchaseBooks.records.length} finalized purchase bill(s) in {months[selectedMonth]}{' '}
            {selectedYear} will be matched by supplier GSTIN and supplier bill number.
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
                  onClick={() => setRecoFilter('matched')}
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
                  onClick={() => setRecoFilter('amount_mismatch')}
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
                  onClick={() => setRecoFilter('books_only')}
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
                  onClick={() => setRecoFilter('two_b_only')}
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
                    {(
                      ['all', 'matched', 'amount_mismatch', 'books_only', 'two_b_only'] as const
                    ).map((f) => (
                      <button
                        key={f}
                        onClick={() => setRecoFilter(f)}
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
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Search invoice or GSTIN..."
                    className="h-8 text-xs px-2 rounded border border-input bg-surface"
                    value={recoSearch}
                    onChange={(e) => setRecoSearch(e.target.value)}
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
      )}

      {/* ======================= SELF-FILING GUIDE TAB ======================= */}
      {activeTab === 'guide' && (
        <Card className="p-6 space-y-4 text-xs">
          <div className="flex items-center gap-2 text-base font-semibold text-foreground">
            <HelpCircle className="h-5 w-5 text-accent" />
            <h3>Monthly GST Return Filing Checklist & Deadlines</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
              <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
                <FileCheck className="h-4 w-4 text-accent" />
                <span>Step 1: File GSTR-1 (By 11th of every month)</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Report outward sales to clients. Export the GSTR-1 JSON from the GSTR-1 tab above,
                log into <strong>gst.gov.in</strong>, navigate to{' '}
                <em>Returns &gt; GSTR-1 &gt; Prepare Offline</em>, upload the JSON, review the
                summary, and sign with DSC/EVC.
              </p>
            </div>

            <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
              <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
                <FileCheck className="h-4 w-4 text-accent" />
                <span>Step 2: Reconcile GSTR-2B (Between 12th–14th)</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Download GSTR-2B JSON from the GST portal and upload it into the GSTR-2B tab here.
                Review any suppliers who have not yet filed their returns before paying their
                balances.
              </p>
            </div>

            <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
              <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
                <FileCheck className="h-4 w-4 text-accent" />
                <span>Step 3: File GSTR-3B (By 20th of every month)</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Compare output tax liability against eligible Input Tax Credit (ITC). Pay the net
                tax due via challan (Net Banking/NEFT) and submit Form GSTR-3B.
              </p>
            </div>

            <div className="p-4 rounded-lg border border-border bg-muted/20 space-y-2">
              <div className="font-semibold text-foreground flex items-center gap-1.5 text-sm">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                <span>Late Fee Penalties</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                ₹50 per day (₹20 per day for NIL returns) for delayed filing of GSTR-1 or GSTR-3B,
                capped as per the CGST Amendment Act. Always file on or before the due date.
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
