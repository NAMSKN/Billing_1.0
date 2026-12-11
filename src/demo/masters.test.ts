import { describe, expect, it } from 'vitest';
import { Money } from '@shared/domain/money';
import { blankPartyDto } from './partyModel';
import { blankProductDto } from './productModel';
import { currentStock } from './stockLedger';
import { TEST_NOW, data, failure, testDemo } from './testSupport';

const gstAddress = {
  address1: '12 Industrial Estate',
  address2: '',
  landmark: '',
  country: 'India',
  state: 'Maharashtra',
  state_code: '27',
  city: 'Pune',
  pincode: '411001',
};

const newParty = (overrides: Partial<ReturnType<typeof blankPartyDto>> = {}) => ({
  ...blankPartyDto(TEST_NOW),
  company_name: 'Test Tools Pvt Ltd',
  registration_type: 'REGULAR' as const,
  gstin: '27AABCT1234F1ZA',
  billing_address: gstAddress,
  ...overrides,
});

describe('parties', () => {
  it('saves a valid party and lists it by role', async () => {
    const { api } = testDemo({ withSeedData: false });
    const saved = await data(api.parties.save(newParty({ company_type: 'VENDOR' })));
    expect(saved.id).not.toBe('');
    expect(saved.gstin).toBe('27AABCT1234F1ZA');

    const vendors = await data(api.parties.list({ role: 'VENDOR' }));
    expect(vendors.map((p) => p.company_name)).toEqual(['Test Tools Pvt Ltd']);
    expect(await data(api.parties.list({ role: 'CUSTOMER' }))).toEqual([]);
  });

  it('rejects a registered party without a GSTIN, with field issues', async () => {
    const { api } = testDemo({ withSeedData: false });
    const error = await failure(api.parties.save(newParty({ gstin: '' })));
    expect(error.code).toBe('PARTY_INVALID');
    expect(error.message).toContain('GSTIN is required');
    expect(error.issues?.[0]?.severity).toBe('blocking');
  });

  it('rejects a duplicate GSTIN on create', async () => {
    const { api } = testDemo({ withSeedData: false });
    await data(api.parties.save(newParty()));
    const error = await failure(api.parties.save(newParty({ company_name: 'Another Co' })));
    expect(error.code).toBe('PARTY_DUPLICATE');
  });

  it('updates in place and keeps the creation time', async () => {
    const { api } = testDemo({ withSeedData: false });
    const saved = await data(api.parties.save(newParty()));
    const updated = await data(api.parties.save({ ...saved, contact_person: 'Asha' }));
    expect(updated.id).toBe(saved.id);
    expect(updated.contact_person).toBe('Asha');
    expect(updated.created_at).toBe(saved.created_at);
  });

  it('archives a party out of the default list', async () => {
    const { api } = testDemo({ withSeedData: false });
    const saved = await data(api.parties.save(newParty()));
    expect(await data(api.parties.archive(saved.id))).toBe(true);
    expect(await data(api.parties.list())).toEqual([]);
    expect(await data(api.parties.list({ includeArchived: true }))).toHaveLength(1);
  });

  it('searches by name, contact and GSTIN', async () => {
    const { api } = testDemo();
    const byName = await data(api.parties.list({ search: 'kaveri' }));
    expect(byName.map((p) => p.company_name)).toEqual(['Kaveri Plastics Industries']);
    const byGstin = await data(api.parties.list({ search: '36AACCH' }));
    expect(byGstin.map((p) => p.company_name)).toEqual(['Hyderabad Pipes & Fittings']);
  });

  it('creates party groups with unique names', async () => {
    const { api } = testDemo({ withSeedData: false });
    await data(api.parties.groupCreate('Dealers'));
    const error = await failure(api.parties.groupCreate('dealers'));
    expect(error.message).toContain('already exists');
  });

  it('exposes customer-capable parties through customers.list', async () => {
    const { api } = testDemo();
    const customers = await data(api.customers.list());
    const names = customers.map((c) => c.name);
    expect(names).toContain('Nashik Electricals');
    expect(names).not.toContain('Mahalaxmi Tool Steels');
    const bharat = customers.find((c) => c.name === 'Bharat Auto Components Pvt Ltd');
    expect(bharat?.bill_to.state_code).toBe('27');
    expect(bharat?.bill_to.line).toContain('Pune');
  });
});

