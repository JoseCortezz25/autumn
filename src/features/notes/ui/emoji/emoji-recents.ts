/**
 * Recently picked callout icons, kept in `localStorage`.
 *
 * The list is presentation state: it never leaves the machine and it is
 * disposable, so a storage failure just means no recents section.
 */
const STORAGE_KEY = 'notacion.callout.emoji.recents';

/** How many recents the picker keeps. */
export const MAX_RECENTS = 16;

/** The stored names, most recent first. */
export function readRecentEmoji(): ReadonlyArray<string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((value): value is string => typeof value === 'string')
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

/** Puts the name first, drops duplicates, and persists the trimmed list. */
export function rememberEmoji(name: string): ReadonlyArray<string> {
  const next = [name, ...readRecentEmoji().filter(known => known !== name)].slice(
    0,
    MAX_RECENTS
  );
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the in-memory list is still what we return.
  }
  return next;
}
