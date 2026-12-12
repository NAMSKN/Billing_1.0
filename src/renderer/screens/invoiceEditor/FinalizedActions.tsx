import { useMemo, useState } from 'react';
import { Printer, Download, Share2 } from 'lucide-react';
import { shareInvoiceOnWhatsApp } from '../../lib/invoiceShare';
import { useOnlineMode } from '../../lib/onlineMode';
import { ThermalReceiptModal } from '../../components/ThermalReceiptModal';
import { thermalReceiptFromInvoice } from '../../lib/thermalReceipt';
import type { InvoiceDto, CustomerDto } from '@shared/dto';
import type { PartyDto } from '@shared/partyDto';
import { PaymentStatus, type InvoiceCopyType } from '@shared/domain/enums';
import { unwrap, ApiError } from '../../lib/api';
import { Button, Card, CardBody, Select } from '../../components/ui';
import { CopyPickerModal, ExportCopyModal } from './CopyModals';

export function FinalizedActions({
  invoice,
  customers,
  vendors,
  onSetPayment,
  toastError,
  toastInfo,
}: {
  invoice: InvoiceDto;
  customers: CustomerDto[];
  vendors: PartyDto[];
  onSetPayment: (s: PaymentStatus) => void;
  toastError: (m: string) => void;
  toastInfo: (m: string) => void;
}) {
  const [exporting, setExporting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [thermalOpen, setThermalOpen] = useState(false);

  const partyName = useMemo(() => {
    if (invoice.customer_id) {
      return customers.find((c) => c.id === invoice.customer_id)?.name || 'Customer';
    }
    if (invoice.party_id) {
      return vendors.find((v) => v.id === invoice.party_id)?.company_name || 'Vendor';
    }
    return 'Customer';
  }, [invoice, customers, vendors]);

  // Built from the finalized snapshot only (seller, party, lines, totals).
  const thermal = useMemo(
    () => thermalReceiptFromInvoice({ ...invoice, party_name: invoice.party_name || partyName }),
    [invoice, partyName],
  );
  const openThermal = () => {
    if (thermal.ok) setThermalOpen(true);
    else toastError(thermal.error);
  };

  const online = useOnlineMode();
  const shareWhatsApp = async () => {
    try {
      await shareInvoiceOnWhatsApp({
        invoice_number: invoice.invoice_number,
        invoice_date: invoice.invoice_date,
        party_name: partyName,
        grand_total: invoice.totals?.grand_total,
      });
    } catch (err) {
      toastError(err instanceof ApiError ? err.message : 'Could not share on WhatsApp');
    }
  };

  // Preview renders the single chosen copy.
  const preview = async (copyType: InvoiceCopyType) => {
    setPreviewOpen(false);
    try {
      await unwrap(window.api.pdf.preview({ id: invoice.id, copyType }));
    } catch (err) {
      toastError(err instanceof ApiError ? err.message : 'Preview not available yet');
    }
  };

  // Export renders either one chosen copy or several copies in one PDF.
  const exportPdf = async (opts: { copyType?: InvoiceCopyType; copies?: InvoiceCopyType[] }) => {
    setExportOpen(false);
    setExporting(true);
    try {
      const path = await unwrap<string>(window.api.pdf.export({ id: invoice.id, ...opts }));
      toastInfo(`Exported to ${path}`);
    } catch (err) {
      toastError(err instanceof ApiError ? err.message : 'Export not available yet');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardBody className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Payment status</p>
          <Select
            value={invoice.payment_status}
            onChange={(e) => onSetPayment(e.target.value as PaymentStatus)}
          >
            <option value={PaymentStatus.UNPAID}>Unpaid</option>
            <option value={PaymentStatus.PARTIAL}>Partial</option>
            <option value={PaymentStatus.PAID}>Paid</option>
          </Select>
        </CardBody>
      </Card>
      <div className="space-y-2">
        <Button className="w-full" variant="outline" onClick={() => setPreviewOpen(true)}>
          <Printer className="h-4 w-4" /> Preview PDF
        </Button>
        <Button className="w-full" variant="outline" onClick={openThermal}>
          <Printer className="h-4 w-4 text-accent" /> Print Thermal (POS)
        </Button>
        {online.enabled && (
          <Button
            className="w-full"
            variant="outline"
            onClick={() => void shareWhatsApp()}
            disabled={!online.internet}
            title={online.internet ? undefined : 'No internet connection'}
          >
            <Share2 className="h-4 w-4 text-emerald-600" />
            {online.internet ? 'Share on WhatsApp' : 'Share on WhatsApp (no internet)'}
          </Button>
        )}
        <Button className="w-full" onClick={() => setExportOpen(true)} disabled={exporting}>
          <Download className="h-4 w-4" /> {exporting ? 'Exporting…' : 'Export PDF'}
        </Button>
      </div>

      {thermalOpen && thermal.ok && (
        <ThermalReceiptModal data={thermal.data} onClose={() => setThermalOpen(false)} />
      )}

      {previewOpen && (
        <CopyPickerModal
          title="Preview PDF"
          description="Choose which copy to preview."
          confirmLabel="Preview"
          onClose={() => setPreviewOpen(false)}
          onConfirm={(copyType) => void preview(copyType)}
        />
      )}
      {exportOpen && (
        <ExportCopyModal
          onClose={() => setExportOpen(false)}
          onConfirm={(opts) => void exportPdf(opts)}
        />
      )}
    </div>
  );
}
