import type { Mark, Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  escapeTableCell,
  parseMarkdownTable,
  serializeMarkdownTable
} from '../../model/markdown-table';
import type { MarkdownTable, TableAlignment } from '../../model/markdown-table';
import {
  fitTableWidths,
  formatTableWidthsComment,
  parseTableWidthsComment,
  sameTableWidths
} from '../../model/table-widths';
import type { TableColumnWidth } from '../../model/table-widths';
import {
  fitTableStyle,
  formatTableStyleComment,
  hasTintsOutside,
  isTableTint,
  parseTableStyleComment,
  sameTableStyle,
  tintEntries
} from '../../model/table-style';
import type { TableStyle, TableTint } from '../../model/table-style';
import { isHighlightColor, textColorTag } from '../../editor/highlight-syntax';
import { databaseFenceOf } from '../extensions/database-node';
import { pageLinkMarkdownOf } from '../extensions/page-link-node';
import { meetingMarkdownOf } from '../extensions/meeting-node';
import { imageMarkdown } from '../extensions/image-node';
import { linkChipMarkdown } from '../extensions/link-chip-node';
import { wikilinkMarkdown } from '../extensions/wikilink-node';
import { writeColumnBlocks, writeColumns } from './columns-markdown';
import { LINE_ENDINGS } from './line-endings';
import {
  BLOCK_MARKS,
  BLOCK_NODES,
  DEFAULT_MARK_NESTING,
  LINK_STYLES,
  LIST_NUMBERING,
  MARKDOWN_STYLE_DEFAULTS
} from '../extensions/block-schema';

/**
 * Block editor node → Markdown (LF line breaks), the inverse of
 * `block-markdown-parser.ts`. Text is written as is (it is what Live shows,
 * escapes included); structure and marks are written in the style kept in
 * the node attributes, so a block that was not changed renders to its
 * source exactly and an edited block keeps its markers, fences and
 * delimiters.
 */

const TRAILING_BLANKS = /[ \t]+$/;
const LEADING_BLANKS = /^[ \t]+/;

function stringAttr(
  attrs: Record<string, unknown>,
  name: string,
  fallback: string
): string {
  const value = attrs[name];
  return typeof value === 'string' ? value : fallback;
}

interface InlinePiece {
  text: string;
  marks: ReadonlyArray<Mark>;
  /** A line break or whitespace-only text: never opens a mark. */
  isGap: boolean;
}

/** The Markdown of an inline atom (wiki-link, link chip, image), or `null`. */
export function inlineAtomMarkdown(node: ProseMirrorNode): string | null {
  switch (node.type.name) {
    case BLOCK_NODES.wikilink:
      return wikilinkMarkdown(node);
    case BLOCK_NODES.linkChip:
      return linkChipMarkdown(node);
    case BLOCK_NODES.image:
      return imageMarkdown(node);
    default:
      return null;
  }
}

function isCodeMark(mark: Mark): boolean {
  return mark.type.name === BLOCK_MARKS.code;
}

/**
 * Emphasis-like delimiters only work next to non-blank text (CommonMark
 * flanking rules); code spans and link brackets may hold blanks.
 */
function needsFlankingText(mark: Mark): boolean {
  return !isCodeMark(mark) && mark.type.name !== BLOCK_MARKS.link;
}

function inlinePieces(
  node: ProseMirrorNode,
  isSingleLine: boolean
): InlinePiece[] {
  const pieces: InlinePiece[] = [];
  node.forEach(child => {
    if (child.type.name === BLOCK_NODES.hardBreak) {
      const marker = stringAttr(
        child.attrs,
        'marker',
        MARKDOWN_STYLE_DEFAULTS.breakMarker
      );
      pieces.push({
        text: isSingleLine ? ' ' : `${marker}\n`,
        marks: child.marks,
        isGap: true
      });
      return;
    }
    const text = child.isText
      ? (child.text ?? '')
      : (inlineAtomMarkdown(child) ?? child.textContent);
    pieces.push({
      text,
      marks: child.marks,
      isGap: text.trim() === '' && !child.marks.some(isCodeMark)
    });
  });
  return pieces;
}

