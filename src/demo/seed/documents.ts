import type { ChallanDto, ChallanLineDto } from '@shared/challanDto';
import { ChallanDirection, ChallanType } from '@shared/domain/challan';
import { InvoiceKind, LineItemType, TaxTreatment } from '@shared/domain/enums';
import { Money } from '@shared/domain/money';
import { OrderLineItemType, OrderType } from '@shared/domain/order';
import { PaymentMode, VoucherDirection } from '@shared/domain/payment';
import type { InvoiceDto, InvoiceLineDto } from '@shared/dto';
import type { OrderDto, OrderLineDto } from '@shared/orderDto';
import type { PartyDto } from '@shared/partyDto';
import type { ProductDto } from '@shared/productDto';
import { shiftIso } from '../documents';
import {
  blankChallan,
  cancelChallan,
  finalizeChallan,
  saveChallanDraft,
} from '../handlers/challans';
import {
  blankInvoice,
  cancelInvoice,
  finalizeInvoice,
  saveInvoiceDraft,
} from '../handlers/invoices';
import {
  blankOrder,
  cancelOrder,
  completeOrder,
  confirmOrder,
  convertOrderToInvoice,
  saveOrderDraft,
} from '../handlers/orders';
import {
  blankPayment,
  cancelPayment,
  confirmAllocations,
  finalizePayment,
  savePaymentDraft,
} from '../handlers/payments';
import { mulberry32, pick, randomInt } from '../ids';
import type { DemoStore } from '../store';
import { findParty, findProduct } from './lookup';

/**
 * Sample documents, created through the same store routines the screens use, so numbers,
 * totals, tax splits, payment status and outstanding are all engine-derived. Finalization
 * runs oldest first, so numbers are consistent within every numbering scope and financial year.
 */

type Rand = () => number;

const CUSTOMERS = [
  'Bharat Auto Components Pvt Ltd',
  'Kaveri Plastics Industries',
  'Sundaram Appliances Ltd',
  'Gujarat Polymers & Moulds',
  'Delhi Toys Manufacturing Co',
  'Hyderabad Pipes & Fittings',
  'Rajputana Housewares',
  'Gurgaon Auto Switches Pvt Ltd',
  'Nashik Electricals',
] as const;

const VENDORS = [
  'Mahalaxmi Tool Steels',
  'Ahmedabad Hot Runner Systems',
  'Coimbatore Cutting Tools',
  'Nashik Electricals',
] as const;

const WALK_IN = 'Walk-in Customer (Cash)';

interface PoolItem {
  name: string;
  min: number;
  max: number;
}

const SALES_POOL: readonly PoolItem[] = [
  { name: 'Mould Base Plate P20 (300x300x60)', min: 1, max: 4 },
  { name: 'Core Insert H13', min: 2, max: 8 },
  { name: 'Cavity Insert H13', min: 2, max: 8 },
  { name: 'Ejector Pin Set (12 pcs)', min: 5, max: 30 },
  { name: 'Hot Runner Nozzle', min: 2, max: 6 },
  { name: 'Guide Pillar & Bush Set', min: 4, max: 12 },
];

const MOULDS: readonly string[] = [
  'Injection Mould - 2 Cavity (Bottle Cap)',
  'Compression Mould - Switch Housing',
  'Die Casting Die - Gearbox Cover',
];

const JOB_WORK_POOL: readonly PoolItem[] = [
  { name: 'CNC Machining Job Work', min: 6, max: 40 },
  { name: 'VMC Machining Job Work', min: 8, max: 40 },
  { name: 'EDM Job Work', min: 4, max: 20 },
  { name: 'Wire-cut Job Work', min: 4, max: 24 },
  { name: 'Mirror Polishing', min: 2, max: 12 },
  { name: 'Mould Trial & Tuning', min: 1, max: 3 },
  { name: 'Heat Treatment Job Work', min: 10, max: 60 },
];

const PURCHASE_POOL: readonly PoolItem[] = [
  { name: 'P20 Tool Steel Bar (100x100x300)', min: 5, max: 15 },
  { name: 'H13 Tool Steel Block (150x150x200)', min: 3, max: 10 },
  { name: 'Hot Runner Nozzle', min: 5, max: 10 },
  { name: 'Ejector Pin Set (12 pcs)', min: 30, max: 80 },
  { name: 'Guide Pillar & Bush Set', min: 10, max: 30 },
  { name: 'Wooden Packing Case', min: 10, max: 20 },
];

