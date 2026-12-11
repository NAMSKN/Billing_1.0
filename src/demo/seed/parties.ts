import { stateNameFor } from '@shared/domain/indiaStates';
import type { PartyType } from '@shared/domain/party';
import { createPartyGroup, savePartyRecord } from '../handlers/parties';
import { blankPartyDto } from '../partyModel';
import { pick, randomInt } from '../ids';
import type { DemoStore } from '../store';

interface PartySpec {
  name: string;
  type: PartyType;
  gstin: string;
  group: 'Automotive' | 'Consumer Goods' | 'Suppliers';
  contact: string;
  phone: string;
  city: string;
  pincode: string;
  stateCode: string;
}

// GSTINs are format-valid only (the app never verifies them online). The first two
// digits are the state code.
const PARTIES: readonly PartySpec[] = [
  {
    name: 'Bharat Auto Components Pvt Ltd',
    type: 'CUSTOMER',
    gstin: '27AABCB1234F1ZQ',
    group: 'Automotive',
    contact: 'Sanjay Kulkarni',
    phone: '9822001101',
    city: 'Pune',
    pincode: '411019',
    stateCode: '27',
  },
  {
    name: 'Kaveri Plastics Industries',
    type: 'CUSTOMER',
    gstin: '29AAACK5678H1Z2',
    group: 'Consumer Goods',
    contact: 'Lakshmi Narayan',
    phone: '9845002202',
    city: 'Bengaluru',
    pincode: '560058',
    stateCode: '29',
  },
  {
    name: 'Sundaram Appliances Ltd',
    type: 'CUSTOMER',
    gstin: '33AABCS9012J1ZK',
    group: 'Consumer Goods',
    contact: 'Karthik Subramanian',
    phone: '9840003303',
    city: 'Chennai',
    pincode: '600032',
    stateCode: '33',
  },
  {
    name: 'Gujarat Polymers & Moulds',
    type: 'CUSTOMER',
    gstin: '24AAECG3456K1Z8',
    group: 'Consumer Goods',
    contact: 'Hardik Patel',
    phone: '9825004404',
    city: 'Ahmedabad',
    pincode: '382445',
    stateCode: '24',
  },
  {
    name: 'Delhi Toys Manufacturing Co',
    type: 'CUSTOMER',
    gstin: '07AABCD7890L1ZD',
    group: 'Consumer Goods',
    contact: 'Anil Khanna',
    phone: '9810005505',
    city: 'New Delhi',
    pincode: '110020',
    stateCode: '07',
  },
  {
    name: 'Hyderabad Pipes & Fittings',
    type: 'CUSTOMER',
    gstin: '36AACCH2345M1ZX',
    group: 'Consumer Goods',
    contact: 'Venkat Reddy',
    phone: '9848006606',
    city: 'Hyderabad',
    pincode: '500081',
    stateCode: '36',
  },
  {
    name: 'Rajputana Housewares',
    type: 'CUSTOMER',
    gstin: '08AAAFR6789N1Z5',
    group: 'Consumer Goods',
    contact: 'Mahendra Singh',
    phone: '9414007707',
    city: 'Jaipur',
    pincode: '302022',
    stateCode: '08',
  },
  {
    name: 'Gurgaon Auto Switches Pvt Ltd',
    type: 'CUSTOMER',
    gstin: '06AABCG1357P1ZW',
    group: 'Automotive',
    contact: 'Rohit Malhotra',
    phone: '9811008808',
    city: 'Gurugram',
    pincode: '122015',
    stateCode: '06',
  },
  {
    name: 'Nashik Electricals',
    type: 'CUSTOMER_VENDOR',
    gstin: '27AAHFN2468Q1Z1',
    group: 'Automotive',
    contact: 'Prakash Joshi',
    phone: '9823009909',
    city: 'Nashik',
    pincode: '422010',
    stateCode: '27',
  },
  {
    name: 'Mahalaxmi Tool Steels',
    type: 'VENDOR',
    gstin: '27AABCM8642R1ZB',
    group: 'Suppliers',
    contact: 'Dinesh Shah',
    phone: '9820011011',
    city: 'Mumbai',
    pincode: '400093',
    stateCode: '27',
  },
  {
    name: 'Ahmedabad Hot Runner Systems',
    type: 'VENDOR',
    gstin: '24AAAHA9753S1ZN',
    group: 'Suppliers',
    contact: 'Jignesh Desai',
    phone: '9879012022',
    city: 'Ahmedabad',
    pincode: '380015',
    stateCode: '24',
  },
  {
    name: 'Coimbatore Cutting Tools',
    type: 'VENDOR',
    gstin: '33AABCC1593T1ZH',
    group: 'Suppliers',
    contact: 'Murugan Pillai',
    phone: '9842013033',
    city: 'Coimbatore',
    pincode: '641014',
    stateCode: '33',
  },
];

/** Customers, vendors and one cash customer, saved through the real party rules. */
export function seedParties(store: DemoStore, rand: () => number): void {
  const now = store.clock.now().toISOString();
  const groups = new Map<string, string>();
  for (const name of ['Automotive', 'Consumer Goods', 'Suppliers']) {
    groups.set(name, createPartyGroup(store, name).id);
  }

  for (const spec of PARTIES) {
    const stateName = stateNameFor(spec.stateCode);
    const amount = `${randomInt(rand, 0, 8) * 12500}.00`;
    const address = {
      address1: `${randomInt(rand, 3, 120)}, ${pick(rand, ['Industrial Estate', 'MIDC Phase 2', 'Udyog Nagar', 'Sector 5 Industrial Area'])}`,
      address2: '',
      landmark: '',
      country: 'India',
      state: stateName,
      state_code: spec.stateCode,
      city: spec.city,
      pincode: spec.pincode,
    };
    savePartyRecord(store, {
      ...blankPartyDto(now),
      company_type: spec.type,
      company_name: spec.name,
      contact_person: spec.contact,
      contact_no: spec.phone,
      email: `accounts@${spec.name.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      registration_type: 'REGULAR',
      gstin: spec.gstin,
      pan: spec.gstin.slice(2, 12),
      billing_address: address,
      group_id: groups.get(spec.group) ?? null,
      credit_limit: spec.type === 'VENDOR' ? null : `${randomInt(rand, 2, 10) * 50000}.00`,
      due_days: pick(rand, [15, 30, 45, 60]),
      customer_balance:
        spec.type === 'VENDOR'
          ? { balance_type: 'DEBIT', amount: '0.00' }
          : { balance_type: 'DEBIT', amount },
      vendor_balance:
        spec.type === 'CUSTOMER'
          ? { balance_type: 'CREDIT', amount: '0.00' }
          : { balance_type: 'CREDIT', amount },
    });
  }

  savePartyRecord(store, {
    ...blankPartyDto(now),
    company_name: 'Walk-in Customer (Cash)',
    contact_person: 'Counter sale',
    contact_no: '9000000000',
    registration_type: 'UNREGISTERED',
    billing_address: {
      address1: 'Counter sale',
      address2: '',
      landmark: '',
      country: 'India',
      state: 'Maharashtra',
      state_code: '27',
      city: 'Pune',
      pincode: '411026',
    },
  });
}
