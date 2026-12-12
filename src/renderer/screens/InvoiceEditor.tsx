import { useEffect, useState } from 'react';
import { Plus, Save, CheckCircle2, ArrowLeft, Loader2, PackageSearch } from 'lucide-react';
import type {
  InvoiceDto,
  InvoiceLineDto,
  CustomerDto,
  CalcPreviewResponse,
  TaxRateConfigDto,
} from '@shared/dto';
import type { ProductDto } from '@shared/productDto';
import type { PartyDto } from '@shared/partyDto';
import type { ChallanDto } from '@shared/challanDto';
import {
  InvoiceKind,
  InvoiceStatus,
  LineItemType,
  type PaymentStatus,
  INVOICE_KIND_LABEL,
} from '@shared/domain/enums';
import { DiscountType, ItemType } from '@shared/domain/product';
import { unwrap, unwrapFound, ApiError } from '../lib/api';
import { rupees, todayIso } from '../lib/format';
import { TotalRow } from '../components/TotalRow';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Textarea,
} from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DEFAULT_UNIT } from '@shared/domain/units';
import { StatusBadge, PaymentBadge } from '../components/badges';
import { StateSelect } from '../components/StateSelect';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { emptyInvoiceDto, newLine } from '../lib/invoiceDraft';
import type { CostCentreRecord } from '@shared/domain/costCentres';
import { ProductPickerModal } from './invoiceEditor/ProductPickerModal';
import { LineRow } from './invoiceEditor/LineRow';
import { FinalizedActions } from './invoiceEditor/FinalizedActions';

/**
 * Create/Edit Invoice — the primary workflow. A read-only view for finalized /
 * cancelled invoices; a full editor for drafts. Totals are computed live by the
 * engine (calc preview over IPC); the UI never does money math.
 */

