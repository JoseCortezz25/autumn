import { DEFAULT_HIGHLIGHT_COLOR } from './highlight-syntax';
import type { HighlightColor } from './highlight-syntax';

/**
 * The highlight color last picked in a selection toolbar (either editor),
 * which `⌘⇧H` applies to text that is not highlighted yet. It lives in
 * memory for the app session only (never saved) and starts as the default
 * color; removing a highlight does not change it.
 */

let lastHighlightColor: HighlightColor = DEFAULT_HIGHLIGHT_COLOR;

/** The color `⌘⇧H` applies to text with no highlight. */
export function getLastHighlightColor(): HighlightColor {
  return lastHighlightColor;
}

/** Remembers `color` as picked in a selection toolbar. */
export function setLastHighlightColor(color: HighlightColor): void {
  lastHighlightColor = color;
}
