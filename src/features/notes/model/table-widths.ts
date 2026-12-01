/**
 * Table column widths, stored in the note as an HTML comment on the line
 * right above a GFM table (no blank line between them):
 *
 * ```
 * <!-- table-widths: 160 240 auto -->
 * | Name | Status | Notes |
 * | --- | --- | --- |
 * ```
 *
 * One token per column, in order: a width in CSS pixels (a positive
 * integer, at most `MAX_TABLE_COLUMN_WIDTH`) or `auto` (sized by the
 * layout). GitHub and other renderers hide the comment; the block editor
 * reads it as the table's column widths. Extra tokens are ignored and
 * missing ones are `auto` (`fitTableWidths`). Pure: no DOM.
 */

/** A column's width in CSS pixels, or `null` for `auto`. */
export type TableColumnWidth = number | null;

/** The narrowest a column can be dragged to (px). */
export const MIN_TABLE_COLUMN_WIDTH = 48;

/** The widest a written column width can be (px). */
export const MAX_TABLE_COLUMN_WIDTH = 9999;

const AUTO_TOKEN = 'auto';

const WIDTH_TOKEN = /^[1-9]\d{0,3}$/;

/** `<!-- table-widths: … -->` alone on its line (spaces allowed inside). */
const WIDTHS_COMMENT =
  /^<!--[ \t]*table-widths:[ \t]*([^\n]*?)[ \t]*-->[ \t]*$/;

/**
 * The column widths a `<!-- table-widths: … -->` line holds, one per
 * token, or `null` when `line` is not a valid widths comment (no tokens, a
 * token that is neither a width nor `auto`, more than one line).
 */
export function parseTableWidthsComment(
  line: string
): TableColumnWidth[] | null {
  const match = WIDTHS_COMMENT.exec(line);
  const body = match?.[1].trim() ?? '';
  if (body === '') {
    return null;
  }
  const widths: TableColumnWidth[] = [];
  for (const token of body.split(/[ \t]+/)) {
    if (token === AUTO_TOKEN) {
      widths.push(null);
    } else if (WIDTH_TOKEN.test(token)) {
      widths.push(Number(token));
    } else {
      return null;
    }
  }
  return widths;
}

/** A table's source (LF line breaks) with its widths comment line apart. */
export interface TableWithWidths {
  /** The comment line as written (`''` when there is none). */
  comment: string;
  /** The widths it holds, one per token (`null` without a comment). */
  widths: TableColumnWidth[] | null;
  /** The table's own lines. */
  table: string;
}

/**
 * Splits a widths comment off the first line of `source` (a table block,
 * LF line breaks). A first line that is not a valid widths comment stays
 * part of the table.
 */
export function splitTableWidthsComment(source: string): TableWithWidths {
  const newline = source.indexOf('\n');
  const first = newline === -1 ? '' : source.slice(0, newline);
  const widths = newline === -1 ? null : parseTableWidthsComment(first);
  return widths
    ? { comment: first, widths, table: source.slice(newline + 1) }
    : { comment: '', widths: null, table: source };
}

/** `widths` for a table of `columns` columns: extra ones dropped, missing ones `auto`. */
export function fitTableWidths(
  widths: ReadonlyArray<TableColumnWidth> | null,
  columns: number
): TableColumnWidth[] {
  return Array.from({ length: columns }, (_, index) => widths?.[index] ?? null);
}

/** Whether every column is `auto` (a table with no widths). */
export function isAutoTableWidths(
  widths: ReadonlyArray<TableColumnWidth> | null
): boolean {
  return widths === null || widths.every(width => width === null);
}

export function sameTableWidths(
  left: ReadonlyArray<TableColumnWidth>,
  right: ReadonlyArray<TableColumnWidth>
): boolean {
  return (
    left.length === right.length &&
    left.every((width, index) => width === right[index])
  );
}

/** A width the comment can hold: a whole number of pixels, within the limits. */
export function clampTableColumnWidth(width: number): number {
  return Math.min(
    MAX_TABLE_COLUMN_WIDTH,
    Math.max(MIN_TABLE_COLUMN_WIDTH, Math.round(width))
  );
}

/**
 * Whole-pixel widths that add up to `space` exactly, each column's share in
 * proportion to `rendered` (its current width; a column with no width
 * counts as 1 px): Notion's "Fit to width". A column whose share would be
 * under `MIN_TABLE_COLUMN_WIDTH` gets that minimum and the others share the
 * rest; when `space` cannot give every column the minimum, every column
 * gets it (the table is then wider than `space`). Rounding goes to the
 * largest remainders, so nothing is lost. `[]` for no columns.
 */
export function fitTableWidthsToSpace(
  rendered: ReadonlyArray<number>,
  space: number
): number[] {
  const columns = rendered.length;
  const total = Math.min(Math.floor(space), columns * MAX_TABLE_COLUMN_WIDTH);
  if (columns === 0) {
    return [];
  }
  if (total < columns * MIN_TABLE_COLUMN_WIDTH) {
    return rendered.map(() => MIN_TABLE_COLUMN_WIDTH);
  }
  const weights = rendered.map(width =>
    Number.isFinite(width) && width > 0 ? width : 1
  );
  const isPinned = weights.map(() => false);
  // Columns too narrow for their share are pinned at the minimum, until
  // every other share is at least the minimum.
  for (;;) {
    const free = weights.filter((_, index) => !isPinned[index]);
    const freeSpace = total - (columns - free.length) * MIN_TABLE_COLUMN_WIDTH;
    const freeWeight = free.reduce((sum, weight) => sum + weight, 0);
    const tooNarrow = weights.findIndex(
      (weight, index) =>
        !isPinned[index] &&
        (weight / freeWeight) * freeSpace < MIN_TABLE_COLUMN_WIDTH
    );
    if (tooNarrow === -1) {
      break;
    }
    isPinned[tooNarrow] = true;
  }
  const freeSpace =
    total - isPinned.filter(Boolean).length * MIN_TABLE_COLUMN_WIDTH;
  const freeWeight = weights.reduce(
    (sum, weight, index) => (isPinned[index] ? sum : sum + weight),
    0
  );
  const exact = weights.map((weight, index) =>
    isPinned[index] ? MIN_TABLE_COLUMN_WIDTH : (weight / freeWeight) * freeSpace
  );
  const widths = exact.map(Math.floor);
  let left = total - widths.reduce((sum, width) => sum + width, 0);
  const byRemainder = exact
    .map((width, index) => ({ index, remainder: width - Math.floor(width) }))
    .filter(entry => !isPinned[entry.index])
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let at = 0; left > 0 && byRemainder.length > 0; at += 1) {
    widths[byRemainder[at % byRemainder.length].index] += 1;
    left -= 1;
  }
  return widths;
}

/** The widths comment for `widths` (`''` when every column is `auto`). */
export function formatTableWidthsComment(
  widths: ReadonlyArray<TableColumnWidth>
): string {
  if (isAutoTableWidths(widths)) {
    return '';
  }
  const tokens = widths.map(width =>
    width === null ? AUTO_TOKEN : String(width)
  );
  return `<!-- table-widths: ${tokens.join(' ')} -->`;
}
