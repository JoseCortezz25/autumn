import { ipcInvoke } from '@/shared/ipc/client';
import { PDF_EXPORT_HEADERS } from './export.contracts';
import type {
  ExportResultDto,
  ExportScopeDto,
  PdfExportSessionDto
} from './export.contracts';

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

/**
 * Opens the folder picker and starts a PDF export; `null` when the picker
 * is dismissed. The returned notes are rendered in the webview.
 */
export function beginPdfExport(
  scope: ExportScopeDto
): Promise<PdfExportSessionDto | null> {
  return ipcInvoke<PdfExportSessionDto | null>('begin_pdf_export', {
    request: { scope }
  });
}

/** Sends one note's PDF as a raw binary IPC body (no JSON number array). */
export function writePdfExportFile(
  sessionId: string,
  noteId: string,
  bytes: Uint8Array
): Promise<void> {
  return ipcInvoke<void>('write_pdf_export_file', bytes, {
    headers: {
      [PDF_EXPORT_HEADERS.sessionId]: sessionId,
      [PDF_EXPORT_HEADERS.noteId]: noteId
    }
  });
}

/** Ends a PDF export and returns its summary. */
export function finishPdfExport(sessionId: string): Promise<ExportResultDto> {
  return ipcInvoke<ExportResultDto>('finish_pdf_export', {
    request: { sessionId }
  });
}
