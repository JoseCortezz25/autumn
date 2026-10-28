export interface InsertionResult {
  value: string;
  /** Caret position right after the inserted text. */
  cursor: number;
}

/**
 * Replaces `[start, end)` of `value` with `text`. With `asBlock`, the text is
 * placed on its own line(s), adding line breaks only where needed.
 */
export function insertAtSelection(
  value: string,
  start: number,
  end: number,
  text: string,
  asBlock = false
): InsertionResult {
  const safeStart = Math.max(0, Math.min(start, value.length));
  const safeEnd = Math.max(safeStart, Math.min(end, value.length));
  const before = value.slice(0, safeStart);
  const after = value.slice(safeEnd);
  let insertion = text;
  if (asBlock) {
    if (before.length > 0 && !before.endsWith('\n')) {
      insertion = `\n${insertion}`;
    }
    if (!after.startsWith('\n')) {
      insertion = `${insertion}\n`;
    }
  }
  return {
    value: `${before}${insertion}${after}`,
    cursor: before.length + insertion.length
  };
}
