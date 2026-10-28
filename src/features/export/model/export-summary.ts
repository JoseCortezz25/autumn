import { EXPORT_OUTCOMES } from '../api/export.contracts';
import type { ExportResultDto } from '../api/export.contracts';
import { exportMessages } from '../messages';

export const EXPORT_NOTICE_TONES = {
  success: 'success',
  warning: 'warning',
  error: 'error'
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