/** Consecutive pieces from `index` that carry `mark`. */
function runOf(
  pieces: ReadonlyArray<InlinePiece>,
  index: number,
  mark: Mark
): InlinePiece[] {
  const run: InlinePiece[] = [];
  for (let at = index; at < pieces.length; at += 1) {
    if (!mark.isInSet(pieces[at].marks)) {
      break;
    }
    run.push(pieces[at]);
  }
  return run;
}

interface OpenMark {
  mark: Mark;
  close: string;
}

/** Opening and closing delimiters of `mark` for the run starting at `index`. */
function delimitersOf(
  mark: Mark,
  pieces: ReadonlyArray<InlinePiece>,
  index: number
): [string, string] {
  const { attrs } = mark;
  switch (mark.type.name) {
    case BLOCK_MARKS.bold: {
      const delimiter = stringAttr(
        attrs,
        'delimiter',
        MARKDOWN_STYLE_DEFAULTS.boldDelimiter
      );
      return [delimiter, delimiter];
    }
    case BLOCK_MARKS.italic: {
      const delimiter = stringAttr(
        attrs,
        'delimiter',
        MARKDOWN_STYLE_DEFAULTS.italicDelimiter
      );
      return [delimiter, delimiter];
    }
    case BLOCK_MARKS.code: {
      const delimiter = stringAttr(
        attrs,
        'delimiter',
        MARKDOWN_STYLE_DEFAULTS.codeDelimiter
      );
      return [delimiter, delimiter];
    }
    case BLOCK_MARKS.strike:
      return ['~~', '~~'];
    case BLOCK_MARKS.underline:
      return ['++', '++'];
    case BLOCK_MARKS.highlight: {
      const color = attrs.color;
      return [typeof color === 'string' ? `=={${color}}` : '==', '=='];
    }
    case BLOCK_MARKS.textColor: {
      const color = attrs.color;
      return [
        typeof color === 'string' && isHighlightColor(color)
          ? `==${textColorTag(color)}`
          : '==',
        '=='
      ];
    }
    case BLOCK_MARKS.link: {
      const href = stringAttr(attrs, 'href', '');
      const style = attrs.markdownStyle;
      const text = runOf(pieces, index, mark)
        .map(piece => piece.text)
        .join('');
      if (text === href && style === LINK_STYLES.autolink) {
        return ['<', '>'];
      }
      if (text === href && style === LINK_STYLES.bare) {
        return ['', ''];
      }
      const title = attrs.title;
      return [
        '[',
        `](${href}${typeof title === 'string' ? ` "${title}"` : ''})`
      ];
    }
    default:
      return ['', ''];
  }
}

/**
 * Opening order: longer runs outside, code always innermost, and marks over
 * the same text in `nesting` order (the textblock's `markOrder`).
 */
function openingOrder(
  marks: ReadonlyArray<Mark>,
  pieces: ReadonlyArray<InlinePiece>,
  index: number,
  nesting: ReadonlyArray<string>
): Mark[] {
  const rank = (mark: Mark) => {
    const position = nesting.indexOf(mark.type.name);
    return position === -1 ? nesting.length : position;
  };
  return [...marks].sort((left, right) => {
    if (isCodeMark(left) !== isCodeMark(right)) {
      return isCodeMark(left) ? 1 : -1;
    }
    const lengthDifference =
      runOf(pieces, index, right).length - runOf(pieces, index, left).length;
    return lengthDifference !== 0 ? lengthDifference : rank(left) - rank(right);
  });
}

/**
 * Inline content as Markdown. Marks are nested properly across text nodes;
 * spaces at the edge of a mark go outside its delimiters (`**a **b` would
 * not be bold); line breaks and blank text never open a mark.
 */
