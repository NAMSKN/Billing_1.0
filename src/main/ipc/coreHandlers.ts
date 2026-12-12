import { net } from 'electron';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import type { CalcPreviewRequest, CompanyDto, CustomerDto } from '@shared/dto';
import { computePreview } from '../app/calcPreview';
import {
  companyFromDto,
  companyToDto,
  customerFromDto,
  customerToDto,
  taxConfigFromDto,
  taxConfigToDto,
} from '../app/dtoMappers';
import type { SettingsDefaults } from '@shared/domain/repositories';
import { IpcThrown } from './handle';
import type { IpcContext } from './context';

export function registerCoreHandlers(ctx: IpcContext): void {
  const { application, handle } = ctx;
  const { companyRepo, customerRepo, settingsService } = application;
  // --- Calculation preview (pure) ---
  handle(IpcChannel.CalcPreview, async (payload) =>
    computePreview(v.record(payload, 'Calculation request') as unknown as CalcPreviewRequest),
  );

  // --- Company / settings ---
  handle(IpcChannel.CompanyGet, async () => {
    const c = companyRepo.getActive();
    return c ? companyToDto(c) : null;
  });
  handle(IpcChannel.CompanySave, async (payload) => {
    const company = companyFromDto(v.record(payload, 'Company') as unknown as CompanyDto);
    if (!company.id) {
      company.id = crypto.randomUUID();
    }
    companyRepo.save(company);
    return companyToDto(company);
  });

  handle(IpcChannel.SettingsGet, async () => ({
    tax: taxConfigToDto(settingsService.getTaxRateConfig()),
    numbering: settingsService.getNumberingConfig(),
    defaults: settingsService.getDefaults(),
  }));
  handle(IpcChannel.SettingsSave, async (payload) => {
    const p = v.record(payload, 'Settings');
    const tax = v.record(p.tax, 'Tax settings') as unknown as ReturnType<typeof taxConfigToDto>;
    const numbering = v.record(p.numbering, 'Numbering settings') as unknown as ReturnType<
      typeof settingsService.getNumberingConfig
    >;
    const defaults = v.record(p.defaults, 'Default settings') as unknown as SettingsDefaults;
    settingsService.saveTaxRateConfig(taxConfigFromDto(tax));
    settingsService.saveNumberingConfig(numbering);
    settingsService.saveDefaults(defaults);
    return true;
  });

  // --- Customers ---
  handle(IpcChannel.CustomerList, async (payload) => {
    const p = v.optionalRecord(payload);
    const includeInactive = v.optionalBool(p.includeInactive, 'Include inactive');
    return customerRepo.list(includeInactive).map(customerToDto);
  });
  handle(IpcChannel.CustomerGet, async (id) => {
    const c = customerRepo.get(v.id(id, 'Customer id'));
    return c ? customerToDto(c) : null;
  });
  handle(IpcChannel.CustomerSave, async (payload) => {
    const customer = customerFromDto(v.record(payload, 'Customer') as unknown as CustomerDto);
    if (!customer.id) customer.id = crypto.randomUUID();
    customerRepo.save(customer);
    return customerToDto(customer);
  });
  handle(IpcChannel.CustomerArchive, async (id) => {
    customerRepo.archive(v.id(id, 'Customer id'));
    return true;
  });

  // --- Dashboard report ---
  handle(IpcChannel.DashboardReport, async () => application.reportService.build());

  // Online mode: `internet` is the OS's view of connectivity (a network is up),
  // not a guarantee that a given site is reachable.
  handle(IpcChannel.OnlineModeGet, async () => ({
    enabled: settingsService.isOnlineModeEnabled(),
    internet: net.isOnline(),
  }));
  handle(IpcChannel.OnlineModeSet, async (enabled) => {
    if (typeof enabled !== 'boolean') throw new IpcThrown('VALIDATION', 'Choose on or off');
    settingsService.setOnlineModeEnabled(enabled);
    return { enabled: settingsService.isOnlineModeEnabled(), internet: net.isOnline() };
  });

  handle(IpcChannel.InventoryGet, async () => settingsService.isInventoryEnabled());
  handle(IpcChannel.InventorySet, async (enabled) => {
    settingsService.setInventoryEnabled(v.bool(enabled, 'Inventory'));
    return settingsService.isInventoryEnabled();
  });
}
