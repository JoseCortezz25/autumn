import { useEffect, useState } from 'react';
import { exportAllNotes, exportGroup, exportNote } from '../api/export-client';
import type { ExportResultDto } from '../api/export.contracts';
import { EXPORT_NOTICE_TONES, summarizeExport } from '../model/export-summary';
import type { ExportNotice } from '../model/export-summary';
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

/** Runs one export at a time and turns its result into a non-blocking notice. */
export function useNotesExport(): NotesExport {
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<ExportNotice | null>(null);

  useEffect(() => {
    if (!notice || notice.tone === EXPORT_NOTICE_TONES.error) {
      return undefined;
    }
    const timer = window.setTimeout(
      () => setNotice(null),
      EXPORT_NOTICE_TIMEOUT_MS
    );
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function run(task: () => Promise<ExportResultDto>) {
    if (isExporting) {
      return;
    }
    setIsExporting(true);
    setNotice(null);
    try {
      // A cancelled folder picker yields `null`: nothing to report.
      setNotice(summarizeExport(await task()));
    } catch (error: unknown) {
      setNotice({
        tone: EXPORT_NOTICE_TONES.error,
        message: failureMessage(error)
      });
    } finally {
      setIsExporting(false);
    }
  }

  return {
    isExporting,
    notice,
    exportNote: noteId => void run(() => exportNote(noteId)),
    exportGroup: groupId => void run(() => exportGroup(groupId)),
    exportAll: () => void run(exportAllNotes),
    dismissNotice: () => setNotice(null)
  };
}
