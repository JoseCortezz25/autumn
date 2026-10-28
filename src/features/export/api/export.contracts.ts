/** Wire contracts mirroring `src-tauri/src/features/export/dto.rs`. */
export const EXPORT_OUTCOMES = {
  completed: 'completed',
  cancelled: 'cancelled'
} as const;

export type ExportOutcome =
  (typeof EXPORT_OUTCOMES)[keyof typeof EXPORT_OUTCOMES];

export interface ExportResultDto {
  outcome: ExportOutcome;
  notesWritten: number;
  imagesWritten: number;
  /** Image references left unchanged because the image no longer exists. */
  missingImages: number;
  /** Name (never the path) of the folder that received the files. */
  folderName: string | null;
}
