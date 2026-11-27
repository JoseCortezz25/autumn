import type { Tree } from '@lezer/common';
import { noteMarkdownParser } from './note-markdown-parser';

/**
 * Column layouts in note Markdown, written as Pandoc fenced divs:
 *
 * ```
 * :::: columns
 * ::: column
 * Left text
 * :::
 * ::: column
 * Right text
 * :::
 * ::::
 * ```
 *
 * The app writes exactly that form (4 colons around the layout, 3 around
 * each column). It reads Pandoc's forms leniently: any fence of 3 or more
 * colons, `columns` / `{.columns}`, `column` / `{.column}` /
 * `{.column width="40%"}`, a closing fence of 3 or more colons and blank
 * lines between the fences. Every line of a layout is kept as written.
 *
 * Anything else is no layout and stays the Markdown it is: a stray `:::`, a
 * `column` outside `columns`, nested fences, other classes or attributes,
 * an unclosed fence, fewer than 2 or more than 5 columns, a fence that does
 * not start its line. A layout starts on a line of its own (a top-level
 * block's first line); a column ends at the first fence line that is not in
 * code or HTML.
 */

export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 5;

/** What the editor writes for a layout it creates. */
export const COLUMNS_MARKDOWN = {
  opener: ':::: columns',
  closer: '::::',
  columnOpener: '::: column',
  columnCloser: ':::'
} as const;

const LAYOUT_OPENER =
  /^:{3,}[ \t]*(?:columns|\{[ \t]*\.columns[ \t]*\})[ \t]*$/;
const COLUMN_OPENER =
  /^:{3,}[ \t]*(?:column|\{[ \t]*\.column(?:[ \t]+width[ \t]*=[ \t]*(?:"([^"\n]*)"|([^\s"}]+)))?[ \t]*\})[ \t]*$/;
const CLOSING_FENCE = /^:{3,}[ \t]*$/;
/** Any line Pandoc could read as a div fence. */
const FENCE_START = /^:{3}/;
const BLANK = /^[ \t]*$/;
/** A width the editor can honor: a percentage of the layout (`40%`). */
const PERCENT_WIDTH = /^(\d{1,3}(?:\.\d+)?)%$/;

/** Nodes whose lines are literal text: a fence line inside them is text. */
const LITERAL_NODES: ReadonlySet<string> = new Set([
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'CommentBlock',
  'ProcessingInstructionBlock'
]);

/** One column of a layout, as written. */
export interface ParsedColumn {
  /** The column's opening fence line with its line break (`::: column\n`). */
  head: string;
  /** `width="…"` as written (`40%`), or `null`. */
  width: string | null;
  /** The lines between the fences, each with its line break ('' when empty). */
  body: string;
  /** Offset of `body` in the note. */
  bodyFrom: number;
  /** The closing fence line, without its line break. */
  closer: string;
}

/** A whole layout, as written; joining its parts gives its exact source. */
export interface ParsedColumns {
  /** The opening fence line (`:::: columns`), without its line break. */
  opener: string;
  /**
   * The line breaks and blank lines before each column (`gaps[i]` comes
   * before column `i`) and, last, before the closing fence.
   */
  gaps: string[];
  columns: ParsedColumn[];
  /** The closing fence line, without its line break. */
  closer: string;
}

export interface ParsedColumnsBlock {
  layout: ParsedColumns;
  /** Offset of the opening fence line. */
  from: number;
  /** Offset just after the closing fence line (its line break excluded). */
  to: number;
}

interface SourceLine {
  start: number;
  /** End of the text, without its line break (and without the `\r` of CRLF). */
  end: number;
  /** Start of the next line (the end of the note on the last line). */
  next: number;
  text: string;
  hasBreak: boolean;
}

function lineAt(source: string, start: number): SourceLine {
  const newline = source.indexOf('\n', start);
  const rawEnd = newline === -1 ? source.length : newline;
  const end =
    newline !== -1 && rawEnd > start && source[rawEnd - 1] === '\r'
      ? rawEnd - 1
      : rawEnd;
  return {
    start,
    end,
    next: newline === -1 ? source.length : newline + 1,
    text: source.slice(start, end),
    hasBreak: newline !== -1
  };
}

/** Whether `position` (a line start) lies in code or HTML in `tree`. */
function isLiteralAt(tree: Tree, position: number): boolean {
  for (
    let node: ReturnType<Tree['resolveInner']> | null = tree.resolveInner(
      position,
      1
    );
    node;
    node = node.parent
  ) {
    if (LITERAL_NODES.has(node.name)) {
      return true;
    }
  }
  return false;
}

/** The width of a column opener's `width` value, or `undefined` when it cannot be honored. */
function widthOf(match: RegExpExecArray): string | null | undefined {
  const width = match[1] ?? match[2];
  if (width === undefined) {
    return null;
  }
  const percent = PERCENT_WIDTH.exec(width);
  if (!percent) {
    return undefined;
  }
  const value = Number(percent[1]);
  return value > 0 && value <= 100 ? width : undefined;
}

