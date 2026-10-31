/**
 * Drag-and-drop payload for "a note is being dragged" (sidebar rows, title
 * bar tabs). One custom type, so drop targets never confuse it with files
 * (image upload) or text: the sidebar moves the note to a group, the main
 * area opens it in a pane.
 */
export const NOTE_DRAG_MIME = 'application/x-notacion-note';

interface DragPayloadWriter {
  setData: (format: string, data: string) => void;
  effectAllowed: DataTransfer['effectAllowed'];
}

export function setNoteDragData(
  dataTransfer: DragPayloadWriter,
  noteId: string
): void {
  dataTransfer.setData(NOTE_DRAG_MIME, noteId);
  dataTransfer.effectAllowed = 'move';
}

/** Readable during `dragover` (types only; the payload is protected until drop). */
export function carriesNoteDrag(types: ReadonlyArray<string>): boolean {
  return types.includes(NOTE_DRAG_MIME);
}

/** The dragged note id on `drop`, or `null`. */
export function readNoteDragData(
  dataTransfer: Pick<DataTransfer, 'getData'>
): string | null {
  const noteId = dataTransfer.getData(NOTE_DRAG_MIME);
  return noteId === '' ? null : noteId;
}
