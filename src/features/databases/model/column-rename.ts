/** Longest column name the backend accepts. */
export const MAX_COLUMN_NAME_CHARS = 80;

/**
 * Returns the trimmed new column name when it is non-empty and differs from
 * the current one, otherwise null (nothing to commit).
 */
export function resolveColumnRename(
  draft: string,
  currentName: string
): string | null {
  const next = draft.trim();
  if (next === '' || next === currentName) {
    return null;
  }
  return next;
}

/**
 * Name of a new column: the typed name, or `fallback` (the type's label) when
 * the name is empty.
 */
export function resolveNewColumnName(draft: string, fallback: string): string {
  const name = draft.trim();
  return name === '' ? fallback : name;
}

/** "<name><suffix>" cut so it still fits the column name limit. */
export function duplicateColumnName(name: string, suffix: string): string {
  const characters = [...name];
  const room = MAX_COLUMN_NAME_CHARS - [...suffix].length;
  return `${characters.slice(0, Math.max(room, 0)).join('').trimEnd()}${suffix}`;
}