describe('products', () => {
  const newProduct = (overrides: Partial<ReturnType<typeof blankProductDto>> = {}) => ({
    ...blankProductDto(TEST_NOW),
    name: 'Spare Nozzle',
    hsn_sac_code: '8480',
    sell_price: '100.00',
    ...overrides,
  });

  it('saves a product and normalizes money strings', async () => {
    const { api } = testDemo({ withSeedData: false });
    const saved = await data(
      api.products.save(newProduct({ sell_price: '99.5', name: '  Spare Nozzle ' })),
    );
    expect(saved.name).toBe('Spare Nozzle');
    expect(saved.sell_price).toBe('99.50');
  });

  it('rejects a negative price', async () => {
    const { api } = testDemo({ withSeedData: false });
    const error = await failure(api.products.save(newProduct({ sell_price: '-1' })));
    expect(error.code).toBe('PRODUCT_INVALID');
    expect(error.message).toContain('Sell Price cannot be negative');
  });

  it('requires a unit for a product and a known unit when given', async () => {
    const { api } = testDemo({ withSeedData: false });
    const missing = await failure(api.products.save(newProduct({ unit_of_measurement: '' })));
    expect(missing.message).toContain('Unit of Measurement is required');
    const unknown = await failure(api.products.save(newProduct({ unit_of_measurement: 'kg' })));
    expect(unknown.message).toContain('Unit of Measurement must be one of');
  });

  it('rejects a duplicate barcode', async () => {
    const { api } = testDemo({ withSeedData: false });
    await data(api.products.save(newProduct({ barcode_no: '890123' })));
    const error = await failure(
      api.products.save(newProduct({ name: 'Other', barcode_no: '890123' })),
    );
    expect(error.code).toBe('PRODUCT_DUPLICATE');
  });

  it('drops stock settings from a service', async () => {
    const { api } = testDemo({ withSeedData: false });
    const saved = await data(
      api.products.save(
        newProduct({ item_type: 'SERVICE', opening_qty: '5', low_stock_alert: '2' }),
      ),
    );
    expect(saved.opening_qty).toBeNull();
    expect(saved.low_stock_alert).toBeNull();
  });

  it('archives out of the sellable list and filters by item type', async () => {
    const { api } = testDemo();
    const services = await data(api.products.list({ itemType: 'SERVICE' }));
    expect(services.length).toBeGreaterThan(0);
    expect(services.every((p) => p.item_type === 'SERVICE')).toBe(true);

    const target = services[0];
    if (!target) throw new Error('seed has no services');
    await data(api.products.archive(target.id));
    const sellable = await data(api.products.sellable());
    expect(sellable.some((p) => p.id === target.id)).toBe(false);
  });

  it('renames and archives product groups', async () => {
    const { api } = testDemo({ withSeedData: false });
    const group = await data(api.products.groupCreate('Dies'));
    const renamed = await data(api.products.groupRename({ id: group.id, name: 'Die Sets' }));
    expect(renamed.name).toBe('Die Sets');
    await data(api.products.groupArchive(group.id));
    expect(await data(api.products.groupList())).toEqual([]);
  });
});