function renderInline(node: ProseMirrorNode, isSingleLine = false): string {
  const pieces = inlinePieces(node, isSingleLine);
  const markOrder = node.attrs.markOrder;
  const nesting: ReadonlyArray<string> =
    typeof markOrder === 'string' ? markOrder.split(',') : DEFAULT_MARK_NESTING;
  const stack: OpenMark[] = [];
  let out = '';
  /** Output position after the last delimiter written. */
  let delimiterEnd = 0;

  const closeTo = (depth: number) => {
    while (stack.length > depth) {
      const open = stack.pop();
      if (!open) {
        break;
      }
      const tail = needsFlankingText(open.mark)
        ? TRAILING_BLANKS.exec(out.slice(delimiterEnd))
        : null;
      if (tail) {
        out = `${out.slice(0, out.length - tail[0].length)}${open.close}${tail[0]}`;
        delimiterEnd = out.length - tail[0].length;
      } else {
        out += open.close;
        delimiterEnd = out.length;
      }
    }
  };

  pieces.forEach((piece, index) => {
    const next = pieces[index + 1];
    // A gap keeps only the marks that continue after it.
    const wanted = piece.isGap
      ? stack
          .map(open => open.mark)
          .filter(
            mark =>
              mark.isInSet(piece.marks) &&
              next !== undefined &&
              mark.isInSet(next.marks)
          )
      : piece.marks;
    let keep = 0;
    while (keep < stack.length && stack[keep].mark.isInSet(wanted)) {
      keep += 1;
    }
    closeTo(keep);
    let text = piece.text;
    if (!piece.isGap) {
      const opening = openingOrder(
        wanted.filter(mark => !stack.some(open => open.mark.eq(mark))),
        pieces,
        index,
        nesting
      );
      for (const mark of opening) {
        if (needsFlankingText(mark)) {
          const lead = LEADING_BLANKS.exec(text);
          if (lead) {
            out += lead[0];
            text = text.slice(lead[0].length);
          }
        }
        const [open, close] = delimitersOf(mark, pieces, index);
        out += open;
        delimiterEnd = out.length;
        stack.push({ mark, close });
      }
    }
    out += text;
  });
  closeTo(0);
  return out;
}

function prefixLines(
  text: string,
  first: string,
  rest: string,
  blank: string
): string {
  return text
    .split('\n')
    .map((line, index) => {
      if (index === 0) {
        return line === '' ? first.trimEnd() : `${first}${line}`;
      }
      return line === '' ? blank : `${rest}${line}`;
    })
    .join('\n');
}

function renderChildren(node: ProseMirrorNode, isTight: boolean): string {
  const defaultGap = isTight ? 0 : 1;
  let out = '';
  node.forEach((child, _offset, index) => {
    if (index > 0) {
      const gap = child.attrs.blankLinesBefore;
      out += '\n'.repeat(1 + (typeof gap === 'number' ? gap : defaultGap));
    }
    out += renderNode(child);
  });
  return out;
}

function renderListItem(
  item: ProseMirrorNode,
  marker: string,
  indent: number
): string {
  const checkMark = stringAttr(
    item.attrs,
    'checkMark',
    MARKDOWN_STYLE_DEFAULTS.taskCheckMark
  );
  const head =
    item.type.name === BLOCK_NODES.taskItem
      ? `${marker} [${item.attrs.checked ? checkMark : ' '}]`
      : marker;
  return prefixLines(
    renderChildren(item, item.attrs.tight !== false),
    `${' '.repeat(indent)}${head} `,
    // A lazy item's continuation lines are not indented.
    item.attrs.lazy === true ? '' : ' '.repeat(indent + marker.length + 1),
    ''
  );
}

