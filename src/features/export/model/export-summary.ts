import { EXPORT_OUTCOMES } from '../api/export.contracts';
import type { ExportResultDto } from '../api/export.contracts';
import { exportMessages } from '../messages';
import type { PdfExportOutcome } from './run-pdf-export';

export const EXPORT_NOTICE_TONES = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  /** An export still running (never dismissed on a timer). */
  progress: 'progress'
} as const;

export type ExportNoticeTone =
  (typeof EXPORT_NOTICE_TONES)[keyof typeof EXPORT_NOTICE_TONES];

export interface ExportNotice {
  tone: ExportNoticeTone;
  message: string;
}

/** User-facing summary of an export, or `null` when the user cancelled. */
export function summarizeExport(result: ExportResultDto): ExportNotice | null {
  if (result.outcome === EXPORT_OUTCOMES.cancelled) {
    return null;
  }
  const parts: string[] = [
    exportMessages.completed(result.notesWritten, result.folderName ?? '')
  ];
  if (result.imagesWritten > 0) {
    parts.push(exportMessages.images(result.imagesWritten));
  }
  if (result.missingImages > 0) {
    parts.push(exportMessages.missingImages(result.missingImages));
  }
  return {
    tone:
      result.missingImages > 0
        ? EXPORT_NOTICE_TONES.warning
        : EXPORT_NOTICE_TONES.success,
    message: parts.join(' ')
  };
}

/** Notice shown while a PDF export renders note `current` of `total`. */
export function pdfProgressNotice(
  current: number,
  total: number
): ExportNotice {
  return {
    tone: EXPORT_NOTICE_TONES.progress,
    message: exportMessages.pdfProgress(current, total)
  };
}

/**
 * Summary of a PDF export: what Rust wrote, plus the notes the webview could
 * not render or write and the images left out. When nothing could be
 * written although notes failed, it is an error.
 */
export function summarizePdfExport(outcome: PdfExportOutcome): ExportNotice {
  const { result, failedNotes, missingImages } = outcome;
  const parts: string[] = [
    exportMessages.pdfCompleted(result.notesWritten, result.folderName ?? '')
  ];
  if (failedNotes > 0) {
    parts.push(exportMessages.pdfFailedNotes(failedNotes));
  }
  if (missingImages > 0) {
    parts.push(exportMessages.pdfMissingImages(missingImages));
  }
  const tone =
    failedNotes > 0 && result.notesWritten === 0
      ? EXPORT_NOTICE_TONES.error
      : failedNotes > 0 || missingImages > 0
        ? EXPORT_NOTICE_TONES.warning
        : EXPORT_NOTICE_TONES.success;
  return { tone, message: parts.join(' ') };
}