describe('stock', () => {
  async function stockRowByName(name: string) {
    const { api, store } = testDemo();
    const rows = await data(api.stock.list());
    const row = rows.find((r) => r.name === name);
    if (!row) throw new Error(`no stock row for ${name}`);
    return { api, store, row };
  }

  it('lists seeded stock with the low-stock flag', async () => {
    const { api } = testDemo();
    const rows = await data(api.stock.list());
    const nozzle = rows.find((r) => r.name === 'Hot Runner Nozzle');
    expect(nozzle).toMatchObject({ current: '5', low_stock_alert: '6', is_low: true });
    const base = rows.find((r) => r.name === 'Core Insert H13');
    expect(base?.is_low).toBe(false);
  });

  it('adjusts to an absolute quantity and logs the movement', async () => {
    const { api, row } = await stockRowByName('Guide Pillar & Bush Set');
    const first = await data(
      api.stock.adjust({ product_id: row.product_id, final_qty: '25.5', remarks: 'Recount' }),
    );
    expect(first).toEqual({ adjusted: 1, unchanged: 0 });
    const again = await data(
      api.stock.adjust({ product_id: row.product_id, final_qty: '25.5', remarks: 'Recount' }),
    );
    expect(again).toEqual({ adjusted: 0, unchanged: 1 });

    const log = await data(api.stock.log({ product_id: row.product_id }));
    const last = log.entries[log.entries.length - 1];
    expect(last).toMatchObject({ info: 'Recount', stock_out: '10.5', stock_in: '' });
    expect(log.entries[0]?.info).toBe('Opening Stock.');
  });

  it('filters the log by date', async () => {
    const { api, row } = await stockRowByName('Guide Pillar & Bush Set');
    const log = await data(
      api.stock.log({ product_id: row.product_id, from: '2026-06-01', to: '2026-06-30' }),
    );
    expect(log.entries.every((e) => e.date >= '2026-06-01' && e.date <= '2026-06-30')).toBe(true);
    expect(log.entries.some((e) => e.info === 'Opening Stock.')).toBe(false);
  });

  it('rejects a non-numeric quantity and an unknown product', async () => {
    const { api, row } = await stockRowByName('Core Insert H13');
    const bad = await failure(
      api.stock.adjust({ product_id: row.product_id, final_qty: 'abc', remarks: '' }),
    );
    expect(bad.code).toBe('VALIDATION');
    const unknown = await failure(
      api.stock.adjust({ product_id: 'nope', final_qty: '1', remarks: '' }),
    );
    expect(unknown.code).toBe('VALIDATION');
  });

  it('applies adjustMany all or nothing', async () => {
    const { api, store, row } = await stockRowByName('Core Insert H13');
    const before = currentStock(store, row.product_id).toString();
    const error = await failure(
      api.stock.adjustMany({
        entries: [
          { product_id: row.product_id, final_qty: '99', remarks: '' },
          { product_id: row.product_id, final_qty: 'x', remarks: '' },
        ],
      }),
    );
    expect(error.code).toBe('VALIDATION');
    expect(currentStock(store, row.product_id).toString()).toBe(before);

    const done = await data(
      api.stock.adjustMany({
        entries: [{ product_id: row.product_id, final_qty: '99', remarks: '' }],
      }),
    );
    expect(done).toEqual({ adjusted: 1, unchanged: 0 });
    expect(currentStock(store, row.product_id).toString()).toBe('99');
  });

  it('reports Excel features as unavailable and keeps inventory on by default', async () => {
    const { api } = testDemo();
    const error = await failure(api.stock.bulkImportPreview());
    expect(error.code).toBe('DEMO_UNAVAILABLE');
    expect(await data(api.inventory.get())).toBe(true);
    expect(await data(api.inventory.set(false))).toBe(false);
  });
});

describe('cash book', () => {
  const entry = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    type: 'out' as const,
    amount_paise: 25000,
    entry_date: '2026-06-10',
    name: 'Tea stall',
    note: '',
    category: 'Tea & snacks',
    created_at: TEST_NOW,
    ...overrides,
  });

  it('saves, lists and deletes an entry', async () => {
    const { api, store } = testDemo({ withSeedData: false });
    const id = store.newId();
    expect(await data(api.cashBook.save(entry(id)))).toBe(true);
    const listed = await data(api.cashBook.list());
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id, amount_paise: 25000 });
    expect(await data(api.cashBook.delete(id))).toBe(true);
    expect(await data(api.cashBook.list())).toEqual([]);
  });

  it('rejects a zero amount, a bad category and a bad date', async () => {
    const { api, store } = testDemo({ withSeedData: false });
    const id = store.newId();
    expect((await failure(api.cashBook.save(entry(id, { amount_paise: 0 })))).message).toContain(
      'amount greater than 0',
    );
    expect((await failure(api.cashBook.save(entry(id, { category: 'Lunch' })))).message).toContain(
      'category',
    );
    expect(
      (await failure(api.cashBook.save(entry(id, { entry_date: '2026-02-30' })))).message,
    ).toContain('valid date');
  });

  it('seeds an opening balance entry', async () => {
    const { api } = testDemo();
    const all = await data(api.cashBook.list());
    expect(all.some((e) => e.category === 'Opening balance' && e.type === 'in')).toBe(true);
  });
});

