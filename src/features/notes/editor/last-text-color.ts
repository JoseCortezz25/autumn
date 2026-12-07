import type { HighlightColor } from './highlight-syntax';

/**
 * The text color last picked in a selection toolbar (either editor). The
 * text color button shows it as a bar under its glyph, so the color used
 * last is visible before the menu opens. It lives in memory for the app
 * session only (never saved), starts empty, and removing a text color does
 * not change it.
 */

let lastTextColor: HighlightColor | null = null;

/** The text color picked last, or `null` before any pick. */
export function getLastTextColor(): HighlightColor | null {
  return lastTextColor;
}

/** Remembers `color` as picked in a selection toolbar. */
export function setLastTextColor(color: HighlightColor): void {
  lastTextColor = color;
}
