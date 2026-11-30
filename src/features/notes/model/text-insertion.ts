export interface InsertionResult {
  value: string;
  /** Caret position right after the inserted text (see `insertAtSelection`). */
  cursor: number;
}

/** The text before ends with a blank line (spaces and tabs count as blank). */
const ENDS_WITH_BLANK_LINE = /\n[ \t]*\n[ \t]*$/;
/** The text before ends a line (the caret is at the start of a line). */
const ENDS_WITH_LINE_BREAK = /\n[ \t]*$/;
/** The text after starts with a blank line (the caret's line ends first). */
const STARTS_WITH_BLANK_LINE = /^[ \t]*\n[ \t]*\n/;
/** The text after starts with a line break (the caret is at a line's end). */
const STARTS_WITH_LINE_BREAK = /^[ \t]*\n/;

/** Line breaks that put a blank line between `before` and a new paragraph. */
function breaksBefore(before: string): string {
  if (before.trim() === '' || ENDS_WITH_BLANK_LINE.test(before)) {
    return '';
  }
  return ENDS_WITH_LINE_BREAK.test(before) ? '\n' : '\n\n';
}

/**
 * Line breaks that put a blank line between a new paragraph and `after`. At
 * the end of the note only the final line break is added.
 */
function breaksAfter(after: string): string {
  if (after.trim() === '') {
    return STARTS_WITH_LINE_BREAK.test(after) ? '' : '\n';
  }
  if (STARTS_WITH_BLANK_LINE.test(after)) {
    return '';
  }
  return STARTS_WITH_LINE_BREAK.test(after) ? '\n' : '\n\n';
}

/**
 * Replaces `[start, end)` of `value` with `text`; the caret goes right after
 * it. With `asBlock`, the text becomes a paragraph of its own: a blank line
 * separates it from the text before and after (added only where missing),
 * so CommonMark never reads it as part of a neighbour (a setext heading over
 * a following `---` or `===`, a lazy continuation of a list item or quote
 * above). The caret then goes to the start of the line after the inserted
 * text, before any blank line.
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
  if (!asBlock) {
    return {
      value: `${before}${text}${after}`,
      cursor: before.length + text.length
    };
  }
  const leading = breaksBefore(before);
  const next = `${before}${leading}${text}${breaksAfter(after)}${after}`;
  const lineBreak = next.indexOf(
    '\n',
    before.length + leading.length + text.length
  );
  return {
    value: next,
    cursor: lineBreak === -1 ? next.length : lineBreak + 1
  };
}
