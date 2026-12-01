import { parseTableStyleComment } from './table-style';
import type { TableStyle } from './table-style';
import { parseTableWidthsComment } from './table-widths';
import type { TableColumnWidth } from './table-widths';

/**
 * The metadata lines of a GFM table: up to two HTML comments on the lines
 * right above it (no blank line between them), at most one of each kind,
 * in either order: its widths (`<!-- table-widths: … -->`,
 * `table-widths.ts`) and its style (`<!-- table-style: … -->`,
 * `table-style.ts`). Pure: no DOM.
 */

export const TABLE_METADATA_KINDS = {
  widths: 'widths',
  style: 'style'
} as const;

export type TableMetadataKind =
  (typeof TABLE_METADATA_KINDS)[keyof typeof TABLE_METADATA_KINDS];

/** Which metadata comment `line` is (valid ones only), if any. */
export function tableMetadataKind(line: string): TableMetadataKind | null {
  if (parseTableWidthsComment(line) !== null) {
    return TABLE_METADATA_KINDS.widths;
  }
  return parseTableStyleComment(line) !== null
    ? TABLE_METADATA_KINDS.style
    : null;
}

/** A table's source (LF line breaks) with its metadata lines apart. */
export interface TableWithMetadata {
  /** The widths comment line as written (`''` when there is none). */
  widthsComment: string;
  /** The widths it holds, one per token (`null` without a comment). */
  widths: TableColumnWidth[] | null;
  /** The style comment line as written (`''` when there is none). */
  styleComment: string;
  /** The style it holds, indices as written (`null` without a comment). */
  style: TableStyle | null;
  /** Both comments are there and the style one comes first. */
  isStyleFirst: boolean;
  /** The table's own lines. */
  table: string;
}

/**
 * Splits the metadata comments off the first lines of `source` (a table
 * block, LF line breaks): a valid widths or style comment, then possibly
 * one of the other kind. A line that is not one stays part of the table.
 */
export function splitTableMetadata(source: string): TableWithMetadata {
  const result: TableWithMetadata = {
    widthsComment: '',
    widths: null,
    styleComment: '',
    style: null,
    isStyleFirst: false,
    table: source
  };
  for (let taken = 0; taken < 2; taken += 1) {
    const newline = result.table.indexOf('\n');
    if (newline === -1) {
      break;
    }
    const line = result.table.slice(0, newline);
    const widths = parseTableWidthsComment(line);
    const style = widths === null ? parseTableStyleComment(line) : null;
    if (widths !== null && result.widths === null) {
      result.widthsComment = line;
      result.widths = widths;
    } else if (style !== null && result.style === null) {
      result.styleComment = line;
      result.style = style;
      result.isStyleFirst = result.widths === null;
    } else {
      break;
    }
    result.table = result.table.slice(newline + 1);
  }
  if (result.widths === null || result.style === null) {
    result.isStyleFirst = false;
  }
  return result;
}