/**
 * The column's closing fence line: the first line from `bodyStart` that
 * starts with `:::` outside code and HTML. `null` when there is none, or
 * when that line opens a div (a nested layout or column, another class).
 */
function columnCloserAt(source: string, bodyStart: number): SourceLine | null {
  const rest = source.slice(bodyStart);
  let tree: Tree | null = null;
  for (let position = 0; position < rest.length;) {
    const line = lineAt(rest, position);
    if (FENCE_START.test(line.text)) {
      tree ??= noteMarkdownParser.parse(rest);
      if (!isLiteralAt(tree, line.start)) {
        return CLOSING_FENCE.test(line.text)
          ? {
              ...line,
              start: line.start + bodyStart,
              end: line.end + bodyStart,
              next: line.next + bodyStart
            }
          : null;
      }
    }
    if (!line.hasBreak) {
      break;
    }
    position = line.next;
  }
  return null;
}

/** Whether `line` could open a layout (the cheap check before parsing it). */
export function isColumnsOpenerLine(line: string): boolean {
  return LAYOUT_OPENER.test(line.replace(/\r$/, ''));
}

/**
 * The layout whose opening fence line starts at `start`, or `null` when the
 * text there is not a valid layout.
 */
export function parseColumnsAt(
  source: string,
  start: number
): ParsedColumnsBlock | null {
  const first = lineAt(source, start);
  if (!LAYOUT_OPENER.test(first.text) || !first.hasBreak) {
    return null;
  }
  const gaps: string[] = [];
  const columns: ParsedColumn[] = [];
  let gapStart = first.end;
  let position = first.next;
  for (;;) {
    let line = lineAt(source, position);
    while (BLANK.test(line.text) && line.hasBreak) {
      position = line.next;
      line = lineAt(source, position);
    }
    if (BLANK.test(line.text)) {
      return null;
    }
    gaps.push(source.slice(gapStart, line.start));
    if (CLOSING_FENCE.test(line.text)) {
      return columns.length >= MIN_COLUMNS
        ? {
            layout: { opener: first.text, gaps, columns, closer: line.text },
            from: start,
            to: line.end
          }
        : null;
    }
    const opener = COLUMN_OPENER.exec(line.text);
    const width = opener ? widthOf(opener) : undefined;
    if (!opener || width === undefined || !line.hasBreak) {
      return null;
    }
    const closer = columnCloserAt(source, line.next);
    if (!closer || !closer.hasBreak || columns.length === MAX_COLUMNS) {
      return null;
    }
    columns.push({
      head: source.slice(line.start, line.next),
      width,
      body: source.slice(line.next, closer.start),
      bodyFrom: line.next,
      closer: closer.text
    });
    gapStart = closer.end;
    position = closer.next;
  }
}

/** The text of a parsed layout (equal to its source). */
export function joinColumns(layout: ParsedColumns): string {
  const parts: string[] = [layout.opener];
  layout.columns.forEach((column, index) => {
    parts.push(layout.gaps[index], column.head, column.body, column.closer);
  });
  parts.push(layout.gaps[layout.columns.length], layout.closer);
  return parts.join('');
}

/** The opening fence line the editor writes for a column of `width` (`null`: equal share). */
export function columnOpenerLine(width: string | null): string {
  return width === null
    ? COLUMNS_MARKDOWN.columnOpener
    : `::: {.column width="${width}"}`;
}

/**
 * How much of the layout's width each column takes (relative weights): a
 * `width` percentage as written, the rest shared equally by the columns
 * without one (equal shares when the widths leave nothing).
 */
export function columnWeights(widths: ReadonlyArray<string | null>): number[] {
  const percents = widths.map(width => {
    const match = width === null ? null : PERCENT_WIDTH.exec(width);
    return match ? Number(match[1]) : null;
  });
  const given = percents.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const open = percents.filter(value => value === null).length;
  const share = open > 0 ? Math.max(0, 100 - given) / open : 0;
  const weights = percents.map(value => value ?? share);
  return weights.every(weight => weight > 0) ? weights : widths.map(() => 1);
}

/** Offsets of the lines of `text` that could close or open a fence (outside code and HTML). */
function fenceLineStarts(text: string): number[] {
  const starts: number[] = [];
  let tree: Tree | null = null;
  for (let position = 0; position < text.length;) {
    const line = lineAt(text, position);
    if (FENCE_START.test(line.text)) {
      tree ??= noteMarkdownParser.parse(text);
      if (!isLiteralAt(tree, line.start)) {
        starts.push(line.start);
      }
    }
    if (!line.hasBreak) {
      break;
    }
    position = line.next;
  }
  return starts;
}

/**
 * A block written into a column: a line that starts with `:::` (outside
 * code and HTML) gets a backslash (`\:::`), so it stays text instead of
 * ending the column when the note is read again.
 */
export function protectColumnText(text: string): string {
  const starts = fenceLineStarts(text);
  if (starts.length === 0) {
    return text;
  }
  const parts: string[] = [];
  let cursor = 0;
  for (const start of starts) {
    parts.push(text.slice(cursor, start), '\\');
    cursor = start;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}
