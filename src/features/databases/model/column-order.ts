export type DropPlacement = 'before' | 'after';

/**
 * Full column order with `movingId` placed right before or after `targetId`
 * (a drag-and-drop or keyboard move in the property list), or `null` when
 * nothing changes or an id is unknown. Reorder requests must list every
 * column id, so the full order is returned.
 */
export function placeColumnId(
  columnIds: ReadonlyArray<string>,
  movingId: string,
  targetId: string,
  placement: DropPlacement
): string[] | null {
  if (
    movingId === targetId ||
    !columnIds.includes(movingId) ||
    !columnIds.includes(targetId)
  ) {
    return null;
  }
  const rest = columnIds.filter(id => id !== movingId);
  const targetIndex = rest.indexOf(targetId);
  rest.splice(
    placement === 'before' ? targetIndex : targetIndex + 1,
    0,
    movingId
  );
  const isUnchanged = rest.every((id, index) => id === columnIds[index]);
  return isUnchanged ? null : rest;
}

/**
 * Where a new column goes when inserted next to `columnId` (Insert left /
 * right, Duplicate): its index in the full column list.
 */
export function insertionIndex(
  columnIds: ReadonlyArray<string>,
  columnId: string,
  side: 'left' | 'right'
): number {
  const index = columnIds.indexOf(columnId);
  if (index === -1) {
    return columnIds.length;
  }
  return side === 'left' ? index : index + 1;
}
