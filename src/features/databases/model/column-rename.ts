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
