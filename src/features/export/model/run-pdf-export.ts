import type {
  ExportResultDto,
  PdfExportNoteDto,
  PdfExportSessionDto
} from '../api/export.contracts';

/** A note rendered by the webview, ready to be written by Rust. */
export interface RenderedNotePdf {
  bytes: Uint8Array;
  /** Images shown as a placeholder because they could not be loaded. */
  missingImages: number;
}

/** The steps of a PDF export, injected so the flow is testable without IPC. */
export interface PdfExportSteps {
  /** Folder picker + session; `null` when the picker is dismissed. */
  begin: () => Promise<PdfExportSessionDto | null>;
  render: (note: PdfExportNoteDto) => Promise<RenderedNotePdf>;
  write: (
    sessionId: string,
    noteId: string,
    bytes: Uint8Array
  ) => Promise<void>;
  finish: (sessionId: string) => Promise<ExportResultDto>;
  /** Before each note: its 1-based position and the number of notes. */
  onProgress: (current: number, total: number) => void;
}

export interface PdfExportOutcome {
  result: ExportResultDto;
  /** Notes that could not be rendered or written (the others still are). */
  failedNotes: number;
  missingImages: number;
}

/**
 * Runs one PDF export: the folder is picked first, then each note is
 * rendered and written one at a time (bounded memory). A note that fails is
 * counted and skipped; the session is always finished once it has started.
 * Returns `null` when the user dismissed the folder picker.
 */
export async function runPdfExport(
  steps: PdfExportSteps
): Promise<PdfExportOutcome | null> {
  const session = await steps.begin();
  if (!session) {
    return null;
  }
  const total = session.notes.length;
  let failedNotes = 0;
  let missingImages = 0;
  for (const [index, note] of session.notes.entries()) {
    steps.onProgress(index + 1, total);
    try {
      const rendered = await steps.render(note);
      await steps.write(session.sessionId, note.noteId, rendered.bytes);
      missingImages += rendered.missingImages;
    } catch {
      failedNotes += 1;
    }
  }
  const result = await steps.finish(session.sessionId);
  return { result, failedNotes, missingImages };
}