export function InvoiceEditor({
  invoiceId,
  newKind,
  onDone,
}: {
  invoiceId: string;
  newKind?: InvoiceKind;
  onDone: () => void;
}) {
  const toast = useToast();
  const askConfirm = useConfirm();
  const [invoice, setInvoice] = useState<InvoiceDto | null>(null);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [vendors, setVendors] = useState<PartyDto[]>([]);
  const [costCentres, setCostCentres] = useState<CostCentreRecord[]>([]);
  const [challans, setChallans] = useState<ChallanDto[]>([]);
  const [companyStateCode, setCompanyStateCode] = useState('');
  const [taxConfig, setTaxConfig] = useState<TaxRateConfigDto | null>(null);
  const [preview, setPreview] = useState<CalcPreviewResponse | null>(null);
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const readOnly = invoice?.status !== InvoiceStatus.DRAFT;

  // Cost centre tag: on a draft it is saved with the draft; on a finalized
  // invoice it is saved straight away (reporting-only, not printed).
  const changeCostCentre = async (id: string) => {
    if (!invoice) return;
    const costCentreId = id || null;
    if (invoice.status === InvoiceStatus.DRAFT) {
      setInvoice({ ...invoice, cost_centre_id: costCentreId });
      return;
    }
    try {
      const updated = await unwrap<InvoiceDto>(
        window.api.invoices.setCostCentre(invoice.id, costCentreId),
      );
      setInvoice({ ...invoice, cost_centre_id: updated.cost_centre_id });
      toast.success('Cost centre updated');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update the cost centre');
    }
  };

  // Load invoice (existing or new draft) plus masters.
  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const [custs, vends, chlns, company, settings, centres] = await Promise.all([
          unwrap<CustomerDto[]>(window.api.customers.list()),
          unwrap<PartyDto[]>(window.api.parties.list({ role: 'VENDOR', includeArchived: false })),
          unwrap<ChallanDto[]>(window.api.challans.listSummaries()),
          unwrap<{ address: { state_code: string } } | null>(window.api.company.get()),
          unwrap<{ tax: TaxRateConfigDto }>(window.api.settings.get()),
          unwrap<CostCentreRecord[]>(window.api.costCentres.list()),
        ]);
        setCostCentres(centres);
        setCustomers(custs);
        setVendors(vends);
        setChallans(chlns);
        setCompanyStateCode(company?.address.state_code ?? '');
        setTaxConfig(settings.tax);

        if (invoiceId === 'new') {
          // Build the draft in-memory only; it is persisted on Save/Finalize so
          // merely visiting "New Invoice" never leaves a blank draft behind.
          setInvoice(emptyInvoiceDto(newKind));
        } else {
          const inv = await unwrapFound(window.api.invoices.get(invoiceId), 'This invoice');
          setInvoice(inv);
          if (inv.invoice_date) setInvoiceDate(inv.invoice_date);
        }
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to load invoice');
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId]);

  // Live totals preview whenever lines / place of supply / config change. An
  // older response that arrives late is ignored so totals match the current lines.
  useEffect(() => {
    if (!invoice || !taxConfig) return;
    let cancelled = false;
    unwrap(
      window.api.calcPreview({
        companyStateCode,
        placeOfSupplyStateCode: invoice.place_of_supply.state_code,
        taxConfig,
        lines: invoice.lines.map((l) => ({
          hsn_sac: l.hsn_sac,
          quantity: l.quantity,
          rate: l.rate,
          discount_percent: l.discount_percent,
        })),
      }),
    ).then(
      (res) => {
        if (!cancelled) setPreview(res);
      },
      () => {
        if (!cancelled) setPreview(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [invoice, taxConfig, companyStateCode]);

  if (loading || !invoice) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  const setInv = (patch: Partial<InvoiceDto>) => setInvoice((i) => (i ? { ...i, ...patch } : i));

  const setLine = (index: number, patch: Partial<InvoiceLineDto>) =>
    setInvoice((i) => {
      if (!i) return i;
      const lines = i.lines.map((l, idx) => (idx === index ? { ...l, ...patch } : l));
      return { ...i, lines };
    });

  const setRef = (patch: Partial<InvoiceDto['references']>) =>
    setInvoice((i) => (i ? { ...i, references: { ...i.references, ...patch } } : i));

  const addLine = () => setInvoice((i) => (i ? { ...i, lines: [...i.lines, newLine()] } : i));
  const removeLine = (index: number) =>
    setInvoice((i) => (i ? { ...i, lines: i.lines.filter((_, idx) => idx !== index) } : i));

  /**
   * Insert an editable line prefilled from a catalogue product. The product is
   * only a source of defaults — the line stays fully editable and the engine
   * still owns all tax/total math. A percentage sale discount carries to the
   * line; a rupee discount does not.
   */
  const insertProduct = (product: ProductDto) => {
    const discountPercent =
      product.sale_discount_type === DiscountType.PERCENTAGE ? product.sale_discount_value : '0';
    const line: InvoiceLineDto = {
      ...newLine(),
      item_type:
        product.item_type === ItemType.SERVICE ? LineItemType.SERVICE : LineItemType.PRODUCT,
      product_id: product.id,
      description: product.name,
      hsn_sac: product.hsn_sac_code,
      unit: product.unit_of_measurement || DEFAULT_UNIT,
      quantity: '1',
      rate: product.sell_price,
      discount_percent: discountPercent,
      tax_rate: product.tax_rate,
    };
    setInvoice((i) => (i ? { ...i, lines: [...i.lines, line] } : i));
    setPickerOpen(false);
  };

  const isPurchase = invoice.kind === InvoiceKind.PURCHASE;

  const onSelectCustomer = (customerId: string) => {
    const cust = customers.find((c) => c.id === customerId);
    // Default place of supply from the customer's billing state.
    setInv({
      customer_id: customerId || null,
      place_of_supply: cust
        ? { state_code: cust.bill_to.state_code, state_name: cust.bill_to.state_name }
        : invoice.place_of_supply,
    });
  };

  const onSelectVendor = (partyId: string) => {
    const v = vendors.find((p) => p.id === partyId);
    setInv({
      party_id: partyId || null,
      place_of_supply: v
        ? { state_code: v.billing_address.state_code, state_name: v.billing_address.state }
        : invoice.place_of_supply,
    });
  };

  /**
   * Update the billing state directly on the invoice (drives tax) and,
   * optionally, persist it back to the selected customer master so the two stay
   * in sync (item 9). The customer update is best-effort and non-blocking.
   */
  const onChangeBillingState = async (stateCode: string, stateName: string) => {
    setInv({ place_of_supply: { state_code: stateCode, state_name: stateName } });
    if (!isPurchase && invoice.customer_id) {
      const cust = customers.find((c) => c.id === invoice.customer_id);
      if (cust && cust.bill_to.state_code !== stateCode) {
        const sync = await askConfirm({
          title: `Update ${cust.name} too?`,
          message: `Also change ${cust.name}'s billing state to ${stateName}? This changes the customer master.`,
          confirmLabel: 'Update customer',
          cancelLabel: 'Only this invoice',
        });
        if (sync) {
          try {
            const updated: CustomerDto = {
              ...cust,
              bill_to: { ...cust.bill_to, state_code: stateCode, state_name: stateName },
            };
            await unwrap(window.api.customers.save(updated));
            setCustomers((cs) => cs.map((c) => (c.id === cust.id ? updated : c)));
            toast.success('Customer billing state updated');
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : 'Failed to update customer');
          }
        }
      }
    }
  };

  /** Auto-fill dispatch fields from a selected Delivery Challan (item 3). */
  const onSelectDispatchChallan = (challanNumber: string) => {
    const ch = challans.find((c) => (c.challan_number ?? '') === challanNumber);
    if (!ch) {
      setRef({ dispatch_doc_number: challanNumber });
      return;
    }
    setRef({
      dispatch_doc_number: ch.challan_number ?? '',
      dispatch_date: ch.challan_date,
      dispatched_through: ch.delivery_mode || invoice.references.dispatched_through,
      destination: ch.ship_to?.state_name || invoice.references.destination,
      delivery_note: ch.challan_number ?? '',
      delivery_note_date: ch.challan_date,
      terms_of_delivery: ch.delivery_mode || invoice.references.terms_of_delivery,
    });
  };

  const saveDraft = async () => {
    setBusy(true);
    try {
      const res = await unwrap<{ invoice: InvoiceDto }>(
        window.api.invoices.saveDraft({ ...invoice, invoice_date: invoiceDate }),
      );
      setInvoice(res.invoice);
      toast.success('Draft saved');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to save draft');
    } finally {
      setBusy(false);
    }
  };

  const finalize = async () => {
    setBusy(true);
    try {
      // Persist current edits first so finalize reads the latest draft.
      await unwrap(window.api.invoices.saveDraft({ ...invoice, invoice_date: invoiceDate }));
      const finalized = await unwrap<InvoiceDto>(
        window.api.invoices.finalize({ id: invoice.id, invoiceDate }),
      );
      setInvoice(finalized);
      toast.success(`Finalized as ${finalized.invoice_number}`);
    } catch (err) {
      if (err instanceof ApiError && err.issues?.length) {
        toast.error(err.issues[0].message);
      } else {
        toast.error(err instanceof ApiError ? err.message : 'Failed to finalize');
      }
    } finally {
      setBusy(false);
    }
  };

  const setPayment = async (status: PaymentStatus) => {
    try {
      const updated = await unwrap<InvoiceDto>(
        window.api.invoices.setPaymentStatus({ id: invoice.id, status }),
      );
      setInvoice(updated);
      toast.success('Payment status updated');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update payment');
    }
  };

  return (
    <div>
      <PageHeader
        title={invoice.invoice_number ?? `New ${INVOICE_KIND_LABEL[invoice.kind]}`}
        copyText={invoice.invoice_number ?? undefined}
        description={
          readOnly
            ? `This ${INVOICE_KIND_LABEL[invoice.kind].toLowerCase()} is a finalized historical record.`
            : `${INVOICE_KIND_LABEL[invoice.kind]} draft — editable until finalized.`
        }
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onDone}>
              <ArrowLeft className="h-4 w-4" /> Back
            </Button>
            <StatusBadge status={invoice.status} />
            {readOnly && invoice.status === InvoiceStatus.FINALIZED && (
              <PaymentBadge status={invoice.payment_status} />
            )}
          </div>
        }
      />

      <div className="grid grid-cols-[1fr_340px] gap-6">
        {/* Left: form / detail */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Invoice Details</CardTitle>
            </CardHeader>
            <CardBody className="grid grid-cols-2 gap-4">
              {isPurchase ? (
                <Field label="Vendor">
                  <Select
                    value={invoice.party_id ?? ''}
                    onChange={(e) => onSelectVendor(e.target.value)}
                    disabled={readOnly}
                  >
                    <option value="">Select vendor…</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.company_name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="Customer">
                  <Select
                    value={invoice.customer_id ?? ''}
                    onChange={(e) => onSelectCustomer(e.target.value)}
                    disabled={readOnly}
                  >
                    <option value="">Select customer…</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {isPurchase && (
                <>
                  {/* The supplier's own number and date, as printed on their bill.
                      Used for GSTR-2B matching; distinct from this app's PB number. */}
                  <Field label="Supplier bill no.">
                    <Input
                      value={invoice.supplier_bill_number}
                      onChange={(e) => setInv({ supplier_bill_number: e.target.value })}
                      placeholder="As printed on the supplier's bill"
                      maxLength={30}
                      disabled={readOnly}
                    />
                  </Field>
                  <Field label="Supplier bill date">
                    <Input
                      type="date"
                      value={invoice.supplier_bill_date}
                      onChange={(e) => setInv({ supplier_bill_date: e.target.value })}
                      disabled={readOnly}
                    />
                  </Field>
                </>
              )}
              <Field label={isPurchase ? 'Entry date' : 'Invoice date'}>
                <Input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Billing state / Place of supply (tax determination)">
                <StateSelect
                  code={invoice.place_of_supply.state_code}
                  disabled={readOnly}
                  onChange={(state_code, state_name) =>
                    void onChangeBillingState(state_code, state_name)
                  }
                />
              </Field>
              <Field label="Due date (optional)">
                <Input
                  type="date"
                  value={invoice.due_date}
                  onChange={(e) => setInv({ due_date: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Cost centre (for profitability report; not printed)">
                <Select
                  value={invoice.cost_centre_id ?? ''}
                  onChange={(e) => void changeCostCentre(e.target.value)}
                  disabled={invoice.status === InvoiceStatus.CANCELLED}
                >
                  <option value="">Untagged</option>
                  {costCentres
                    // Archived centres can't be newly chosen, but an existing tag still shows.
                    .filter((c) => c.is_archived === 0 || c.id === invoice.cost_centre_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} — ${c.name}` : c.name}
                        {c.is_archived ? ' (archived)' : ''}
                      </option>
                    ))}
                </Select>
              </Field>
              {invoice.source_document_number && (
                <div className="col-span-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  Generated from source document -{' '}
                  <span className="font-medium text-foreground">
                    {invoice.source_document_number}
                  </span>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>References &amp; Dispatch</CardTitle>
            </CardHeader>
            <CardBody className="grid grid-cols-2 gap-4">
              <Field label="Reference No.">
                <Input
                  value={invoice.references.reference_number}
                  onChange={(e) => setRef({ reference_number: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Reference Date">
                <Input
                  type="date"
                  value={invoice.references.reference_date}
                  onChange={(e) => setRef({ reference_date: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Buyer's Order No.">
                <Input
                  value={invoice.references.buyer_order_number}
                  onChange={(e) => setRef({ buyer_order_number: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Buyer's Order Date">
                <Input
                  type="date"
                  value={invoice.references.buyer_order_date}
                  onChange={(e) => setRef({ buyer_order_date: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Delivery Challan No. (Dispatch Doc)">
                <Select
                  value={invoice.references.dispatch_doc_number}
                  onChange={(e) => onSelectDispatchChallan(e.target.value)}
                  disabled={readOnly}
                >
                  <option value="">Select challan…</option>
                  {/* Preserve a legacy/free-typed value that isn't in the list. */}
                  {invoice.references.dispatch_doc_number &&
                    !challans.some(
                      (c) => (c.challan_number ?? '') === invoice.references.dispatch_doc_number,
                    ) && (
                      <option value={invoice.references.dispatch_doc_number}>
                        {invoice.references.dispatch_doc_number}
                      </option>
                    )}
                  {challans
                    .filter((c) => c.challan_number)
                    .map((c) => (
                      <option key={c.id} value={c.challan_number ?? ''}>
                        {c.challan_number} — {c.party.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Dispatch Date">
                <Input
                  type="date"
                  value={invoice.references.dispatch_date}
                  onChange={(e) => setRef({ dispatch_date: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Dispatched Through">
                <Input
                  value={invoice.references.dispatched_through}
                  onChange={(e) => setRef({ dispatched_through: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Destination">
                <Input
                  value={invoice.references.destination}
                  onChange={(e) => setRef({ destination: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Delivery Note">
                <Input
                  value={invoice.references.delivery_note}
                  onChange={(e) => setRef({ delivery_note: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Delivery Note Date">
                <Input
                  type="date"
                  value={invoice.references.delivery_note_date}
                  onChange={(e) => setRef({ delivery_note_date: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Terms of Delivery">
                <Input
                  value={invoice.references.terms_of_delivery}
                  onChange={(e) => setRef({ terms_of_delivery: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Other References">
                <Input
                  value={invoice.references.other_references}
                  onChange={(e) => setRef({ other_references: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payment</CardTitle>
            </CardHeader>
            <CardBody className="grid grid-cols-2 gap-4">
              <Field label="Mode / Terms of Payment">
                <Input
                  value={invoice.payment_mode}
                  onChange={(e) => setInv({ payment_mode: e.target.value })}
                  placeholder="e.g. 30 days / NEFT"
                  disabled={readOnly}
                />
              </Field>
              <Field label="Payment Type">
                <Input
                  list="invoice-payment-types"
                  value={invoice.payment_type}
                  onChange={(e) => setInv({ payment_type: e.target.value })}
                  placeholder="Select or type…"
                  disabled={readOnly}
                />
                <datalist id="invoice-payment-types">
                  <option value="Cash" />
                  <option value="Credit" />
                  <option value="UPI" />
                  <option value="Bank Transfer" />
                  <option value="Cheque" />
                  <option value="Card" />
                </datalist>
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Line Items</CardTitle>
                {!readOnly && (
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                      <PackageSearch className="h-3.5 w-3.5" /> Add from Catalogue
                    </Button>
                    <Button variant="outline" size="sm" onClick={addLine}>
                      <Plus className="h-3.5 w-3.5" /> Add line
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardBody className="space-y-3">
              {invoice.lines.map((line, index) => (
                <LineRow
                  key={line.id}
                  line={line}
                  index={index}
                  readOnly={readOnly}
                  amount={preview?.lines[index]?.amount}
                  onChange={(patch) => setLine(index, patch)}
                  onRemove={() => removeLine(index)}
                  canRemove={invoice.lines.length > 1}
                  onEnter={addLine}
                />
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notes &amp; Terms</CardTitle>
            </CardHeader>
            <CardBody className="space-y-4">
              <Field label="Notes">
                <Textarea
                  value={invoice.notes}
                  onChange={(e) => setInv({ notes: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Terms & conditions">
                <Textarea
                  value={invoice.terms}
                  onChange={(e) => setInv({ terms: e.target.value })}
                  disabled={readOnly}
                />
              </Field>
            </CardBody>
          </Card>
        </div>

        {/* Right: totals + actions (sticky) */}
        <div className="space-y-4">
          <Card className="sticky top-0">
            <CardHeader>
              <CardTitle>
                {preview?.tax_type === 'INTER_STATE' ? 'Totals (IGST)' : 'Totals (CGST + SGST)'}
              </CardTitle>
            </CardHeader>
            <CardBody className="space-y-2.5 text-sm">
              <TotalRow label="Taxable" value={preview?.totals.total_taxable} />
              {preview?.tax_type === 'INTER_STATE' ? (
                <TotalRow label="IGST" value={preview?.totals.total_igst} />
              ) : (
                <>
                  <TotalRow label="CGST" value={preview?.totals.total_cgst} />
                  <TotalRow label="SGST" value={preview?.totals.total_sgst} />
                </>
              )}
              <TotalRow label="Round-off" value={preview?.totals.round_off} />
              <div className="my-2 border-t border-border" />
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Grand Total</span>
                <span className="text-lg font-semibold tabular-nums text-accent">
                  {rupees(preview?.totals.grand_total)}
                </span>
              </div>
              {preview?.grand_total_words && (
                <p className="pt-1 text-xs italic text-muted-foreground">
                  {preview.grand_total_words}
                </p>
              )}
            </CardBody>
          </Card>

          {!readOnly ? (
            <div className="space-y-2">
              <Button
                className="w-full"
                variant="outline"
                onClick={() => void saveDraft()}
                disabled={busy}
              >
                <Save className="h-4 w-4" /> Save Draft
              </Button>
              <Button className="w-full" onClick={() => void finalize()} disabled={busy}>
                <CheckCircle2 className="h-4 w-4" /> Finalize Invoice
              </Button>
            </div>
          ) : invoice.status === InvoiceStatus.FINALIZED ? (
            <FinalizedActions
              invoice={invoice}
              customers={customers}
              vendors={vendors}
              onSetPayment={(s) => void setPayment(s)}
              toastError={(m) => toast.error(m)}
              toastInfo={(m) => toast.info(m)}
            />
          ) : (
            <Card>
              <CardBody className="text-sm text-muted-foreground">
                Cancelled on {invoice.cancelled_at.slice(0, 10)}.
                {invoice.cancel_reason && (
                  <div className="mt-1">Reason: {invoice.cancel_reason}</div>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {pickerOpen && (
        <ProductPickerModal onClose={() => setPickerOpen(false)} onPick={insertProduct} />
      )}
    </div>
  );
}
