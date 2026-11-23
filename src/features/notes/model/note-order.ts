import { NOTE_PLACEMENTS } from '../api/note.contracts';
import type { NotePlacement } from '../api/note.contracts';

/** A reorder request: place a note before/after an anchor note. */
export interface NoteReorder {
  anchorNoteId: string;
  placement: NotePlacement;
}

/** Upper half of a row means "before", lower half "after". */
export function placementFromPointer(
  pointerY: number,
  rowTop: number,
  rowHeight: number
): NotePlacement {
  return pointerY < rowTop + rowHeight / 2
    ? NOTE_PLACEMENTS.before
    : NOTE_PLACEMENTS.after;
}

/**
 * True when placing `noteId` next to `anchorNoteId` would not change the order
 * of `siblingIds` (the anchor's section, in display order): the note itself,
 * or the slot it already occupies.
 */
export function isReorderNoOp(
  siblingIds: ReadonlyArray<string>,
  noteId: string,
  reorder: NoteReorder
): boolean {
  if (noteId === reorder.anchorNoteId) {
    return true;
  }
  const anchorIndex = siblingIds.indexOf(reorder.anchorNoteId);
  if (anchorIndex === -1) {
    return false;
  }
  const neighborIndex =
    reorder.placement === NOTE_PLACEMENTS.before
      ? anchorIndex - 1
      : anchorIndex + 1;
  return siblingIds[neighborIndex] === noteId;
}