const BANK_MODES = [PaymentMode.BANK_TRANSFER, PaymentMode.UPI, PaymentMode.CHEQUE] as const;

function pickDistinct<T>(rand: Rand, pool: readonly T[], count: number): T[] {
  const left = [...pool];
  const out: T[] = [];
  for (let i = 0; i < count && left.length > 0; i += 1) {
    const [item] = left.splice(Math.floor(rand() * left.length), 1);
    if (item !== undefined) out.push(item);
  }
  return out;
}

/** Evenly spread day offsets (oldest first) with a little jitter. */
function spreadDays(rand: Rand, count: number, from: number, to: number): number[] {
  const step = (from - to) / Math.max(count, 1);
  return Array.from({ length: count }, (_, i) =>
    Math.max(to, Math.round(from - i * step - randomInt(rand, 0, 3))),
  );
}

function stateOf(party: PartyDto): { state_name: string; state_code: string } {
  return {
    state_name: party.billing_address.state,
    state_code: party.billing_address.state_code,
  };
}

function lineType(product: ProductDto): LineItemType {
  return product.item_type === 'PRODUCT' ? LineItemType.PRODUCT : LineItemType.SERVICE;
}

function invoiceLine(
  store: DemoStore,
  product: ProductDto,
  quantity: number,
  options: { rate?: string; discount?: string; reference?: string; operation?: string } = {},
): InvoiceLineDto {
  return {
    id: store.newId(),
    sequence: 0,
    item_type: lineType(product),
    product_id: product.id,
    job_or_mould_reference: options.reference ?? '',
    component_or_part: '',
    operation: options.operation ?? '',
    description: product.name,
    specification: '',
    hsn_sac: product.hsn_sac_code,
    quantity: String(quantity),
    unit: product.unit_of_measurement,
    rate: options.rate ?? product.sell_price,
    discount_percent: options.discount ?? '0',
    tax_treatment: TaxTreatment.TAXABLE,
    tax_rate: store.settings.tax.total_rate,
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  };
}

function orderLine(
  store: DemoStore,
  product: ProductDto,
  quantity: number,
  rate?: string,
): OrderLineDto {
  return {
    id: store.newId(),
    sequence: 0,
    item_type:
      product.item_type === 'PRODUCT' ? OrderLineItemType.PRODUCT : OrderLineItemType.SERVICE,
    product_id: product.id,
    description: product.name,
    hsn_sac: product.hsn_sac_code,
    quantity: String(quantity),
    unit: product.unit_of_measurement,
    rate: rate ?? product.sell_price,
    discount_percent: '0',
    tax_treatment: TaxTreatment.TAXABLE,
    tax_rate: store.settings.tax.total_rate,
    note: '',
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  };
}

function challanLine(
  store: DemoStore,
  product: ProductDto,
  quantity: number,
  note: string,
  rate?: string,
): ChallanLineDto {
  return {
    id: store.newId(),
    sequence: 0,
    description: product.name,
    hsn_sac: product.hsn_sac_code,
    quantity: String(quantity),
    unit: product.unit_of_measurement,
    rate: rate ?? product.sell_price,
    discount_percent: '0',
    tax_treatment: TaxTreatment.TAXABLE,
    tax_rate: store.settings.tax.total_rate,
    note,
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
  };
}

function costCentreId(store: DemoStore, code: string): string | null {
  for (const centre of store.costCentres.values()) {
    if (centre.code === code) return centre.id;
  }
  return null;
}

// --- Orders ---

interface SeededOrders {
  serviceRequest: OrderDto;
}

