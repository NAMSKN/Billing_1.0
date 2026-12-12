import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Download, Upload, AlertTriangle, RefreshCw } from 'lucide-react';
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
import { downloadFile, toCsvLine } from '../lib/download';
import { Gstr2bTab, type RecoFilter } from './gstReturns/Gstr2bTab';
import { GuideTab } from './gstReturns/GuideTab';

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
  const [recoFilter, setRecoFilter] = useState<RecoFilter>('all');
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
              aria-label="Return month"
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
              aria-label="Return year"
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
              <h2 className="text-sm font-semibold">
                Outward Invoices — B2B {gstr1Data.b2bCount} · B2CS {gstr1Data.b2csCount}
              </h2>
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
              <h2 className="text-sm font-semibold">Table 3.1: Details of Outward Supplies</h2>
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
        <Gstr2bTab
          recoResult={recoResult}
          recoFilter={recoFilter}
          onRecoFilterChange={setRecoFilter}
          recoSearch={recoSearch}
          onRecoSearchChange={setRecoSearch}
          filteredRecoRows={filteredRecoRows}
          purchaseBooks={purchaseBooks}
          periodLabel={`${months[selectedMonth]} ${selectedYear}`}
          onFileSelected={handleFileUpload}
        />
      )}

      {/* ======================= SELF-FILING GUIDE TAB ======================= */}
      {activeTab === 'guide' && <GuideTab />}
    </div>
  );
}