describe('cost centres', () => {
  it('derives a code from the name and rejects duplicates', async () => {
    const { api, store } = testDemo({ withSeedData: false });
    const id = store.newId();
    await data(api.costCentres.save({ id, name: 'Lathe Shop', code: '', created_at: TEST_NOW }));
    const [saved] = await data(api.costCentres.list());
    expect(saved).toMatchObject({ name: 'Lathe Shop', code: 'LATH', is_archived: 0 });

    const duplicate = await failure(
      api.costCentres.save({
        id: store.newId(),
        name: 'lathe shop',
        code: 'L2',
        created_at: TEST_NOW,
      }),
    );
    expect(duplicate.code).toBe('DUPLICATE');
  });

  it('requires a name and archives', async () => {
    const { api, store } = testDemo({ withSeedData: false });
    const id = store.newId();
    const error = await failure(
      api.costCentres.save({ id, name: ' ', code: '', created_at: TEST_NOW }),
    );
    expect(error.message).toBe('Name is required.');

    await data(api.costCentres.save({ id, name: 'Grinder', code: 'GR', created_at: TEST_NOW }));
    expect(await data(api.costCentres.archive(id))).toBe(true);
    const [after] = await data(api.costCentres.list());
    expect(after?.is_archived).toBe(1);
  });
});

describe('manufacturing', () => {
  async function ids(name: string) {
    const demo = testDemo();
    const products = await data(demo.api.products.list());
    const find = (n: string) => {
      const p = products.find((x) => x.name === n);
      if (!p) throw new Error(`missing ${n}`);
      return p;
    };
    return { ...demo, find, target: find(name) };
  }

  it('returns the seeded bill of materials and batches', async () => {
    const { api, target } = await ids('Injection Mould - 2 Cavity (Bottle Cap)');
    expect(await data(api.manufacturing.getBom(target.id))).toHaveLength(6);
    const batches = await data(api.manufacturing.listBatches());
    expect(batches).toHaveLength(3);
    const dates = batches.map((b) => b.productionDate);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('records production: consumes materials and adds finished stock', async () => {
    const { api, store, find, target } = await ids('Compression Mould - Switch Housing');
    const plate = find('Mould Base Plate P20 (300x300x60)');
    const plateBefore = currentStock(store, plate.id);
    const mouldBefore = currentStock(store, target.id);

    const batch = await data(
      api.manufacturing.recordProduction({ productId: target.id, quantity: 2, date: '2026-06-15' }),
    );
    expect(batch.quantity).toBe('2');
    expect(batch.materials).toHaveLength(6);
    expect(currentStock(store, plate.id).toString()).toBe(plateBefore.minus(2).toString());
    expect(currentStock(store, target.id).toString()).toBe(mouldBefore.plus(2).toString());
    // Cost is exact: it equals the sum of the material costs.
    const total = batch.materials.reduce((sum, m) => sum.plus(String(m.cost)), new Money(0));
    expect(batch.costRupees).toBe(total.toFixed(2));
  });

  it('reverses stock when a batch is deleted', async () => {
    const { api, store, find, target } = await ids('Compression Mould - Switch Housing');
    const plate = find('Mould Base Plate P20 (300x300x60)');
    const before = currentStock(store, plate.id).toString();
    const batch = await data(
      api.manufacturing.recordProduction({ productId: target.id, quantity: 1, date: '2026-06-15' }),
    );
    expect(await data(api.manufacturing.deleteBatch(batch.id))).toBe(true);
    expect(currentStock(store, plate.id).toString()).toBe(before);
    expect(await data(api.manufacturing.deleteBatch(batch.id))).toBe(false);
  });

  it('saves a bill of materials and rejects production without a recipe', async () => {
    const { api, find } = await ids('Core Insert H13');
    const steel = find('P20 Tool Steel Bar (100x100x300)');
    const insert = find('Core Insert H13');
    await data(
      api.manufacturing.saveBom({
        productId: insert.id,
        lines: [{ productId: steel.id, qty: '1.5' }],
      }),
    );
    expect(await data(api.manufacturing.getBom(insert.id))).toEqual([
      { productId: steel.id, qty: '1.5' },
    ]);

    // The steel bar has no recipe, so production is refused with the domain message.
    const error = await failure(
      api.manufacturing.recordProduction({ productId: steel.id, quantity: 1, date: '2026-06-15' }),
    );
    expect(error.message).toContain('Add at least one raw material');
  });
});