function seedOrders(store: DemoStore, today: string): SeededOrders {
  interface Spec {
    type: OrderType;
    party: string;
    daysAgo: number;
    lines: { product: string; quantity: number; rate?: string }[];
    end: 'DRAFT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
    delivery: string;
    notes: string;
  }
  const specs: Spec[] = [
    {
      type: OrderType.SALES_ORDER,
      party: 'Gujarat Polymers & Moulds',
      daysAgo: 58,
      lines: [{ product: 'Compression Mould - Switch Housing', quantity: 1 }],
      end: 'CANCELLED',
      delivery: 'Ex-works Pune',
      notes: 'Customer deferred the project.',
    },
    {
      type: OrderType.SALES_ORDER,
      party: 'Kaveri Plastics Industries',
      daysAgo: 45,
      lines: [
        { product: 'Core Insert H13', quantity: 6 },
        { product: 'Cavity Insert H13', quantity: 6 },
      ],
      end: 'COMPLETED',
      delivery: 'By road, freight to pay',
      notes: 'Delivery in two lots.',
    },
    {
      type: OrderType.SALES_ORDER,
      party: 'Bharat Auto Components Pvt Ltd',
      daysAgo: 12,
      lines: [
        { product: 'Mould Base Plate P20 (300x300x60)', quantity: 3 },
        { product: 'Guide Pillar & Bush Set', quantity: 6 },
      ],
      end: 'CONFIRMED',
      delivery: 'Ex-works Pune',
      notes: 'Dispatch after inspection.',
    },
    {
      type: OrderType.SALES_ORDER,
      party: 'Sundaram Appliances Ltd',
      daysAgo: 2,
      lines: [{ product: 'Injection Mould - 2 Cavity (Bottle Cap)', quantity: 1 }],
      end: 'DRAFT',
      delivery: 'To be decided',
      notes: 'Awaiting drawing approval.',
    },
    {
      type: OrderType.PURCHASE_ORDER,
      party: 'Ahmedabad Hot Runner Systems',
      daysAgo: 38,
      lines: [{ product: 'Hot Runner Nozzle', quantity: 10, rate: '4300.00' }],
      end: 'COMPLETED',
      delivery: 'Transporter, door delivery',
      notes: 'Material test certificate required.',
    },
    {
      type: OrderType.PURCHASE_ORDER,
      party: 'Mahalaxmi Tool Steels',
      daysAgo: 9,
      lines: [
        { product: 'P20 Tool Steel Bar (100x100x300)', quantity: 12, rate: '4300.00' },
        { product: 'H13 Tool Steel Block (150x150x200)', quantity: 6, rate: '7600.00' },
      ],
      end: 'CONFIRMED',
      delivery: 'Transporter, door delivery',
      notes: 'Mill test certificates with the consignment.',
    },
    {
      type: OrderType.SERVICE_REQUEST,
      party: 'Gurgaon Auto Switches Pvt Ltd',
      daysAgo: 20,
      lines: [
        { product: 'CNC Machining Job Work', quantity: 24 },
        { product: 'Mirror Polishing', quantity: 6 },
      ],
      end: 'CONFIRMED',
      delivery: 'Pickup by customer',
      notes: 'Customer supplies the H13 blocks.',
    },
    {
      type: OrderType.SERVICE_REQUEST,
      party: 'Delhi Toys Manufacturing Co',
      daysAgo: 1,
      lines: [{ product: 'EDM Job Work', quantity: 10 }],
      end: 'DRAFT',
      delivery: '',
      notes: '',
    },
  ];

  let serviceRequest: OrderDto | null = null;
  const ordered = [...specs].sort((a, b) => b.daysAgo - a.daysAgo);
  for (const spec of ordered) {
    const party = findParty(store, spec.party);
    const date = shiftIso(today, -spec.daysAgo);
    const draft: OrderDto = {
      ...blankOrder(store, store.newId(), spec.type),
      order_date: date,
      party_id: party.id,
      party: {
        ...blankOrder(store, '', spec.type).party,
        party_id: party.id,
        name: party.company_name,
      },
      place_of_supply: stateOf(party),
      delivery_mode: spec.delivery,
      lines: spec.lines.map((l) =>
        orderLine(store, findProduct(store, l.product), l.quantity, l.rate),
      ),
      notes: spec.notes,
      terms: store.settings.defaults.terms,
    };
    let order = saveOrderDraft(store, draft);
    if (spec.end === 'DRAFT') continue;
    order = confirmOrder(store, { id: order.id, orderDate: date });
    if (spec.end === 'COMPLETED') order = completeOrder(store, order.id);
    if (spec.end === 'CANCELLED') order = cancelOrder(store, order.id, spec.notes);
    if (spec.type === OrderType.SERVICE_REQUEST && spec.end === 'CONFIRMED') serviceRequest = order;
  }
  if (!serviceRequest) throw new Error('Seed: the service request order was not created');
  return { serviceRequest };
}