function renderList(list: ProseMirrorNode): string {
  const isTight = list.attrs.tight !== false;
  const isOrdered = list.type.name === BLOCK_NODES.orderedList;
  const start = typeof list.attrs.start === 'number' ? list.attrs.start : 1;
  const delimiter = stringAttr(
    list.attrs,
    'delimiter',
    MARKDOWN_STYLE_DEFAULTS.orderedDelimiter
  );
  const isRepeated = list.attrs.numbering === LIST_NUMBERING.repeat;
  const bullet = stringAttr(
    list.attrs,
    'marker',
    MARKDOWN_STYLE_DEFAULTS.bulletMarker
  );
  const indent = typeof list.attrs.indent === 'number' ? list.attrs.indent : 0;
  const listGap = isTight ? 0 : 1;
  let out = '';
  list.forEach((item, _offset, index) => {
    const customNumber =
      typeof item.attrs.orderNumber === 'number'
        ? item.attrs.orderNumber
        : null;
    const marker = isOrdered
      ? `${customNumber ?? (isRepeated ? start : start + index)}${delimiter}`
      : bullet;
    if (index > 0) {
      const gap = item.attrs.blankLinesBefore;
      out += '\n'.repeat(1 + (typeof gap === 'number' ? gap : listGap));
    }
    out += renderListItem(item, marker, indent);
  });
  return out;
}

const INDENTED_CODE_PREFIX = '    ';

function renderCodeBlock(node: ProseMirrorNode): string {
  if (node.attrs.indented === true && node.textContent !== '') {
    return node.textContent
      .split('\n')
      .map(line => (line === '' ? '' : `${INDENTED_CODE_PREFIX}${line}`))
      .join('\n');
  }
  const fence =
    stringAttr(node.attrs, 'fence', MARKDOWN_STYLE_DEFAULTS.fence) ||
    MARKDOWN_STYLE_DEFAULTS.fence;
  const info = stringAttr(node.attrs, 'info', '');
  const language =
    typeof node.attrs.language === 'string' ? node.attrs.language : '';
  // The info string wins unless the language was changed in the editor.
  const opening =
    info.trim().split(/\s+/)[0] === language || language === ''
      ? info
      : language;
  const text = node.textContent;
  return `${fence}${opening}\n${text === '' ? '' : `${text}\n`}${fence}`;
}

/** The underline of a setext heading of `level`, in the style it had. */
function setextUnderline(underline: string, level: number): string {
  const character = level === 1 ? '=' : '-';
  return underline.trim().startsWith(character)
    ? underline
    : underline.replace(/[=-]/g, character);
}

function renderHeading(node: ProseMirrorNode): string {
  const level = typeof node.attrs.level === 'number' ? node.attrs.level : 1;
  const setext = stringAttr(node.attrs, 'setext', '');
  if (setext !== '' && level <= 2 && node.childCount > 0) {
    return `${renderInline(node)}\n${setextUnderline(setext, level)}`;
  }
  const text = renderInline(node, true);
  return `${stringAttr(node.attrs, 'indent', '')}${'#'.repeat(level)}${
    text === '' ? '' : ` ${text}`
  }${stringAttr(node.attrs, 'closing', '')}`;
}

/** The Markdown of a table cell's inline content (before `|` is escaped). */
export function tableCellMarkdown(cell: ProseMirrorNode): string {
  return renderInline(cell, true);
}

function alignmentOf(value: unknown): TableAlignment {
  return value === 'left' || value === 'center' || value === 'right'
    ? value
    : null;
}

/**
 * The table a table node holds, every cell as its inline Markdown: the
 * first row is the header, and its cells give the column alignments.
 */
export function tableMarkdownModel(node: ProseMirrorNode): MarkdownTable {
  const rows: string[][] = [];
  const alignments: TableAlignment[] = [];
  node.forEach((row, _offset, index) => {
    const cells: string[] = [];
    row.forEach(cell => {
      cells.push(tableCellMarkdown(cell));
      if (index === 0) {
        alignments.push(alignmentOf(cell.attrs.align));
      }
    });
    rows.push(cells);
  });
  const [header = [], ...body] = rows;
  return { header, rows: body, alignments };
}

/**
 * The table written as `markdown`, as the editor holds it: body rows as
 * wide as the header (padded or cut, as GFM reads them), one alignment per
 * column. `null` when `markdown` is not a table.
 */
