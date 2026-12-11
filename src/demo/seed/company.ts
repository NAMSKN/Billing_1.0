import type { DemoStore } from '../store';

/** The demo company (state 27 Maharashtra) and its document defaults. */
export function seedCompany(store: DemoStore): void {
  store.company = {
    id: store.newId(),
    name: 'Shree Precision Moulds & Tools',
    address: {
      line: 'Plot 42, MIDC Bhosari Industrial Area, Pune - 411026',
      state_name: 'Maharashtra',
      state_code: '27',
      godown: 'Gate 2, Shed B, MIDC Bhosari, Pune',
    },
    gstin: '27AABCS4521M1ZP',
    email: 'accounts@shreeprecision.example',
    phone: '+91 20 5555 0142',
    bank_name: 'State Commercial Bank',
    account_number: '004512300078',
    branch: 'Bhosari, Pune',
    ifsc: 'SCBL0000045',
    upi_id: 'shreeprecision@scb',
    authorized_signatory: 'R. K. Deshmukh',
    logo_asset_id: null,
    signature_asset_id: null,
    active: true,
  };
  store.settings = {
    tax: { total_rate: '18', cgst_rate: '9', sgst_rate: '9', igst_rate: '18' },
    numbering: { prefix: 'SE', pad_width: 3, start_value: 1, fy_scheme: 'IN' },
    defaults: {
      payment_terms: '30 days from the date of invoice',
      notes: 'Goods once sold will not be taken back. Subject to Pune jurisdiction.',
      terms:
        '1. Interest at 18% p.a. is charged on overdue payments.\n2. Tooling remains the property of the buyer after full payment.',
      declaration:
        'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    },
  };
}