// --- Invoices ---

interface InvoiceSpec {
  kind: InvoiceKind;
  party: string;
  daysAgo: number;
  lines: InvoiceLineDto[];
  end: 'DRAFT' | 'FINAL' | 'CANCELLED';
  costCentre: string | null;
  supplierBill?: { number: string; daysBefore: number };
  cancelReason?: string;
  buyerOrder?: string;
}

function buildInvoiceSpecs(store: DemoStore, rand: Rand): InvoiceSpec[] {
  const specs: InvoiceSpec[] = [];
  const centres = ['CNC1', 'VMC2', 'EDM', 'BCAP', null];

  // Sales invoices: component and mould sales to customers, intra- and inter-state.
  const salesDays = spreadDays(rand, 14, 140, 3);
  salesDays.forEach((daysAgo, i) => {
    const party = CUSTOMERS[(i * 4) % CUSTOMERS.length] ?? CUSTOMERS[0];
    let lines: InvoiceLineDto[];
    if (i % 5 === 0) {
      const mould = findProduct(store, pick(rand, MOULDS));
      lines = [
        invoiceLine(store, mould, 1),
        invoiceLine(store, findProduct(store, 'Packing & Forwarding'), 1),
      ];
    } else {
      lines = pickDistinct(rand, SALES_POOL, randomInt(rand, 1, 3)).map((item) =>
        invoiceLine(store, findProduct(store, item.name), randomInt(rand, item.min, item.max), {
          discount: pick(rand, ['0', '0', '5', '10']),
        }),
      );
    }
    specs.push({
      kind: InvoiceKind.SALES,
      party,
      daysAgo,
      lines,
      end: i === 4 ? 'CANCELLED' : 'FINAL',
      costCentre: i % 5 === 0 ? 'BCAP' : null,
      cancelReason: 'Wrong rate on one line; reissued after customer approval.',
      buyerOrder: `PO-${4100 + i * 7}`,
    });
  });

  // Job work invoices: machining services.
  const jobDays = spreadDays(rand, 6, 120, 6);
  const jobParties = [
    'Bharat Auto Components Pvt Ltd',
    'Kaveri Plastics Industries',
    'Gurgaon Auto Switches Pvt Ltd',
    'Gujarat Polymers & Moulds',
    'Delhi Toys Manufacturing Co',
    'Nashik Electricals',
  ];
  jobDays.forEach((daysAgo, i) => {
    const party = jobParties[i] ?? jobParties[0] ?? CUSTOMERS[0];
    const reference = `JOB-${1040 + i * 3}`;
    const lines = pickDistinct(rand, JOB_WORK_POOL, randomInt(rand, 1, 3)).map((item) =>
      invoiceLine(store, findProduct(store, item.name), randomInt(rand, item.min, item.max), {
        reference,
        operation: item.name.replace(' Job Work', ''),
      }),
    );
    specs.push({
      kind: InvoiceKind.JOB_WORK,
      party,
      daysAgo,
      lines,
      end: i === 2 ? 'CANCELLED' : 'FINAL',
      costCentre: pick(rand, centres),
      cancelReason: 'Billed twice for the same job card.',
    });
  });

  // Walk-in cash sales (CUSTOM).
  for (const [i, daysAgo] of [34, 11].entries()) {
    specs.push({
      kind: InvoiceKind.CUSTOM,
      party: WALK_IN,
      daysAgo,
      lines: [
        invoiceLine(store, findProduct(store, 'Ejector Pin Set (12 pcs)'), randomInt(rand, 2, 6)),
        ...(i === 0
          ? [invoiceLine(store, findProduct(store, 'Mirror Polishing'), randomInt(rand, 1, 3))]
          : []),
      ],
      end: 'FINAL',
      costCentre: null,
    });
  }

  // A bill dated today, so the current month always has a finalized outward
  // invoice (GST Returns opens on the current month).
  specs.push({
    kind: InvoiceKind.SALES,
    party: CUSTOMERS[1] ?? CUSTOMERS[0],
    daysAgo: 0,
    lines: pickDistinct(rand, SALES_POOL, 2).map((item) =>
      invoiceLine(store, findProduct(store, item.name), randomInt(rand, item.min, item.max)),
    ),
    end: 'FINAL',
    costCentre: null,
    buyerOrder: 'PO-4199',
  });

  // Purchase bills from vendors (the vendor's own bill number is recorded).
  const purchaseDays = spreadDays(rand, 6, 130, 5);
  const prefixes = ['MTS', 'AHR', 'CCT', 'NEL'];
  purchaseDays.forEach((daysAgo, i) => {
    const party = VENDORS[i % VENDORS.length] ?? VENDORS[0];
    const lines = pickDistinct(rand, PURCHASE_POOL, randomInt(rand, 1, 3)).map((item) => {
      const product = findProduct(store, item.name);
      return invoiceLine(store, product, randomInt(rand, item.min, item.max), {
        rate: product.purchase_price,
      });
    });
    specs.push({
      kind: InvoiceKind.PURCHASE,
      party,
      daysAgo,
      lines,
      end: i === 1 ? 'CANCELLED' : 'FINAL',
      costCentre: pick(rand, ['CNC1', 'BCAP', null]),
      supplierBill: {
        number: `${prefixes[i % prefixes.length] ?? 'SUP'}/${2200 + i * 13}`,
        daysBefore: randomInt(rand, 1, 4),
      },
      cancelReason: 'Supplier reissued the bill with corrected quantities.',
    });
  });

  // Drafts: work in progress.
  specs.push({
    kind: InvoiceKind.SALES,
    party: 'Rajputana Housewares',
    daysAgo: 1,
    lines: [invoiceLine(store, findProduct(store, 'Core Insert H13'), 4)],
    end: 'DRAFT',
    costCentre: null,
  });
  specs.push({
    kind: InvoiceKind.SALES,
    party: 'Hyderabad Pipes & Fittings',
    daysAgo: 0,
    lines: [],
    end: 'DRAFT',
    costCentre: null,
  });
  specs.push({
    kind: InvoiceKind.JOB_WORK,
    party: 'Bharat Auto Components Pvt Ltd',
    daysAgo: 2,
    lines: [
      invoiceLine(store, findProduct(store, 'VMC Machining Job Work'), 16, {
        reference: 'JOB-1062',
        operation: 'VMC Machining',
      }),
    ],
    end: 'DRAFT',
    costCentre: 'VMC2',
  });
  specs.push({
    kind: InvoiceKind.PURCHASE,
    party: 'Mahalaxmi Tool Steels',
    daysAgo: 1,
    lines: [
      invoiceLine(store, findProduct(store, 'P20 Tool Steel Bar (100x100x300)'), 8, {
        rate: findProduct(store, 'P20 Tool Steel Bar (100x100x300)').purchase_price,
      }),
    ],
    end: 'DRAFT',
    costCentre: null,
    supplierBill: { number: 'MTS/2290', daysBefore: 1 },
  });
  return specs;
}

