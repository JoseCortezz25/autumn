import { useEffect, useRef, useState } from 'react';
import {
  beginPdfExport,
  exportAllNotes,
  exportGroup,
  exportNote,
  finishPdfExport,
  writePdfExportFile
} from '../api/export-client';
import { EXPORT_SCOPE_KINDS } from '../api/export.contracts';
import type { ExportScopeDto, PdfExportNoteDto } from '../api/export.contracts';
import {
  EXPORT_NOTICE_TONES,
  pdfProgressNotice,
  summarizeExport,
  summarizePdfExport
} from '../model/export-summary';
import type { ExportNotice } from '../model/export-summary';
import { runPdfExport } from '../model/run-pdf-export';
import type { RenderedNotePdf } from '../model/run-pdf-export';
// Type only: the renderer itself is loaded with `import()` below.
import type * as PdfRenderer from '../pdf/note-pdf-renderer';
import { exportMessages } from '../messages';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getSharedErrorMessage } from '@/shared/i18n/messages';

/** Notices disappear on their own; errors stay until dismissed. */
export const EXPORT_NOTICE_TIMEOUT_MS = 6000;

export interface NotesExport {
  isExporting: boolean;
  notice: ExportNotice | null;
  exportNote: (noteId: string) => void;
  exportGroup: (groupId: string) => void;
  exportAll: () => void;
  exportNotePdf: (noteId: string) => void;
  exportGroupPdf: (groupId: string) => void;
  exportAllPdf: () => void;
  dismissNotice: () => void;
}

function failureMessage(error: unknown): string {
  const appError = toAppError(error);
  const reason =
    appError.code === ERROR_CODES.validationFailed ||
    appError.code === ERROR_CODES.storageError
      ? appError.message
      : getSharedErrorMessage(appError.code);
  return exportMessages.failed(reason);
}

type PdfRendererModule = typeof PdfRenderer;

let pdfRenderer: Promise<PdfRendererModule> | null = null;

/**
 * The PDF renderer chunk (`@react-pdf/renderer` and the layout code), loaded
 * on the first PDF export only. A failed load is retried next time.
 */
function loadPdfRenderer(): Promise<PdfRendererModule> {
  pdfRenderer ??= import('../pdf/note-pdf-renderer').catch((error: unknown) => {
    pdfRenderer = null;
    throw error;
  });
  return pdfRenderer;
}

async function renderNotePdf(note: PdfExportNoteDto): Promise<RenderedNotePdf> {
  const renderer = await loadPdfRenderer();
  return renderer.renderNotePdf(note);
}

/** Runs one export at a time and turns its result into a non-blocking notice. */
export function useNotesExport(): NotesExport {
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<ExportNotice | null>(null);
  // Synchronous guard: two clicks in the same frame still start one export.
  const isRunningRef = useRef(false);

  useEffect(() => {
    if (
      !notice ||
      notice.tone === EXPORT_NOTICE_TONES.error ||
      notice.tone === EXPORT_NOTICE_TONES.progress
    ) {
      return undefined;
    }
    const timer = window.setTimeout(
      () => setNotice(null),
      EXPORT_NOTICE_TIMEOUT_MS
    );
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** `task` resolves to the final notice, or `null` when nothing happened. */
  async function run(task: () => Promise<ExportNotice | null>) {
    if (isExporting || isRunningRef.current) {
      return;
    }
    isRunningRef.current = true;
    setIsExporting(true);
    setNotice(null);
    try {
      // A cancelled folder picker yields `null`: nothing to report.
      setNotice(await task());
    } catch (error: unknown) {
      setNotice({
        tone: EXPORT_NOTICE_TONES.error,
        message: failureMessage(error)
      });
    } finally {
      isRunningRef.current = false;
      setIsExporting(false);
    }
  }

  async function exportPdf(
    scope: ExportScopeDto
  ): Promise<ExportNotice | null> {
    const outcome = await runPdfExport({
      begin: () => beginPdfExport(scope),
      render: renderNotePdf,
      write: writePdfExportFile,
      finish: finishPdfExport,
      onProgress: (current, total) =>
        setNotice(pdfProgressNotice(current, total))
    });
    return outcome ? summarizePdfExport(outcome) : null;
  }

  return {
    isExporting,
    notice,
    exportNote: noteId =>
      void run(async () => summarizeExport(await exportNote(noteId))),
    exportGroup: groupId =>
      void run(async () => summarizeExport(await exportGroup(groupId))),
    exportAll: () =>
      void run(async () => summarizeExport(await exportAllNotes())),
    exportNotePdf: noteId =>
      void run(() => exportPdf({ kind: EXPORT_SCOPE_KINDS.note, noteId })),
    exportGroupPdf: groupId =>
      void run(() => exportPdf({ kind: EXPORT_SCOPE_KINDS.group, groupId })),
    exportAllPdf: () =>
      void run(() => exportPdf({ kind: EXPORT_SCOPE_KINDS.allNotes })),
    dismissNotice: () => setNotice(null)
  };
}
