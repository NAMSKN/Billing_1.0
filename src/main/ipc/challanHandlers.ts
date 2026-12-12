import { dialog, shell } from 'electron';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { IpcChannel } from '@shared/ipc';
import * as v from '../ipcValidate';
import { ChallanFinalizationError } from '../app/challanService';
import { challanFromDto, challanToDto } from '../app/challanDtoMappers';
import type { ChallanDto } from '@shared/challanDto';
import { ChallanPdfService } from '../pdf/challanPdfService';
import { IpcThrown } from './handle';
import { DOCUMENT_STATUSES, pageFilter, pageMeta } from './payloads';
import type { IpcContext } from './context';

export function registerChallanHandlers(ctx: IpcContext): void {
  const { application, handle, paths } = ctx;
  const { challanService } = application;
  const challanPdfService = new ChallanPdfService();
  // --- Delivery Challans ---
  handle(IpcChannel.ChallanCreateDraft, async () => challanToDto(challanService.createDraft()));

  handle(IpcChannel.ChallanSaveDraft, async (payload) => {
    const challan = challanFromDto(v.record(payload, 'Challan') as unknown as ChallanDto);
    challanService.saveDraft(challan);
    return { challan: challanToDto(challanService.get(challan.id)!) };
  });

  handle(IpcChannel.ChallanGet, async (id) => {
    const c = challanService.get(v.id(id, 'Challan id'));
    return c ? challanToDto(c) : null;
  });

  handle(IpcChannel.ChallanListSummaries, async () =>
    challanService.listSummaries().map(challanToDto),
  );

  handle(IpcChannel.ChallanListPage, async (payload) => {
    const filter = pageFilter(payload, DOCUMENT_STATUSES);
    const page = challanService.listPage(filter);
    return { ...pageMeta(filter, page.total), rows: page.rows.map(challanToDto) };
  });

  handle(IpcChannel.ChallanFinalize, async (payload) => {
    const p = v.record(payload);
    const challanId = v.id(p.id, 'Challan id');
    const challanDate = v.dateText(p.challanDate, 'Challan date');
    try {
      const c = challanService.finalize(challanId, {
        challanDate: new Date(challanDate),
        today: new Date(),
      });
      return challanToDto(c);
    } catch (err) {
      if (err instanceof ChallanFinalizationError && err.issues?.length) {
        throw new IpcThrown(
          'CHALLAN_FINALIZATION_BLOCKED',
          err.message,
          err.issues.map((message) => ({ field: '', message, severity: 'blocking' as const })),
        );
      }
      throw err;
    }
  });

  handle(IpcChannel.ChallanCancel, async (payload) => {
    const p = v.record(payload);
    return challanToDto(
      challanService.cancel(
        v.id(p.id, 'Challan id'),
        v.text(p.reason, 'Cancellation reason', 500),
        new Date(),
      ),
    );
  });

  handle(IpcChannel.ChallanDuplicate, async (id) =>
    challanToDto(challanService.duplicate(v.id(id, 'Challan id'))),
  );

  handle(IpcChannel.ChallanDeleteDraft, async (id) => {
    challanService.deleteDraft(v.id(id, 'Challan id'));
    return true;
  });

  handle(IpcChannel.ChallanPdfPreview, async (id) => {
    const challan = challanService.get(v.id(id, 'Challan id'));
    if (challan === null) throw new Error('challan not found');
    const pdf = await challanPdfService.render(challan);
    const previewDir = join(paths.dataDir, 'previews');
    await mkdir(previewDir, { recursive: true });
    const file = join(previewDir, `challan_preview_${challan.id}.pdf`);
    await writeFile(file, pdf);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return file;
  });

  handle(IpcChannel.ChallanPdfExport, async (payload) => {
    // The save location always comes from the main-process dialog, never the renderer.
    const challan = challanService.get(v.id(v.record(payload).id, 'Challan id'));
    if (challan === null) throw new Error('challan not found');
    if (!challan.challan_number) throw new Error('only finalized challans can be exported');

    const defaultPath = ChallanPdfService.defaultExportPath(
      paths.exportsDir,
      challan.challan_number,
    );
    const result = await dialog.showSaveDialog({
      title: 'Export Delivery Challan PDF',
      defaultPath,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) throw new Error('export cancelled');
    return challanPdfService.export(challan, result.filePath);
  });
}
