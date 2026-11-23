/**
 * How many top-level notes a sidebar group lists before "Show more". Only the
 * group's roots count: sub-notes follow their root (a hidden root hides its
 * whole subtree).
 */
export const GROUP_NOTE_LIMIT = 7;

export interface LimitedGroupRoots<TRoot> {
  /** The roots to render, in their original order. */
  visibleRoots: ReadonlyArray<TRoot>;
  /** More roots than the limit: the group offers "Show more" / "Show less". */
  hasToggle: boolean;
}

/**
 * The roots a group shows: all of them when expanded or within the limit,
 * otherwise the first `GROUP_NOTE_LIMIT` plus `keepVisibleId` (the root of the
 * open note) wherever it sits, so the open note never disappears.
 */
export function limitGroupRoots<TRoot extends { readonly id: string }>(
  roots: ReadonlyArray<TRoot>,
  isExpanded: boolean,
  keepVisibleId: string | null
): LimitedGroupRoots<TRoot> {
  const hasToggle = roots.length > GROUP_NOTE_LIMIT;
  if (!hasToggle || isExpanded) {
    return { visibleRoots: roots, hasToggle };
  }
  return {
    visibleRoots: roots.filter(
      (root, index) => index < GROUP_NOTE_LIMIT || root.id === keepVisibleId
    ),
    hasToggle
  };
}