function createInvoices(store: DemoStore, specs: readonly InvoiceSpec[], today: string): void {
  const defaults = store.settings.defaults;
  const ordered = [...specs].sort((a, b) => b.daysAgo - a.daysAgo);
  for (const spec of ordered) {
    const party = findParty(store, spec.party);
    const date = shiftIso(today, -spec.daysAgo);
    const isPurchase = spec.kind === InvoiceKind.PURCHASE;
    const base = blankInvoice(store, store.newId());
    const draft: InvoiceDto = {
      ...base,
      kind: spec.kind,
      invoice_date: date,
      customer_id: isPurchase ? null : party.id,
      party_id: isPurchase ? party.id : null,
      place_of_supply: stateOf(party),
      references: { ...base.references, buyer_order_number: spec.buyerOrder ?? '' },
      lines: spec.lines,
      payment_terms: defaults.payment_terms,
      payment_type: spec.party === WALK_IN ? 'Cash' : 'Credit',
      due_date: spec.party === WALK_IN ? date : shiftIso(date, 30),
      notes: defaults.notes,
      terms: defaults.terms,
      declaration: defaults.declaration,
      cost_centre_id: spec.costCentre ? costCentreId(store, spec.costCentre) : null,
      supplier_bill_number: spec.supplierBill?.number ?? '',
      supplier_bill_date: spec.supplierBill ? shiftIso(date, -spec.supplierBill.daysBefore) : '',
    };
    const saved = saveInvoiceDraft(store, draft).invoice;
    if (spec.end === 'DRAFT') continue;
    finalizeInvoice(store, { id: saved.id, invoiceDate: date, dueDate: draft.due_date || null });
    if (spec.end === 'CANCELLED') {
      cancelInvoice(store, saved.id, spec.cancelReason ?? 'Cancelled by the user.');
    }
  }
}

