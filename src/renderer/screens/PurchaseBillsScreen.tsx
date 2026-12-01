import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Wand2, Eye } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Button, Card, Input, Select } from '../components/ui';
import { StatusBadge, PaymentBadge } from '../components/badges';
import { rupees, formatDate } from '../lib/format';
import { BillOcrModal } from './BillOcrModal';
import { ParsedBill, CatalogProduct } from '../../shared/domain/purchaseOcr';
import { invoiceTax, isPurchase, purchaseSummary } from '@shared/domain/invoiceReports';
import type { InvoiceDto } from '@shared/dto';
import type { ProductDto } from '@shared/productDto';
import type { PartyDto } from '@shared/partyDto';
import { unwrap, errorMessage } from '../lib/api';
import { purchaseDraftFromOcr } from '../lib/invoiceDraft';
import { useToast } from '../components/Toast';

export const PurchaseBillsScreen: React.FC<{
  onOpenPurchase: (id: string) => void;
  onNewPurchase: () => void;
}> = ({ onOpenPurchase, onNewPurchase }) => {
  const toast = useToast();
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [isOcrOpen, setIsOcrOpen] = useState<boolean>(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [invRes, prodRes] = await Promise.all([
        window.api.invoices.listSummaries({}),
        window.api.products.list({}),
      ]);

      if (invRes.ok) {
        setInvoices((invRes.data as InvoiceDto[]).filter((i) => isPurchase(i)));
      }

      // products.list returns an array of ProductDto.
      if (prodRes.ok) {
        const prods = (prodRes.data as ProductDto[]).map((p) => ({
          id: p.id,
          name: p.name,
          hsn: p.hsn_sac_code,
          taxPercent: Number(p.tax_rate),
        }));
        setCatalog(prods);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredPurchases = useMemo(() => {
    return invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchesNum =
          (inv.invoice_number || '').toLowerCase().includes(q) ||
          (inv.supplier_bill_number || '').toLowerCase().includes(q);
        const matchesParty = (inv.party_name || '').toLowerCase().includes(q);
        if (!matchesNum && !matchesParty) return false;
      }
      return true;
    });
  }, [invoices, statusFilter, search]);

  // Finalized bills only; drafts and cancelled bills carry no amounts.
  const summary = useMemo(() => purchaseSummary(invoices), [invoices]);

  // Build one complete PURCHASE draft from the OCR result, save it, then open it
  // in the editor for review. Nothing is saved if the save fails.
  const handleApplyOcr = async (parsed: ParsedBill) => {
    try {
      const vendors = await unwrap<PartyDto[]>(
        window.api.parties.list({ role: 'VENDOR', includeArchived: false }),
      );
      const { draft, notes } = purchaseDraftFromOcr(parsed, vendors);
      await unwrap(window.api.invoices.saveDraft(draft));
      setIsOcrOpen(false);
      if (notes.length > 0) toast.info(`Draft created. Please check: ${notes.join(' ')}`);
      else toast.success('Purchase draft created from the scanned bill');
      onOpenPurchase(draft.id);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not create a purchase draft from the scan.'));
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <PageHeader
        title="Inward Purchase Bills"
        description="Record supplier raw materials, tooling costs, and auto-extract via Offline Bill OCR"
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setIsOcrOpen(true)}>
              <Wand2 className="h-4 w-4 mr-1.5" /> Scan Bill (OCR)
            </Button>
            <Button variant="primary" onClick={onNewPurchase}>
              <Plus className="h-4 w-4 mr-1.5" /> New Purchase Bill
            </Button>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Total Inward Purchases
          </div>
          <div className="text-2xl font-bold mt-2 text-foreground">
            {rupees(summary.total)}
          </div>
          <div className="text-xs text-muted-foreground mt-1">{summary.count} finalized bills</div>
        </Card>

        <Card className="p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            ITC Eligible Tax
          </div>
          <div className="text-2xl font-bold mt-2 text-emerald-600">
            {rupees(summary.tax)}
          </div>
          <div className="text-xs text-muted-foreground mt-1">GSTR-3B Table 4(A) ITC</div>
        </Card>

        <Card className="p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Accounts Payable (Owed)
          </div>
          <div className="text-2xl font-bold mt-2 text-rose-600">
            {rupees(summary.unpaid)}
          </div>
          <div className="text-xs text-muted-foreground mt-1">Pending vendor settlements</div>
        </Card>

        <Card className="p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Fast Entry Mode
          </div>
          <div className="text-sm font-semibold mt-2 text-accent flex items-center gap-1.5">
            <Wand2 className="h-4 w-4" /> AI Offline OCR Active
          </div>
          <div className="text-xs text-muted-foreground mt-1">Zero cloud latency & private</div>
        </Card>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-surface p-4 rounded-lg border border-border">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-muted-foreground">Status:</span>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-40"
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="FINALIZED">Finalized</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
        </div>

        <div className="w-72">
          <Input
            type="text"
            placeholder="Search supplier, bill no..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Purchases List Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground font-semibold">
              <tr>
                <th className="py-3 px-4">Supplier Bill No. / Entry No.</th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4 text-right">Tax (ITC)</th>
                <th className="py-3 px-4 text-right">Total Amount</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-muted-foreground">
                    Loading purchase records...
                  </td>
                </tr>
              ) : filteredPurchases.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-muted-foreground">
                    No inward purchase bills found. Use "+ New Purchase Bill" or "Scan Bill (OCR)".
                  </td>
                </tr>
              ) : (
                filteredPurchases.map((inv) => (
                  <tr key={inv.id} className="hover:bg-muted/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-mono font-medium text-foreground">
                        {inv.supplier_bill_number || '—'}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {inv.invoice_number || 'Draft'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-medium text-foreground">
                      {inv.party_name || 'Unknown Supplier'}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground text-xs whitespace-nowrap">
                      {formatDate(inv.invoice_date)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="py-3 px-4">
                      <PaymentBadge status={inv.payment_status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-600 text-xs">
                      {inv.totals ? rupees(invoiceTax(inv)) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-foreground">
                      {inv.totals ? rupees(inv.totals.grand_total) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onOpenPurchase(inv.id)}
                      >
                        <Eye className="h-3.5 w-3.5 mr-1" /> Open
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Bill OCR Modal */}
      {isOcrOpen && (
        <BillOcrModal
          catalog={catalog}
          onClose={() => setIsOcrOpen(false)}
          onApply={handleApplyOcr}
        />
      )}
    </div>
  );
};
