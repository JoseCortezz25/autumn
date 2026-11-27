/** Pure GFM table helpers shared by the live preview parser and the table widget. */

export type TableAlignment = 'left' | 'center' | 'right' | null;

/** A table with plain-text cells (no Markdown escaping applied). */
export interface MarkdownTable {
  header: string[];
  rows: string[][];
  alignments: TableAlignment[];
}

export function parseAlignment(cell: string): TableAlignment {
  const trimmed = cell.trim();
  const starts = trimmed.startsWith(':');
  const ends = trimmed.endsWith(':');
  if (starts && ends) {
    return 'center';
  }
  if (ends) {
    return 'right';
  }
  return starts ? 'left' : null;
}

/** Splits a GFM table row (`| a | b \| c |`) into trimmed raw cell texts. */
export function splitTableRow(text: string): string[] {
  let body = text.trim();
  if (body.startsWith('|')) {
    body = body.slice(1);
  }
  if (body.endsWith('|') && !body.endsWith('\\|')) {
    body = body.slice(0, -1);
  }
  return body.split(/(?<!\\)\|/).map(cell => cell.trim());
}

/** Plain cell text to its Markdown form: every `|` becomes `\|`, line breaks flatten. */
export function escapeTableCell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/** Raw Markdown cell text to plain text: `\|` becomes `|`. */
export function unescapeTableCell(raw: string): string {
  return raw.replace(/\\\|/g, '|');
}

function delimiterCell(alignment: TableAlignment): string {
  switch (alignment) {
    case 'center':
      return ':---:';
    case 'left':
      return ':---';
    case 'right':
      return '---:';
    default:
      return '---';
  }
}

function fitRow(cells: string[], columns: number): string[] {
  return Array.from({ length: columns }, (_, index) => cells[index] ?? '');
}

function serializeRow(cells: string[]): string {
  return `| ${cells.map(escapeTableCell).join(' | ')} |`;
}

/** A GFM delimiter row: `| :--- | :---: | ---: |`. */
export const GFM_DELIMITER_ROW =
  /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * The plain-text table written as `source` (LF line breaks): the header
 * line, a valid delimiter row, then one body row per line. `null` when the
 * delimiter row is not valid (the table stays Markdown source, as in Live).
 */
export function parseMarkdownTable(source: string): MarkdownTable | null {
  const [headerLine, delimiterLine, ...rowLines] = source.split('\n');
  if (
    headerLine === undefined ||
    delimiterLine === undefined ||
    !GFM_DELIMITER_ROW.test(delimiterLine)
  ) {
    return null;
  }
  const cellsOf = (line: string) => splitTableRow(line).map(unescapeTableCell);
  return {
    header: cellsOf(headerLine),
    rows: rowLines.map(cellsOf),
    alignments: splitTableRow(delimiterLine).map(parseAlignment)
  };
}

/** Regenerates GFM table source: header, delimiter (with alignments), body rows. */
export function serializeMarkdownTable(table: MarkdownTable): string {
  const columns = table.header.length;
  const delimiter = Array.from({ length: columns }, (_, index) =>
    delimiterCell(table.alignments[index] ?? null)
  );
  const lines = [
    serializeRow(table.header),
    `| ${delimiter.join(' | ')} |`,
    ...table.rows.map(row => serializeRow(fitRow(row, columns)))
  ];
  return lines.join('\n');
}

/**
 * Returns a copy of `table` with one cell replaced. `row` 0 is the header;
 * `row` n (n >= 1) is `rows[n - 1]`. Out-of-range coordinates change nothing.
 */
export function replaceCellText(
  table: MarkdownTable,
  row: number,
  column: number,
  text: string
): MarkdownTable {
  const replaceInRow = (cells: string[]) =>
    cells.map((cell, index) => (index === column ? text : cell));
  if (row === 0) {
    return { ...table, header: replaceInRow(table.header) };
  }
  return {
    ...table,
    rows: table.rows.map((cells, index) =>
      index === row - 1 ? replaceInRow(cells) : cells
    )
  };
}
