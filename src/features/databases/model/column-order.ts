/**
 * New column order after moving `columnId` one step left (-1) or right (1),
 * or `null` when it cannot move that way. Reorder requests must list every
 * column id, so the full order is returned.
 */
export function moveColumnIds(
  columnIds: ReadonlyArray<string>,
  columnId: string,
  direction: -1 | 1
): string[] | null {
  const index = columnIds.indexOf(columnId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= columnIds.length) {
    return null;
  }
  const next = [...columnIds];
  next[index] = columnIds[target];
  next[target] = columnId;
  return next;
}
