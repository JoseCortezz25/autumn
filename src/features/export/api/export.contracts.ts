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

export const EXPORT_SCOPE_KINDS = {
  note: 'note',
  group: 'group',
  allNotes: 'allNotes'
} as const;

/** Which notes a PDF export covers (`ExportScopeDto`, tagged by `kind`). */
export type ExportScopeDto =
  | { kind: typeof EXPORT_SCOPE_KINDS.note; noteId: string }
  | { kind: typeof EXPORT_SCOPE_KINDS.group; groupId: string }
  | { kind: typeof EXPORT_SCOPE_KINDS.allNotes };

/** A note the webview renders as a PDF. */
export interface PdfExportNoteDto {
  noteId: string;
  title: string;
  content: string;
}

/** An open PDF export: an opaque id and the notes to render, in order. */
export interface PdfExportSessionDto {
  sessionId: string;
  notes: PdfExportNoteDto[];
}

/** Headers read by `write_pdf_export_file` (body = raw PDF bytes). */
export const PDF_EXPORT_HEADERS = {
  sessionId: 'x-notacion-export-session',
  noteId: 'x-notacion-note-id'
} as const;