export function writtenTableModel(markdown: string): MarkdownTable | null {
  const table = markdown === '' ? null : parseMarkdownTable(markdown);
  if (!table) {
    return null;
  }
  const columns = table.header.length;
  const fit = <TValue>(values: ReadonlyArray<TValue>, empty: TValue) =>
    Array.from({ length: columns }, (_, index) => values[index] ?? empty);
  return {
    header: table.header,
    rows: table.rows.map(row => fit(row, '')),
    alignments: fit(table.alignments, null)
  };
}

/** A table node's column widths (`columnWidths`), one per column. */
export function tableColumnWidths(
  node: ProseMirrorNode,
  columns: number
): TableColumnWidth[] {
  const value: unknown = node.attrs.columnWidths;
  const widths = Array.isArray(value)
    ? value.map((width: unknown) =>
        typeof width === 'number' && width > 0 ? width : null
      )
    : null;
  return fitTableWidths(widths, columns);
}

/**
 * The widths comment line of a table of `columns` columns: as written
 * while it gives the same widths (and the table is written as written, or
 * the comment already has one token per column), else written anew from
 * `columnWidths` (none when every column is `auto`).
 */
function tableWidthsLine(
  node: ProseMirrorNode,
  columns: number,
  isTableVerbatim: boolean
): string {
  const widths = tableColumnWidths(node, columns);
  const comment = stringAttr(node.attrs, 'widthsComment', '');
  const written = comment === '' ? null : parseTableWidthsComment(comment);
  if (
    written !== null &&
    sameTableWidths(fitTableWidths(written, columns), widths) &&
    (isTableVerbatim || written.length === columns)
  ) {
    return comment;
  }
  return formatTableWidthsComment(widths);
}

/** A tint attribute's value, or `null` for none (or anything else). */
function tintOf(value: unknown): TableTint | null {
  return isTableTint(value) ? value : null;
}

/** A table node's column tints (`columnTints`), one per column. */
export function tableColumnTints(
  node: ProseMirrorNode,
  columns: number
): Array<TableTint | null> {
  const value: unknown = node.attrs.columnTints;
  return Array.from({ length: columns }, (_, index) =>
    Array.isArray(value) ? tintOf(value[index]) : null
  );
}

/** A table node's row tints (each row's `tint`), one per row. */
export function tableRowTints(node: ProseMirrorNode): Array<TableTint | null> {
  const tints: Array<TableTint | null> = [];
  node.forEach(row => {
    tints.push(tintOf(row.attrs.tint));
  });
  return tints;
}

/** The style a table node shows (`model/table-style.ts`). */
export function tableStyleOf(node: ProseMirrorNode): TableStyle {
  const columns = node.firstChild?.childCount ?? 0;
  return {
    headerRow: node.attrs.headerRow !== false,
    headerColumn: node.attrs.headerColumn === true,
    rowTints: tintEntries(tableRowTints(node)),
    columnTints: tintEntries(tableColumnTints(node, columns))
  };
}

/**
 * The style comment line of a table of `rows` rows and `columns` columns:
 * as written while it gives the same style (and the table is written as
 * written, or the comment tints no row or column the table lacks), else
 * written anew from the node (none for the default style).
 */
function tableStyleLine(
  node: ProseMirrorNode,
  rows: number,
  columns: number,
  isTableVerbatim: boolean
): string {
  const style = tableStyleOf(node);
  const comment = stringAttr(node.attrs, 'styleComment', '');
  const written = comment === '' ? null : parseTableStyleComment(comment);
  if (
    written !== null &&
    sameTableStyle(fitTableStyle(written, rows, columns), style) &&
    (isTableVerbatim || !hasTintsOutside(written, rows, columns))
  ) {
    return comment;
  }
  return formatTableStyleComment(style);
}

/**
 * The table as written while its cells (as Markdown) and alignments are
 * those it was written with, else regenerated (`serializeMarkdownTable`:
 * padded rows, alignment cells, `|` escaped); its metadata comments, if
 * any, on the lines above it: widths then style, unless it was written
 * with the style comment first.
 */
