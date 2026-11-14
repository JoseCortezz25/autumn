/**
 * Tab titles follow the title being typed in the note's page, not only the
 * saved one: a note's title is saved when committed (blur/Enter), while the
 * note list (the saved titles) refreshes only after that save.
 */

/** Titles typed in open note pages, by note id (absent once the page closes). */
export type LiveTitles = ReadonlyMap<string, string>;

/**
 * Records the title typed in a note's page, or forgets it (`null`) when the
 * page unmounts. Returns the same map when nothing changes, so a state
 * setter can skip the re-render.
 */
export function withLiveTitle(
  liveTitles: LiveTitles,
  noteId: string,
  title: string | null
): LiveTitles {
  if (title === null) {
    if (!liveTitles.has(noteId)) {
      return liveTitles;
    }
    const next = new Map(liveTitles);
    next.delete(noteId);
    return next;
  }
  if (liveTitles.get(noteId) === title) {
    return liveTitles;
  }
  return new Map(liveTitles).set(noteId, title);
}

/**
 * The title a tab shows: the live title while its page is open, else the
 * saved one. A blank title reads as untitled, as it is saved.
 */
export function resolveTabTitle(
  noteId: string,
  liveTitles: LiveTitles,
  savedTitles: ReadonlyMap<string, string>,
  untitledLabel: string
): string {
  const title = (
    liveTitles.get(noteId) ??
    savedTitles.get(noteId) ??
    ''
  ).trim();
  return title.length > 0 ? title : untitledLabel;
}