// --- Receipts and payments ---

function wholeRupeesBelow(amount: string, percent: number): string {
  return new Money(amount)
    .times(percent)
    .dividedBy(100)
    .toDecimalPlaces(0, Money.ROUND_DOWN)
    .toFixed(2);
}

function paymentReference(rand: Rand, mode: PaymentMode): string {
  if (mode === PaymentMode.CHEQUE) return `CHQ ${randomInt(rand, 100000, 999999)}`;
  if (mode === PaymentMode.CASH) return '';
  return `UTR${randomInt(rand, 100000000, 999999999)}`;
}

/** A finalized voucher whose whole amount (or part of it) is confirmed against one invoice. */
function settle(
  store: DemoStore,
  rand: Rand,
  invoice: InvoiceDto,
  direction: VoucherDirection,
  amount: string,
  date: string,
  remarks: string,
): void {
  const partyId = invoice.party_id ?? invoice.customer_id;
  if (!partyId) return;
  const mode = pick(rand, BANK_MODES);
  const draft = blankPayment(store, store.newId(), direction);
  store.payments.set(draft.id, draft);
  savePaymentDraft(store, draft.id, {
    direction,
    party_id: partyId,
    payment_date: date,
    amount,
    mode,
    reference_no: paymentReference(rand, mode),
    remarks,
  });
  finalizePayment(store, { id: draft.id, paymentDate: date });
  confirmAllocations(store, draft.id, [{ invoice_id: invoice.id, amount }]);
}

