import { dialog } from 'electron';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { PartyValidationError, DuplicatePartyError } from '../app/partyService';
import { partyToDto, partyInputFromDto, groupToDto } from '../app/partyDtoMappers';
import { PartyExcelImporter, type ImportPreview } from '../party/excelImport';
import { PartyExcelExporter } from '../party/excelExport';
import type { ExportRequest, ImportPreviewDto, PartyDto, PartyListRequest } from '@shared/partyDto';
import { type PartyType } from '@shared/domain/party';
import { randomUUID } from 'node:crypto';
import { IpcThrown } from './handle';
import { PARTY_ROLES, PARTY_IMPORT_AS, PARTY_EXPORT_SCOPES } from './payloads';
import type { IpcContext } from './context';

export function registerPartyHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  // --- Parties (unified customer/vendor master) ---
  const { partyService, partyGroupService } = application;

  function roleOf(role: PartyListRequest['role']): PartyType | null {
    return role === 'ALL' ? null : role;
  }

  handle(IpcChannel.PartyList, async (payload) => {
    const raw = v.optionalRecord(payload);
    const p: PartyListRequest = {
      role: v.optionalOneOf(raw.role, PARTY_ROLES, 'Party role') ?? 'ALL',
      includeArchived: v.optionalBool(raw.includeArchived, 'Include archived'),
      search: v.optionalText(raw.search, 'Search', 200),
    };
    const parties = p.search
      ? partyService.search(p.search, roleOf(p.role), p.includeArchived)
      : partyService.list(roleOf(p.role), p.includeArchived);
    return parties.map(partyToDto);
  });

  handle(IpcChannel.PartyGet, async (id) => {
    const party = partyService.get(v.id(id, 'Party id'));
    return party ? partyToDto(party) : null;
  });

  handle(IpcChannel.PartySave, async (payload) => {
    const dto = v.record(payload, 'Party') as unknown as PartyDto;
    if (dto.id) v.id(dto.id, 'Party id');
    const input = partyInputFromDto(dto);
    try {
      const saved = dto.id
        ? partyService.updateParty(dto.id, input, dto.is_active)
        : partyService.createParty(input);
      return partyToDto(saved);
    } catch (err) {
      if (err instanceof PartyValidationError) {
        throw new IpcThrown(
          'PARTY_INVALID',
          err.errors[0] ?? 'Please fix the highlighted fields.',
          err.errors.map((message) => ({ field: '', message, severity: 'blocking' as const })),
        );
      }
      if (err instanceof DuplicatePartyError) {
        throw new IpcThrown('PARTY_DUPLICATE', err.message);
      }
      throw err;
    }
  });

  handle(IpcChannel.PartyArchive, async (id) => {
    return partyService.archive(v.id(id, 'Party id'));
  });

  handle(IpcChannel.PartyGroupList, async () =>
    partyGroupService.listGroups(false).map(groupToDto),
  );

  handle(IpcChannel.PartyGroupCreate, async (name) =>
    groupToDto(partyGroupService.createGroup(v.requiredText(name, 'Group name', 200))),
  );

  // Import: buildPreview parses+validates; the parsed preview is held server-side
  // keyed by a token so commit reuses it without re-uploading.
  const importCache = new Map<string, ImportPreview>();

  handle(IpcChannel.PartyImportPreview, async (payload) => {
    const p = {
      importAs: v.oneOf(v.record(payload).importAs, PARTY_IMPORT_AS, 'Import type'),
    };
    // Pick the file in the main process (the sandboxed renderer has no fs path).
    const picked = await dialog.showOpenDialog({
      title: 'Import Customers / Vendors from Excel',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) throw new Error('import cancelled');
    const importer = new PartyExcelImporter(partyService);
    const preview = await importer.buildPreview(picked.filePaths[0], p.importAs);
    const token = randomUUID();
    importCache.set(token, preview);
    const dto: ImportPreviewDto = {
      token,
      header_errors: preview.header_errors,
      rows: preview.rows.map((r) => ({
        row_number: r.row_number,
        company_name: r.data?.company_name ?? '(invalid row)',
        errors: r.errors,
        duplicate_of_name: r.duplicate_of_name,
        resolution: r.resolution,
        valid: r.data !== null,
      })),
      valid_count: preview.rows.filter((r) => r.data !== null).length,
      error_count: preview.rows.filter((r) => r.data === null).length,
      duplicate_count: preview.rows.filter((r) => r.data !== null && r.duplicate_of_id).length,
    };
    return dto;
  });

  handle(IpcChannel.PartyImportCommit, async (token) => {
    const key = v.id(token, 'Import session');
    const preview = importCache.get(key);
    if (!preview) throw new Error('import session expired; please re-open the file');
    const importer = new PartyExcelImporter(partyService);
    const result = importer.commit(preview);
    importCache.delete(key);
    return result;
  });

  handle(IpcChannel.PartyExport, async (payload) => {
    const raw = v.record(payload);
    const req: ExportRequest = {
      scope: v.oneOf(raw.scope, PARTY_EXPORT_SCOPES, 'Export scope'),
      includeArchived: v.optionalBool(raw.includeArchived, 'Include archived'),
    };
    const suggested = `parties_${req.scope.toLowerCase()}.xlsx`;
    const result = await dialog.showSaveDialog({
      title: 'Export Customers / Vendors',
      defaultPath: join(paths.exportsDir, suggested),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    const exporter = new PartyExcelExporter(partyService, partyGroupService);
    return exporter.export(req.scope, result.filePath, req.includeArchived);
  });
}