function renderTable(node: ProseMirrorNode): string {
  const table = tableMarkdownModel(node);
  const written = stringAttr(node.attrs, 'markdown', '');
  const original = writtenTableModel(written);
  const isVerbatim =
    original !== null && JSON.stringify(original) === JSON.stringify(table);
  const text = isVerbatim ? written : serializeMarkdownTable(table);
  const columns = table.header.length;
  const widths = tableWidthsLine(node, columns, isVerbatim);
  const style = tableStyleLine(node, node.childCount, columns, isVerbatim);
  const lines =
    node.attrs.isStyleFirst === true ? [style, widths] : [widths, style];
  return [...lines.filter(line => line !== ''), text].join('\n');
}

/** A table row as a GFM row (`| a | b |`). */
function renderTableRow(row: ProseMirrorNode): string {
  const cells: string[] = [];
  row.forEach(cell => {
    cells.push(escapeTableCell(tableCellMarkdown(cell)));
  });
  return `| ${cells.join(' | ')} |`;
}

/** Whether a callout holds only one empty paragraph (no body lines). */
function isEmptyCalloutBody(node: ProseMirrorNode): boolean {
  const first = node.firstChild;
  return (
    node.childCount === 1 &&
    first !== null &&
    first.type.name === BLOCK_NODES.paragraph &&
    first.childCount === 0
  );
}

function renderCallout(node: ProseMirrorNode): string {
  const marker = stringAttr(
    node.attrs,
    'marker',
    MARKDOWN_STYLE_DEFAULTS.calloutMarker
  );
  const prefix = stringAttr(
    node.attrs,
    'bodyPrefix',
    MARKDOWN_STYLE_DEFAULTS.calloutBodyPrefix
  );
  const spacing = node.attrs.isSpaced === true ? '\n>' : '';
  if (isEmptyCalloutBody(node)) {
    return `${marker}${spacing}`;
  }
  const body = renderChildren(node, node.attrs.tight === true);
  return `${marker}${spacing}\n${prefixLines(body, prefix, prefix, '>')}`;
}

function renderNode(node: ProseMirrorNode): string {
  switch (node.type.name) {
    case BLOCK_NODES.paragraph:
      return renderInline(node);
    case BLOCK_NODES.heading:
      return renderHeading(node);
    case BLOCK_NODES.table:
      return renderTable(node);
    case BLOCK_NODES.tableRow:
      // Copied table cells: one GFM row per line.
      return renderTableRow(node);
    case BLOCK_NODES.callout:
      return renderCallout(node);
    case BLOCK_NODES.tableOfContents:
      return stringAttr(node.attrs, 'marker', '[TOC]');
    case BLOCK_NODES.databaseEmbed:
      return databaseFenceOf(node);
    case BLOCK_NODES.pageLink:
      return pageLinkMarkdownOf(node);
    case BLOCK_NODES.meetingEmbed:
      return meetingMarkdownOf(node);
    case BLOCK_NODES.blockquote:
      return prefixLines(
        renderChildren(node, node.attrs.tight === true),
        '> ',
        '> ',
        '>'
      );
    case BLOCK_NODES.bulletList:
    case BLOCK_NODES.orderedList:
    case BLOCK_NODES.taskList:
      return renderList(node);
    case BLOCK_NODES.codeBlock:
      return renderCodeBlock(node);
    case BLOCK_NODES.columns:
      // A layout written anew (copied, or with no source): canonical fences.
      return writeColumns(node, undefined, {
        lineEnding: LINE_ENDINGS.lf,
        renderBlock: renderNode
      }).text;
    case BLOCK_NODES.column:
      return writeColumnBlocks(node, renderNode);
    case BLOCK_NODES.horizontalRule:
      return stringAttr(
        node.attrs,
        'marker',
        MARKDOWN_STYLE_DEFAULTS.ruleMarker
      );
    default:
      // `markdownSource` and anything unknown: its text as written.
      return node.textContent;
  }
}

/** Markdown (LF line breaks) of one top-level block editor node. */
export function renderBlockMarkdown(node: ProseMirrorNode): string {
  return renderNode(node);
}
