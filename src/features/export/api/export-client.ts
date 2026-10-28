import { ipcInvoke } from '@/shared/ipc/client';
import type { ExportResultDto } from './export.contracts';

/**
 * Export commands. The destination folder is picked by a native dialog that
 * Rust opens; the webview never sends a filesystem path.
 */
export function exportNote(noteId: string): Promise<ExportResultDto> {
  return ipcInvoke<ExportResultDto>('export_note', { request: { noteId } });
}

export function exportGroup(groupId: string): Promise<ExportResultDto> {
  return ipcInvoke<ExportResultDto>('export_group', { request: { groupId } });
}

export function exportAllNotes(): Promise<ExportResultDto> {
  return ipcInvoke<ExportResultDto>('export_all_notes');
}
