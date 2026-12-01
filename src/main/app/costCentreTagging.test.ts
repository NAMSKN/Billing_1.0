import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { InvoiceStatus } from '@shared/domain/enums';
import type { Invoice } from '@shared/domain/models';
import { connectMemory } from '../db/connection';
import { buildApplicationFromDb, type Application } from './composition';
import { InvoiceServiceError } from './invoiceService';
import { invoiceFromDto, invoiceToDto } from './dtoMappers';
import { costCentreReport } from '@shared/domain/costCentres';
import { costCentreSources } from '@shared/domain/invoiceReports';

const VMC = '44444444-4444-4444-8444-444444444444';
const LATHE = '55555555-5555-4555-8555-555555555555';
const CREATED = '2026-08-01T10:00:00.000Z';

let app: Application;

beforeEach(() => {
  app = buildApplicationFromDb(connectMemory());
  app.costCentreRepo.save({ id: VMC, name: 'VMC 850', code: 'VMC1', created_at: CREATED });
  app.costCentreRepo.save({ id: LATHE, name: 'Lathe-02', code: 'LAT2', created_at: CREATED });
});
afterEach(() => app.close());

/** A draft saved straight as FINALIZED: these tests cover tagging, not finalization. */
function finalized(number: string): Invoice {
  const draft = app.invoiceService.createDraft();
  const inv: Invoice = { ...draft, status: InvoiceStatus.FINALIZED, invoice_number: number };
  app.invoiceRepo.save(inv);
  return inv;
}

describe('cost centre tagging', () => {
  it('tags, retags and untags a finalized invoice without touching anything else', () => {
    const inv = finalized('SE/26-27/001');
    app.invoiceService.setCostCentre(inv.id, VMC);
    expect(app.invoiceService.get(inv.id)!.cost_centre_id).toBe(VMC);

    app.invoiceService.setCostCentre(inv.id, LATHE.toUpperCase());
    const back = app.invoiceService.get(inv.id)!;
    expect(back.cost_centre_id).toBe(LATHE);
    expect(back.status).toBe(InvoiceStatus.FINALIZED);
    expect(back.invoice_number).toBe('SE/26-27/001');

    app.invoiceService.setCostCentre(inv.id, null);
    expect(app.invoiceService.get(inv.id)!.cost_centre_id).toBeNull();
  });

  it('saves the tag with a draft through the normal save path', () => {
    const draft = app.invoiceService.createDraft();
    const dto = { ...invoiceToDto(draft), cost_centre_id: VMC };
    app.invoiceService.saveDraft(invoiceFromDto(dto));
    expect(app.invoiceService.get(draft.id)!.cost_centre_id).toBe(VMC);
  });

  it('keeps the tag on a duplicate', () => {
    const inv = finalized('SE/26-27/002');
    app.invoiceService.setCostCentre(inv.id, VMC);
    expect(app.invoiceService.duplicate(inv.id).cost_centre_id).toBe(VMC);
  });

  it('refuses unknown or archived cost centres and cancelled invoices', () => {
    const inv = finalized('SE/26-27/003');
    expect(() =>
      app.invoiceService.setCostCentre(inv.id, '66666666-6666-4666-8666-666666666666'),
    ).toThrow(InvoiceServiceError);

    app.costCentreRepo.archive(LATHE);
    expect(() => app.invoiceService.setCostCentre(inv.id, LATHE)).toThrow(/archived/);

    app.invoiceRepo.save({ ...app.invoiceService.get(inv.id)!, status: InvoiceStatus.CANCELLED });
    expect(() => app.invoiceService.setCostCentre(inv.id, VMC)).toThrow(/cancelled/);
  });

  it('keeps an existing tag when its cost centre is archived later', () => {
    const inv = finalized('SE/26-27/004');
    app.invoiceService.setCostCentre(inv.id, LATHE);
    app.costCentreRepo.archive(LATHE);
    expect(() => app.invoiceService.setCostCentre(inv.id, LATHE)).not.toThrow();
    expect(app.invoiceService.get(inv.id)!.cost_centre_id).toBe(LATHE);
  });
});

describe('cost centre report grouping', () => {
  it('reports tagged invoices under their centre and the rest as untagged', () => {
    const totals = {
      total_taxable: '12280.00',
      total_cgst: '1105.20',
      total_sgst: '1105.20',
      total_igst: '0.00',
      grand_total: '14490.00',
    };
    const base = { kind: 'SALES', status: 'FINALIZED', invoice_date: '2026-08-10', totals };
    const report = costCentreReport({
      centres: [{ id: VMC, name: 'VMC 850', code: 'VMC1', isArchived: false, createdAt: CREATED }],
      ...costCentreSources([
        { ...base, id: 'a', cost_centre_id: VMC },
        { ...base, id: 'b', cost_centre_id: null },
      ]),
    });
    const byId = new Map(report.rows.map((r) => [r.id, r]));
    expect(byId.get(VMC)!.salesTaxable).toBe(12280);
    expect(byId.get('__untagged')!.salesTaxable).toBe(12280);
    expect(report.total.salesTaxable).toBe(24560);
  });
});
