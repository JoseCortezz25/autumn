import { NOTE_PLACEMENTS } from '@/features/notes/api/note.contracts';
import type { RowAnchorRequest } from '../api/database.contracts';

/** A keyboard move of one row: one step up or down. */
export const ROW_STEPS = {
  up: 'up',
  down: 'down'
} as const;

export type RowStep = (typeof ROW_STEPS)[keyof typeof ROW_STEPS];

/**
 * Anchor that moves `rowId` one step in `orderedIds` (before the previous
 * row, or after the next one); `null` at either end or for an unknown id.
 */
export function stepAnchor(
  orderedIds: ReadonlyArray<string>,
  rowId: string,
  step: RowStep
): RowAnchorRequest | null {
  const index = orderedIds.indexOf(rowId);
  if (index < 0) {
    return null;
  }
  const neighbor =
    step === ROW_STEPS.up ? orderedIds[index - 1] : orderedIds[index + 1];
  if (neighbor === undefined) {
    return null;
  }
  return {
    noteId: neighbor,
    placement:
      step === ROW_STEPS.up ? NOTE_PLACEMENTS.before : NOTE_PLACEMENTS.after
  };
}

/**
 * Anchor of a drop of `draggedId` next to `target`; `null` when the drop
 * would leave the order unchanged (on itself, or on the slot it already
 * holds).
 */
export function dropAnchor(
  orderedIds: ReadonlyArray<string>,
  draggedId: string,
  target: RowAnchorRequest
): RowAnchorRequest | null {
  const from = orderedIds.indexOf(draggedId);
  const anchorIndex = orderedIds.indexOf(target.noteId);
  if (from < 0 || anchorIndex < 0 || target.noteId === draggedId) {
    return null;
  }
  const slot =
    target.placement === NOTE_PLACEMENTS.before ? anchorIndex : anchorIndex + 1;
  if (slot === from || slot === from + 1) {
    return null;
  }
  return target;
}

/** Ids from `fromId` to `toId` (inclusive, either direction) in `orderedIds`. */
export function idRange(
  orderedIds: ReadonlyArray<string>,
  fromId: string,
  toId: string
): string[] {
  const from = orderedIds.indexOf(fromId);
  const to = orderedIds.indexOf(toId);
  if (from < 0 || to < 0) {
    return to < 0 ? [] : [toId];
  }
  const [start, end] = from <= to ? [from, to] : [to, from];
  return orderedIds.slice(start, end + 1);
}

/** The `[[Title]]` wiki link that references a row from another note. */
export function wikiLinkTo(title: string): string {
  return `[[${title}]]`;
}
