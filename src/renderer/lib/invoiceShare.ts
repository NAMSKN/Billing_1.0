import type { CompanyDto } from '@shared/dto';
import { ApiError, unwrap } from './api';
import { formatDate, rupees } from './format';
import { composeInvoiceWhatsAppMessage, openWhatsAppShare } from './whatsapp';

/**
 * Shares an invoice summary on WhatsApp using the company name from Settings.
 * Only offer this when online mode is available (see useOnlineMode); the main
 * process also refuses to open the link when online mode is off.
 */
export async function shareInvoiceOnWhatsApp(inv: {
  invoice_number: string | null;
  invoice_date: string;
  party_name: string;
  grand_total: string | undefined;
}): Promise<void> {
  const company = await unwrap<CompanyDto | null>(window.api.company.get());
  const companyName = company?.name?.trim();
  if (!companyName) throw new ApiError('NO_COMPANY', 'Set your company name in Settings first.');
  const msg = composeInvoiceWhatsAppMessage({
    invoiceNumber: inv.invoice_number || 'Draft',
    invoiceDate: formatDate(inv.invoice_date),
    customerName: inv.party_name || 'Customer',
    totalFormatted: rupees(inv.grand_total || '0'),
    companyName,
  });
  openWhatsAppShare('', msg);
}
