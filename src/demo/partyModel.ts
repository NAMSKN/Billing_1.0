import { Money, formatMoney } from '@shared/domain/money';
import {
  isCustomerType,
  isVendorType,
  type OpeningBalance,
  type Party,
  type PartyAddress,
} from '@shared/domain/party';
import { stateNameFor } from '@shared/domain/indiaStates';
import type { CustomerDto, AddressDto } from '@shared/dto';
import type { OpeningBalanceDto, PartyDto } from '@shared/partyDto';

/** Party <-> DTO conversions (port of the main-process mappers; money as strings). */

function balanceFromDto(d: OpeningBalanceDto): OpeningBalance {
  return { balance_type: d.balance_type, amount: new Money(d.amount || '0') };
}

/** Trims and normalizes a submitted DTO into a domain Party, like PartyService.assemble. */
export function assembleParty(
  d: PartyDto,
  meta: { id: string; is_active: boolean; created_at: string; updated_at: string },
): Party {
  return {
    id: meta.id,
    company_type: d.company_type,
    company_name: d.company_name.trim(),
    contact_person: d.contact_person.trim(),
    contact_no: d.contact_no.trim(),
    email: d.email.trim(),
    registration_type: d.registration_type,
    gstin: d.gstin.trim().toUpperCase(),
    pan: d.pan.trim().toUpperCase(),
    billing_address: { ...d.billing_address },
    shipping_address: d.shipping_address ? { ...d.shipping_address } : null,
    distance_for_eway_bill_km: d.distance_for_eway_bill_km
      ? new Money(d.distance_for_eway_bill_km)
      : null,
    group_id: d.group_id,
    bank_name: d.bank_name.trim(),
    bank_ifsc_code: d.bank_ifsc_code.trim().toUpperCase(),
    bank_account_number: d.bank_account_number.trim(),
    fax_no: d.fax_no.trim(),
    website: d.website.trim(),
    credit_limit: d.credit_limit ? new Money(d.credit_limit) : null,
    due_days: d.due_days,
    note: d.note.trim(),
    visible_on_documents: d.visible_on_documents,
    custom_field_1: d.custom_field_1.trim(),
    custom_field_2: d.custom_field_2.trim(),
    custom_field_3: d.custom_field_3.trim(),
    customer_balance: balanceFromDto(d.customer_balance),
    vendor_balance: balanceFromDto(d.vendor_balance),
    is_active: meta.is_active,
    created_at: meta.created_at,
    updated_at: meta.updated_at,
  };
}

/** The list "Balance" cell, e.g. "C: ₹12,500.00 Cr  V: ₹32,500.00 Dr". */
function balanceSummary(p: Party): string {
  const parts: string[] = [];
  const signed = (b: OpeningBalance) =>
    `\u20B9${formatMoney(b.amount)} ${b.balance_type === 'DEBIT' ? 'Dr' : 'Cr'}`;
  if (isCustomerType(p.company_type) && !p.customer_balance.amount.isZero()) {
    parts.push(`C: ${signed(p.customer_balance)}`);
  }
  if (isVendorType(p.company_type) && !p.vendor_balance.amount.isZero()) {
    parts.push(`V: ${signed(p.vendor_balance)}`);
  }
  return parts.join('  ');
}

export function partyToDto(p: Party): PartyDto {
  return {
    id: p.id,
    company_type: p.company_type,
    company_name: p.company_name,
    contact_person: p.contact_person,
    contact_no: p.contact_no,
    email: p.email,
    registration_type: p.registration_type,
    gstin: p.gstin,
    pan: p.pan,
    billing_address: { ...p.billing_address },
    shipping_address: p.shipping_address ? { ...p.shipping_address } : null,
    distance_for_eway_bill_km: p.distance_for_eway_bill_km
      ? p.distance_for_eway_bill_km.toString()
      : null,
    group_id: p.group_id,
    bank_name: p.bank_name,
    bank_ifsc_code: p.bank_ifsc_code,
    bank_account_number: p.bank_account_number,
    fax_no: p.fax_no,
    website: p.website,
    credit_limit: p.credit_limit ? p.credit_limit.toFixed(2) : null,
    due_days: p.due_days,
    note: p.note,
    visible_on_documents: p.visible_on_documents,
    custom_field_1: p.custom_field_1,
    custom_field_2: p.custom_field_2,
    custom_field_3: p.custom_field_3,
    customer_balance: {
      balance_type: p.customer_balance.balance_type,
      amount: p.customer_balance.amount.toFixed(2),
    },
    vendor_balance: {
      balance_type: p.vendor_balance.balance_type,
      amount: p.vendor_balance.amount.toFixed(2),
    },
    is_active: p.is_active,
    created_at: p.created_at,
    updated_at: p.updated_at,
    balance_summary: balanceSummary(p),
  };
}

// --- Invoice-facing customer view of a party (the real app's customer projection) ---

function toInvoiceAddress(address: PartyAddress, gstin: string): AddressDto {
  const line = [address.address1, address.address2, address.landmark, address.city, address.pincode]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
  let stateName = address.state;
  let stateCode = address.state_code;
  // Recover a missing state from the GSTIN prefix; never overwrite one that was entered.
  if (!stateCode.trim() || !stateName.trim()) {
    const code = gstin.trim().slice(0, 2);
    const name = stateNameFor(code);
    if (name) {
      stateCode = stateCode.trim() || code;
      stateName = stateName.trim() || name;
    }
  }
  return { line, state_name: stateName, state_code: stateCode, godown: '' };
}

/** An empty customer party; callers overwrite the fields they have. */
export function blankPartyDto(now: string): PartyDto {
  const zero = { balance_type: 'DEBIT', amount: '0.00' } as const;
  return {
    id: '',
    company_type: 'CUSTOMER',
    company_name: '',
    contact_person: '',
    contact_no: '',
    email: '',
    registration_type: 'UNREGISTERED',
    gstin: '',
    pan: '',
    billing_address: {
      address1: '',
      address2: '',
      landmark: '',
      country: 'India',
      state: '',
      state_code: '',
      city: '',
      pincode: '',
    },
    shipping_address: null,
    distance_for_eway_bill_km: null,
    group_id: null,
    bank_name: '',
    bank_ifsc_code: '',
    bank_account_number: '',
    fax_no: '',
    website: '',
    credit_limit: null,
    due_days: null,
    note: '',
    visible_on_documents: true,
    custom_field_1: '',
    custom_field_2: '',
    custom_field_3: '',
    customer_balance: { ...zero },
    vendor_balance: { ...zero },
    is_active: true,
    created_at: now,
    updated_at: now,
  };
}

export function customerFromParty(p: PartyDto): CustomerDto {
  return {
    id: p.id,
    name: p.company_name,
    gstin: p.gstin,
    phone: p.contact_no,
    email: p.email,
    bill_to: toInvoiceAddress(p.billing_address, p.gstin),
    ship_to: toInvoiceAddress(p.shipping_address ?? p.billing_address, p.gstin),
    is_active: p.is_active,
  };
}
