import type { CashEntryRecord } from '@shared/domain/cashBook';
import type { CostCentreRecord } from '@shared/domain/costCentres';
import { isoAt, pick, randomInt, shiftDays } from '../ids';
import type { DemoStore } from '../store';

interface CashTemplate {
  type: 'in' | 'out';
  category: string;
  names: readonly string[];
  minRupees: number;
  maxRupees: number;
}

const TEMPLATES: readonly CashTemplate[] = [
  {
    type: 'out',
    category: 'Tea & snacks',
    names: ['Canteen', 'Tea stall'],
    minRupees: 150,
    maxRupees: 900,
  },
  {
    type: 'out',
    category: 'Transport',
    names: ['Auto rickshaw', 'Tempo hire', 'Courier'],
    minRupees: 300,
    maxRupees: 3500,
  },
  {
    type: 'out',
    category: 'Salary',
    names: ['Helper wages', 'Overtime payment'],
    minRupees: 2500,
    maxRupees: 18000,
  },
  {
    type: 'out',
    category: 'Raw Material / Tooling',
    names: ['Cutter insert purchase', 'Grinding wheel', 'Cutting oil'],
    minRupees: 800,
    maxRupees: 12000,
  },
  {
    type: 'out',
    category: 'Electricity / Utilities',
    names: ['Shed electricity', 'Water tanker'],
    minRupees: 1200,
    maxRupees: 9500,
  },
  {
    type: 'in',
    category: 'Sales',
    names: ['Counter sale', 'Scrap sale'],
    minRupees: 1500,
    maxRupees: 30000,
  },
  {
    type: 'in',
    category: 'Advance',
    names: ['Advance against mould order'],
    minRupees: 10000,
    maxRupees: 60000,
  },
];

/** An opening balance and about twenty random cash entries over the last 45 days. */
export function seedCashBook(store: DemoStore, rand: () => number): void {
  const now = store.clock.now();
  const add = (entry: Omit<CashEntryRecord, 'id' | 'created_at'>, createdDays: number): void => {
    const record: CashEntryRecord = {
      ...entry,
      id: store.newId(),
      created_at: isoAt(now, createdDays, '10:00:00'),
    };
    store.cashEntries.set(record.id, record);
  };

  add(
    {
      type: 'in',
      amount_paise: 5_000_000,
      entry_date: shiftDays(now, -60),
      name: 'Owner',
      note: 'Cash in hand at the start of the book',
      category: 'Opening balance',
    },
    -60,
  );

  for (let i = 0; i < 20; i += 1) {
    const template = pick(rand, TEMPLATES);
    const daysAgo = randomInt(rand, 0, 45);
    add(
      {
        type: template.type,
        amount_paise: randomInt(rand, template.minRupees, template.maxRupees) * 100,
        entry_date: shiftDays(now, -daysAgo),
        name: pick(rand, template.names),
        note: '',
        category: template.category,
      },
      -daysAgo,
    );
  }
}

/** Four cost centres: three machines/sections and one project. */
export function seedCostCentres(store: DemoStore): void {
  const created = isoAt(store.clock.now(), -150);
  const centres: { name: string; code: string }[] = [
    { name: 'CNC Machine 1', code: 'CNC1' },
    { name: 'VMC Machine 2', code: 'VMC2' },
    { name: 'EDM Section', code: 'EDM' },
    { name: 'Project - Bottle Cap Mould', code: 'BCAP' },
  ];
  for (const centre of centres) {
    const record: CostCentreRecord = {
      id: store.newId(),
      name: centre.name,
      code: centre.code,
      is_archived: 0,
      created_at: created,
    };
    store.costCentres.set(record.id, record);
  }
}