function seedVouchers(store: DemoStore, rand: Rand, today: string): void {
  const finalized = [...store.invoices.values()]
    .filter((i) => i.status === 'FINALIZED' && i.totals)
    .sort((a, b) => a.invoice_date.localeCompare(b.invoice_date));

  let salesIndex = 0;
  for (const invoice of finalized) {
    if (!invoice.totals) continue;
    const isPurchase = invoice.kind === InvoiceKind.PURCHASE;
    const direction = isPurchase ? VoucherDirection.PAYMENT : VoucherDirection.RECEIPT;
    const grand = invoice.totals.grand_total;
    const age = Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${invoice.invoice_date}T00:00:00Z`)) /
        86_400_000,
    );
    const roll = rand();
    const paidShare = age > 45 ? 0.6 : 0.25;
    let outcome: 'PAID' | 'PARTIAL' | 'UNPAID' =
      roll < paidShare ? 'PAID' : roll < paidShare + 0.2 ? 'PARTIAL' : 'UNPAID';
    if (!isPurchase) {
      // Keep a few old receivables open so the aging report has real buckets.
      if (salesIndex === 1 || salesIndex === 6) outcome = 'UNPAID';
      if (salesIndex === 5) outcome = 'PARTIAL';
      salesIndex += 1;
    }
    if (invoice.kind === InvoiceKind.CUSTOM) outcome = 'PAID';
    if (outcome === 'UNPAID') continue;
    const lag = invoice.kind === InvoiceKind.CUSTOM ? 0 : randomInt(rand, 5, 30);
    const proposed = shiftIso(invoice.invoice_date, lag);
    const date = proposed > today ? today : proposed;
    const amount = outcome === 'PAID' ? grand : wholeRupeesBelow(grand, randomInt(rand, 40, 70));
    settle(
      store,
      rand,
      invoice,
      direction,
      amount,
      date,
      outcome === 'PAID' ? 'Against bill, settled in full' : 'Part payment against bill',
    );
  }

  // An advance receipt that is not allocated to any invoice.
  const advance = blankPayment(store, store.newId(), VoucherDirection.RECEIPT);
  store.payments.set(advance.id, advance);
  const gujarat = findParty(store, 'Gujarat Polymers & Moulds');
  savePaymentDraft(store, advance.id, {
    direction: VoucherDirection.RECEIPT,
    party_id: gujarat.id,
    payment_date: shiftIso(today, -6),
    amount: '50000.00',
    mode: PaymentMode.BANK_TRANSFER,
    reference_no: 'UTR412909881',
    remarks: 'Advance for the next mould',
  });
  finalizePayment(store, { id: advance.id, paymentDate: shiftIso(today, -6) });

  // A receipt that was cancelled (its allocation stops counting; its number stays used).
  const open = [...store.invoices.values()].find(
    (i) =>
      i.status === 'FINALIZED' &&
      i.kind === InvoiceKind.SALES &&
      i.payment_status === 'UNPAID' &&
      i.totals !== null,
  );
  if (open) {
    const date = shiftIso(open.invoice_date, 4) > today ? today : shiftIso(open.invoice_date, 4);
    const partyId = open.customer_id;
    if (partyId) {
      const bounced = blankPayment(store, store.newId(), VoucherDirection.RECEIPT);
      store.payments.set(bounced.id, bounced);
      savePaymentDraft(store, bounced.id, {
        direction: VoucherDirection.RECEIPT,
        party_id: partyId,
        payment_date: date,
        amount: '20000.00',
        mode: PaymentMode.CHEQUE,
        reference_no: 'CHQ 204518',
        remarks: 'Cheque towards bill',
      });
      finalizePayment(store, { id: bounced.id, paymentDate: date });
      confirmAllocations(store, bounced.id, [{ invoice_id: open.id, amount: '20000.00' }]);
      cancelPayment(store, bounced.id, 'Cheque bounced');
    }
  }

  // Drafts still being prepared.
  const receiptDraft = blankPayment(store, store.newId(), VoucherDirection.RECEIPT);
  store.payments.set(receiptDraft.id, receiptDraft);
  savePaymentDraft(store, receiptDraft.id, {
    direction: VoucherDirection.RECEIPT,
    party_id: findParty(store, 'Delhi Toys Manufacturing Co').id,
    payment_date: today,
    amount: '25000.00',
    mode: PaymentMode.UPI,
    reference_no: '',
    remarks: 'To be allocated once the cheque clears',
  });
  const paymentDraft = blankPayment(store, store.newId(), VoucherDirection.PAYMENT);
  store.payments.set(paymentDraft.id, paymentDraft);
  savePaymentDraft(store, paymentDraft.id, {
    direction: VoucherDirection.PAYMENT,
    party_id: findParty(store, 'Coimbatore Cutting Tools').id,
    payment_date: today,
    amount: '15000.00',
    mode: PaymentMode.BANK_TRANSFER,
    reference_no: '',
    remarks: 'Cutter inserts',
  });
}

// --- Delivery challans ---

function seedChallans(store: DemoStore, today: string, serviceRequest: OrderDto): void {
  interface Spec {
    direction: ChallanDirection;
    type: ChallanType;
    party: string;
    daysAgo: number;
    lines: { product: string; quantity: number; note: string; rate?: string }[];
    vehicle: string;
    reason: string;
    end: 'DRAFT' | 'FINAL' | 'CANCELLED';
    order?: OrderDto;
  }
  const specs: Spec[] = [
    {
      direction: ChallanDirection.OUTWARD,
      type: ChallanType.JOB_WORK,
      party: 'Bharat Auto Components Pvt Ltd',
      daysAgo: 40,
      lines: [{ product: 'Core Insert H13', quantity: 4, note: 'Sent for polishing' }],
      vehicle: 'MH12 AB 4521',
      reason: 'Job work',
      end: 'FINAL',
    },
    {
      direction: ChallanDirection.OUTWARD,
      type: ChallanType.SUPPLY_ON_APPROVAL,
      party: 'Kaveri Plastics Industries',
      daysAgo: 25,
      lines: [
        {
          product: 'Injection Mould - 2 Cavity (Bottle Cap)',
          quantity: 1,
          note: 'Trial run at customer plant',
        },
      ],
      vehicle: 'KA05 MN 7788',
      reason: 'Supply on approval',
      end: 'FINAL',
    },
    {
      direction: ChallanDirection.INWARD,
      type: ChallanType.JOB_WORK,
      party: 'Sundaram Appliances Ltd',
      daysAgo: 18,
      lines: [
        {
          product: 'H13 Tool Steel Block (150x150x200)',
          quantity: 6,
          note: 'Customer material for machining',
          rate: '7600.00',
        },
      ],
      vehicle: 'TN09 CD 1190',
      reason: 'Job work',
      end: 'FINAL',
    },
    {
      direction: ChallanDirection.INWARD,
      type: ChallanType.OTHER,
      party: 'Mahalaxmi Tool Steels',
      daysAgo: 10,
      lines: [
        {
          product: 'P20 Tool Steel Bar (100x100x300)',
          quantity: 3,
          note: 'Received for inspection',
          rate: '4300.00',
        },
      ],
      vehicle: 'MH04 GH 2210',
      reason: 'Others',
      end: 'CANCELLED',
    },
    {
      direction: ChallanDirection.OUTWARD,
      type: ChallanType.OTHER,
      party: 'Delhi Toys Manufacturing Co',
      daysAgo: 0,
      lines: [{ product: 'Ejector Pin Set (12 pcs)', quantity: 20, note: 'Sample lot' }],
      vehicle: '',
      reason: '',
      end: 'DRAFT',
    },
    {
      direction: ChallanDirection.INWARD,
      type: ChallanType.JOB_WORK,
      party: 'Gurgaon Auto Switches Pvt Ltd',
      daysAgo: 3,
      lines: [
        {
          product: 'H13 Tool Steel Block (150x150x200)',
          quantity: 4,
          note: 'Material for the service request',
          rate: '7600.00',
        },
      ],
      vehicle: 'HR26 EF 5532',
      reason: 'Job work',
      end: 'DRAFT',
      order: serviceRequest,
    },
  ];

  const ordered = [...specs].sort((a, b) => b.daysAgo - a.daysAgo);
  for (const spec of ordered) {
    const party = findParty(store, spec.party);
    const date = shiftIso(today, -spec.daysAgo);
    const base = blankChallan(store, store.newId());
    const draft: ChallanDto = {
      ...base,
      challan_date: date,
      direction: spec.direction,
      challan_type: spec.type,
      party_id: party.id,
      party: { ...base.party, party_id: party.id, name: party.company_name },
      place_of_supply: stateOf(party),
      reason_for_eway: spec.reason,
      vehicle_no: spec.vehicle,
      delivery_mode: spec.vehicle ? 'By road' : '',
      source_order_number: spec.order?.order_number ?? '',
      source_order_id: spec.order?.id ?? null,
      lines: spec.lines.map((l) =>
        challanLine(store, findProduct(store, l.product), l.quantity, l.note, l.rate),
      ),
      notes: 'Goods are not for sale. Returnable after the process.',
    };
    const saved = saveChallanDraft(store, draft);
    if (spec.end === 'DRAFT') continue;
    finalizeChallan(store, { id: saved.id, challanDate: date });
    if (spec.end === 'CANCELLED')
      cancelChallan(store, saved.id, 'Entered against the wrong vendor.');
  }
}

/** Sample orders, invoices, vouchers and challans. Same names and amounts on every call. */
export function seedDocuments(store: DemoStore, seed: number): void {
  const rand = mulberry32(seed + 1);
  const today = store.today();
  const { serviceRequest } = seedOrders(store, today);

  // A completed sales order becomes an invoice draft, as in the real conversion flow.
  const converted = [...store.orders.values()].find(
    (o) => o.order_type === OrderType.SALES_ORDER && o.status === 'COMPLETED',
  );
  if (converted) convertOrderToInvoice(store, converted.id);

  createInvoices(store, buildInvoiceSpecs(store, rand), today);
  seedVouchers(store, rand, today);
  seedChallans(store, today, serviceRequest);
}
