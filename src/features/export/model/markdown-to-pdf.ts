import { GFM, parser } from '@lezer/markdown';
import type { SyntaxNode, Tree } from '@lezer/common';
import {
  COLOR_SPAN_KINDS,
  HIGHLIGHT_NODES,
  TABLE_METADATA_KINDS,
  cellTint,
  fitTableStyle,
  parseTableStyleComment,
  tableMetadataKind,
  tintsByIndex,
  UNDERLINE_NODES,
  calloutBodyText,
  codeInfoWord,
  columnLayoutsOf,
  columnWeights,
  extractLinks,
  fitTableWidths,
  highlightContent,
  highlightSyntax,
  parseAlignment,
  parseCalloutMarker,
  parseImageAlt,
  parseTableWidthsComment,
  splitTableRow,
  tocEntriesOf,
  underlineSyntax
} from '@/features/notes';
import type {
  TableAlignment,
  TableColumnWidth,
  TableStyle,
  TocHeading,
  WikiLink
} from '@/features/notes';
import { parseDatabaseFence } from '@/features/databases';
import { parseMeetingMarkerLine } from '@/features/meetings';
import { parseImageUri } from '@/shared/markdown/autumn-image-uri';
import { PDF_TASK_STATES, PLAIN_TEXT_STYLE } from './pdf-document';
import type {
  PdfBlock,
  PdfImageRef,
  PdfInline,
  PdfListItem,
  PdfTableStyle,
  PdfTaskState,
  PdfTextStyle,
  PdfTocEntry
} from './pdf-document';
import { decodeHtmlEntity, toLinkHref } from './markdown-text';

/**
 * Markdown → PDF document model. Parses with the editor's dialect (GFM plus
 * the app's highlight and underline syntax) and mirrors what the live preview
 * shows: wiki-links as their alias, callouts as tinted boxes, `[TOC]` lines as
 * a table of contents, raw HTML as plain text. Pure: no DOM, no IPC.
 */

const markdownParser = parser.configure([
  GFM,
  highlightSyntax,
  underlineSyntax
]);

/** A line holding only `[TOC]` (any case). */
const TOC_LINE = /^\[toc\]$/i;

/** Blocks whose content is literal text (no headings for the TOC inside). */
const LITERAL_BLOCKS: ReadonlySet<string> = new Set([
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'CommentBlock'
]);

/** Syntax marks that never show up as text. */
const SYNTAX_MARKS: ReadonlySet<string> = new Set([
  'EmphasisMark',
  'CodeMark',
  'LinkMark',
  'StrikethroughMark',
  'HeaderMark',
  'TaskMarker',
  'ListMark',
  'QuoteMark',
  'LinkLabel',
  'LinkTitle',
  HIGHLIGHT_NODES.mark,
  HIGHLIGHT_NODES.color,
  HIGHLIGHT_NODES.textColor,
  UNDERLINE_NODES.mark
]);

/** Raw HTML and comments: shown as source text, never rendered. */
const LITERAL_INLINES: ReadonlySet<string> = new Set([
  'HTMLTag',
  'Comment',
  'ProcessingInstruction'
]);

const HEADING_NODE = /^(ATX|Setext)Heading([1-6])$/;

/** One parsed Markdown text: the main note, a callout body. */
interface MarkdownSource {
  text: string;
  /** Wiki-links of `text`, in order (they cross Markdown syntax nodes). */
  links: WikiLink[];
  /** Only headings of the main note are anchors for the table of contents. */
  isMain: boolean;
  /** Offset of `text` in the note (a part of it: the text around or in a column layout). */
  offset: number;
}

type InlineSegment =
  | { kind: 'text'; text: string; style: PdfTextStyle }
  | { kind: 'break' }
  /** End of a source line (a soft break). */
  | { kind: 'line-end'; style: PdfTextStyle }
  | { kind: 'image'; image: PdfImageRef };

function headingAnchor(from: number): string {
  return `heading-${from}`;
}

function childrenNamed(node: SyntaxNode, name: string): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) {
      found.push(child);
    }
  }
  return found;
}

/** Collects the inline content of one node as styled segments. */
class InlineCollector {
  readonly segments: InlineSegment[] = [];
  private isAtLineStart = true;

  constructor(
    readonly source: MarkdownSource,
    /** Images become segments (paragraphs) or their alt text (cells, headings). */
    readonly allowsImages: boolean
  ) {}

  slice(from: number, to: number): string {
    return this.source.text.slice(from, to);
  }

  /** Source text: newlines end lines, whitespace collapses, indentation goes. */
  pushSource(raw: string, style: PdfTextStyle) {
    raw.split('\n').forEach((line, index) => {
      if (index > 0) {
        this.endLine(style);
      }
      let text = line.replace(/[ \t]+/g, ' ');
      if (this.isAtLineStart) {
        text = text.replace(/^ /, '');
      }
      if (text) {
        this.segments.push({ kind: 'text', text, style });
        this.isAtLineStart = false;
      }
    });
  }

  /** Text kept exactly as given (code, escapes, entities, wiki-link labels). */
  pushLiteral(text: string, style: PdfTextStyle) {
    if (text) {
      this.segments.push({ kind: 'text', text, style });
      this.isAtLineStart = false;
    }
  }

  pushImage(image: PdfImageRef, style: PdfTextStyle) {
    if (this.allowsImages) {
      this.segments.push({ kind: 'image', image });
      this.isAtLineStart = false;
    } else {
      this.pushLiteral(image.alt, style);
    }
  }

  hardBreak() {
    this.segments.push({ kind: 'break' });
    this.isAtLineStart = true;
  }

  endLine(style: PdfTextStyle) {
    this.segments.push({ kind: 'line-end', style });
    this.isAtLineStart = true;
  }
}

/**
 * Emits source text in `from..to`, turning wiki-links into labels. A link may
 * end past `to` (its `[...]` is parsed as other syntax), so the position
 * reached is returned and callers skip what it covered.
 */
function emitSource(
  out: InlineCollector,
  from: number,
  to: number,
  style: PdfTextStyle
): number {
  let pos = from;
  for (const link of out.source.links) {
    if (link.from < pos) {
      continue;
    }
    if (link.from >= to) {
      break;
    }
    out.pushSource(out.slice(pos, link.from), style);
    out.pushLiteral(link.alias ?? link.target, { ...style, isWikilink: true });
    pos = link.to;
  }
  if (pos < to) {
    out.pushSource(out.slice(pos, to), style);
    pos = to;
  }
  return pos;
}

/** Emits the children of `node` between `from` and `to`. */
function walkInline(
  out: InlineCollector,
  node: SyntaxNode,
  from: number,
  to: number,
  style: PdfTextStyle
): void {
  let pos = from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.to <= pos) {
      continue;
    }
    if (child.from >= to) {
      break;
    }
    if (child.from > pos) {
      pos = emitSource(out, pos, child.from, style);
    }
    // Covered (fully or partly) by a wiki-link that started before it.
    if (child.from < pos) {
      continue;
    }
    emitInlineNode(out, child, style);
    pos = child.to;
  }
  if (pos < to) {
    emitSource(out, pos, to, style);
  }
}

function imageRefOf(
  out: InlineCollector,
  node: SyntaxNode
): PdfImageRef | null {
  const marks = childrenNamed(node, 'LinkMark');
  const url = childrenNamed(node, 'URL')[0];
  if (!url || marks.length < 2) {
    return null;
  }
  const { text, width } = parseImageAlt(out.slice(marks[0].to, marks[1].from));
  return {
    imageId: parseImageUri(out.slice(url.from, url.to)),
    alt: text,
    width
  };
}

/** Code span content: line endings become spaces; one wrapping space pair goes. */
function inlineCodeText(out: InlineCollector, node: SyntaxNode): string {
  const marks = childrenNamed(node, 'CodeMark');
  if (marks.length < 2) {
    return out.slice(node.from, node.to);
  }
  const text = out
    .slice(marks[0].to, marks[marks.length - 1].from)
    .replace(/\n/g, ' ');
  return /^ .*[^ ].* $/.test(text) ? text.slice(1, -1) : text;
}

function emitInlineNode(
  out: InlineCollector,
  node: SyntaxNode,
  style: PdfTextStyle
): void {
  const name = node.name;
  if (SYNTAX_MARKS.has(name)) {
    return;
  }
  if (LITERAL_INLINES.has(name)) {
    out.pushLiteral(out.slice(node.from, node.to), style);
    return;
  }
  switch (name) {
    case 'Emphasis':
      walkInline(out, node, node.from, node.to, { ...style, isItalic: true });
      return;
    case 'StrongEmphasis':
      walkInline(out, node, node.from, node.to, { ...style, isBold: true });
      return;
    case 'Strikethrough':
      walkInline(out, node, node.from, node.to, { ...style, isStrike: true });
      return;
    case UNDERLINE_NODES.underline:
      walkInline(out, node, node.from, node.to, {
        ...style,
        isUnderline: true
      });
      return;
    case HIGHLIGHT_NODES.highlight: {
      const content = highlightContent(node, (from, to) => out.slice(from, to));
      if (!content) {
        emitSource(out, node.from, node.to, style);
        return;
      }
      walkInline(
        out,
        node,
        content.from,
        content.to,
        content.style.kind === COLOR_SPAN_KINDS.highlight
          ? { ...style, highlight: content.style.color, textColor: null }
          : { ...style, highlight: null, textColor: content.style.color }
      );
      return;
    }
    case 'InlineCode':
      out.pushLiteral(inlineCodeText(out, node), { ...style, isCode: true });
      return;
    case 'Link': {
      const marks = childrenNamed(node, 'LinkMark');
      const url = childrenNamed(node, 'URL')[0];
      if (!url || marks.length < 2) {
        // `[text]` with no target stays as written.
        emitSource(out, node.from, node.to, style);
        return;
      }
      walkInline(out, node, marks[0].to, marks[1].from, {
        ...style,
        href: toLinkHref(out.slice(url.from, url.to))
      });
      return;
    }
    case 'Autolink': {
      const url = childrenNamed(node, 'URL')[0];
      if (url) {
        emitInlineNode(out, url, style);
      }
      return;
    }
    case 'URL': {
      const text = out.slice(node.from, node.to);
      out.pushLiteral(text, { ...style, href: toLinkHref(text) });
      return;
    }
    case 'Image': {
      const image = imageRefOf(out, node);
      if (image) {
        out.pushImage(image, style);
      } else {
        emitSource(out, node.from, node.to, style);
      }
      return;
    }
    case 'Escape':
      out.pushLiteral(out.slice(node.from + 1, node.to), style);
      return;
    case 'Entity':
      out.pushLiteral(decodeHtmlEntity(out.slice(node.from, node.to)), style);
      return;
    case 'HardBreak':
      out.hardBreak();
      return;
    default:
      walkInline(out, node, node.from, node.to, style);
  }
}

function hasSameStyle(a: PdfTextStyle, b: PdfTextStyle): boolean {
  return (
    a.isBold === b.isBold &&
    a.isItalic === b.isItalic &&
    a.isCode === b.isCode &&
    a.isStrike === b.isStrike &&
    a.isUnderline === b.isUnderline &&
    a.highlight === b.highlight &&
    a.textColor === b.textColor &&
    a.href === b.href &&
    a.isWikilink === b.isWikilink
  );
}

/**
 * Inline segments (no images) → runs: soft line ends become spaces, adjacent
 * runs with the same style merge, and spaces at the edges and around hard
 * breaks are trimmed.
 */
function toInlines(segments: ReadonlyArray<InlineSegment>): PdfInline[] {
  const inlines: PdfInline[] = [];
  const lastText = () => {
    const last = inlines[inlines.length - 1];
    return last?.kind === 'text' ? last : null;
  };
  const trimEnd = () => {
    const last = lastText();
    if (last && !last.style.isCode) {
      last.text = last.text.replace(/ +$/, '');
      if (!last.text) {
        inlines.pop();
      }
    }
  };
  for (const segment of segments) {
    if (segment.kind === 'image') {
      continue;
    }
    if (segment.kind === 'break') {
      trimEnd();
      if (inlines.length > 0) {
        inlines.push({ kind: 'break' });
      }
      continue;
    }
    const piece =
      segment.kind === 'line-end'
        ? { text: ' ', style: segment.style }
        : { text: segment.text, style: segment.style };
    const previous = inlines[inlines.length - 1];
    let text = piece.text;
    const isAfterSpace =
      previous === undefined ||
      previous.kind === 'break' ||
      (!previous.style.isCode && previous.text.endsWith(' '));
    if (isAfterSpace && !piece.style.isCode) {
      text = text.replace(/^ +/, '');
    }
    if (!text) {
      continue;
    }
    if (
      previous?.kind === 'text' &&
      hasSameStyle(previous.style, piece.style)
    ) {
      previous.text += text;
    } else {
      inlines.push({ kind: 'text', text, style: piece.style });
    }
  }
  trimEnd();
  if (inlines[inlines.length - 1]?.kind === 'break') {
    inlines.pop();
  }
  return inlines;
}

function inlineText(inlines: ReadonlyArray<PdfInline>): string {
  return inlines
    .map(inline => (inline.kind === 'text' ? inline.text : ' '))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectInlines(
  source: MarkdownSource,
  node: SyntaxNode,
  allowsImages: boolean
): InlineSegment[] {
  const out = new InlineCollector(source, allowsImages);
  walkInline(out, node, node.from, node.to, PLAIN_TEXT_STYLE);
  return out.segments;
}

/** Source lines; each one but the last keeps its closing `line-end`. */
function splitLines(segments: ReadonlyArray<InlineSegment>): InlineSegment[][] {
  const lines: InlineSegment[][] = [[]];
  for (const segment of segments) {
    lines[lines.length - 1].push(segment);
    if (segment.kind === 'line-end') {
      lines.push([]);
    }
  }
  return lines;
}

function lineText(line: ReadonlyArray<InlineSegment>): string {
  return line
    .map(segment => (segment.kind === 'text' ? segment.text : ''))
    .join('');
}

/**
 * A paragraph, line by line: a line holding only images becomes an image
 * row, a `[TOC]` line a table of contents, and an image inside text splits
 * the paragraph around it.
 */
function appendParagraph(
  source: MarkdownSource,
  node: SyntaxNode,
  blocks: PdfBlock[]
) {
  let pending: InlineSegment[] = [];
  const flush = () => {
    const content = toInlines(pending);
    if (content.length > 0) {
      blocks.push({ kind: 'paragraph', content });
    }
    pending = [];
  };
  for (const line of splitLines(collectInlines(source, node, true))) {
    const images = line.flatMap(segment =>
      segment.kind === 'image' ? [segment.image] : []
    );
    const text = lineText(line).trim();
    const isTextOnly = line.every(
      segment => segment.kind === 'text' || segment.kind === 'line-end'
    );
    if (isTextOnly && TOC_LINE.test(text)) {
      flush();
      blocks.push({ kind: 'toc', entries: [] });
      continue;
    }
    const hasOnlyImages =
      images.length > 0 &&
      text === '' &&
      line.every(segment => segment.kind !== 'break');
    if (hasOnlyImages) {
      flush();
      blocks.push({ kind: 'images', images });
      continue;
    }
    // Text lines join with their own line end (a space in the run's style).
    for (const segment of line) {
      if (segment.kind === 'image') {
        flush();
        blocks.push({ kind: 'images', images: [segment.image] });
      } else {
        pending.push(segment);
      }
    }
  }
  flush();
}

/** Raw HTML blocks are shown as their source lines. */
function literalParagraph(text: string): PdfBlock {
  const content: PdfInline[] = [];
  text.split('\n').forEach((line, index) => {
    if (index > 0) {
      content.push({ kind: 'break' });
    }
    if (line) {
      content.push({ kind: 'text', text: line, style: PLAIN_TEXT_STYLE });
    }
  });
  return { kind: 'paragraph', content };
}

/**
 * Text of a code block. Lezer splits its `CodeText` per line once container
 * prefixes (`> `, list indentation) are stripped; blank lines between them
 * are restored from the source.
 */
function codeTextOf(source: MarkdownSource, node: SyntaxNode): string {
  let text = '';
  let previous: SyntaxNode | null = null;
  for (const part of childrenNamed(node, 'CodeText')) {
    if (previous) {
      const gap = source.text.slice(previous.to, part.from);
      text += '\n'.repeat(gap.split('\n').length - 1);
    }
    text += source.text.slice(part.from, part.to);
    previous = part;
  }
  return text.replace(/\n$/, '');
}

function fencedCodeOf(source: MarkdownSource, node: SyntaxNode): PdfBlock {
  if (parseDatabaseFence(source.text.slice(node.from, node.to))) {
    return { kind: 'database' };
  }
  const info = childrenNamed(node, 'CodeInfo')[0];
  return {
    kind: 'code',
    language: info ? codeInfoWord(source.text.slice(info.from, info.to)) : '',
    text: codeTextOf(source, node)
  };
}

/**
 * Cells of a table row, split at its `|` delimiters. Empty cells have no
 * `TableCell` node, so they come back as `null`.
 */
function rowCells(row: SyntaxNode): Array<SyntaxNode | null> {
  const cells: Array<SyntaxNode | null> = [];
  let cell: SyntaxNode | null = null;
  let isOpen = false;
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name === 'TableDelimiter') {
      if (isOpen) {
        cells.push(cell);
      }
      cell = null;
      isOpen = true;
    } else if (child.name === 'TableCell') {
      cell = child;
      isOpen = true;
    }
  }
  if (cell) {
    cells.push(cell);
  }
  return cells;
}

function fitRow<T>(cells: ReadonlyArray<T>, columns: number, empty: T): T[] {
  return Array.from({ length: columns }, (_, index) => cells[index] ?? empty);
}

/** The block next to `node` in its container (`1`) or before it (`-1`), past `>` marks. */
function siblingBlock(
  node: SyntaxNode | null,
  direction: 1 | -1
): SyntaxNode | null {
  let sibling = direction > 0 ? node?.nextSibling : node?.prevSibling;
  while (sibling?.name === 'QuoteMark') {
    sibling = direction > 0 ? sibling.nextSibling : sibling.prevSibling;
  }
  return sibling ?? null;
}

/** The text of a comment block, without its final line break. */
function commentText(source: MarkdownSource, comment: SyntaxNode): string {
  return source.text.slice(comment.from, comment.to).replace(/\n$/, '');
}

/** Whether `comment` is a meeting marker line (at the start of its line). */
function isMeetingMarker(source: MarkdownSource, comment: SyntaxNode): boolean {
  const lineStart = source.text.lastIndexOf('\n', comment.from - 1) + 1;
  const text = commentText(source, comment);
  return (
    lineStart === comment.from &&
    !text.includes('\n') &&
    parseMeetingMarkerLine(text) !== null
  );
}

/** Whether `below` starts on the line right after `above` (one line break between them). */
function isRightBelow(
  source: MarkdownSource,
  above: SyntaxNode,
  below: SyntaxNode
): boolean {
  return source.text.slice(above.to, below.from).split('\n').length === 2;
}

/** The metadata comment `node` is (a valid widths or style comment block), if any. */
function metadataKindOf(source: MarkdownSource, node: SyntaxNode | null) {
  return node?.name === 'CommentBlock'
    ? tableMetadataKind(commentText(source, node))
    : null;
}

/**
 * The metadata comment blocks of `table`: a valid widths or style comment
 * right above it (one line break between them, as the editor writes it),
 * and one of the other kind right above that one.
 */
function tableMetadataBlocks(
  source: MarkdownSource,
  table: SyntaxNode
): SyntaxNode[] {
  const first = siblingBlock(table, -1);
  const firstKind = metadataKindOf(source, first);
  if (!first || firstKind === null || !isRightBelow(source, first, table)) {
    return [];
  }
  const second = siblingBlock(first, -1);
  const secondKind = metadataKindOf(source, second);
  return second &&
    secondKind !== null &&
    secondKind !== firstKind &&
    isRightBelow(source, second, first)
    ? [second, first]
    : [first];
}

/** Whether a comment block is a table's metadata (never shown as text). */
function isTableMetadataBlock(
  source: MarkdownSource,
  comment: SyntaxNode
): boolean {
  if (metadataKindOf(source, comment) === null) {
    return false;
  }
  let next = siblingBlock(comment, 1);
  if (next && metadataKindOf(source, next) !== null) {
    next = siblingBlock(next, 1);
  }
  return (
    next?.name === 'Table' &&
    tableMetadataBlocks(source, next).some(block => block.from === comment.from)
  );
}

/** The widths and style the metadata comments of `table` hold. */
function tableMetadataOf(
  source: MarkdownSource,
  table: SyntaxNode
): { widths: TableColumnWidth[] | null; style: TableStyle | null } {
  let widths: TableColumnWidth[] | null = null;
  let style: TableStyle | null = null;
  for (const block of tableMetadataBlocks(source, table)) {
    const text = commentText(source, block);
    if (tableMetadataKind(text) === TABLE_METADATA_KINDS.widths) {
      widths = parseTableWidthsComment(text);
    } else {
      style = parseTableStyleComment(text);
    }
  }
  return { widths, style };
}

/** How a table with a style comment is drawn: its headers and each cell's tint. */
function pdfTableStyleOf(
  style: TableStyle,
  rows: number,
  columns: number
): PdfTableStyle {
  const fitted = fitTableStyle(style, rows, columns);
  const rowTints = tintsByIndex(fitted.rowTints, rows);
  const columnTints = tintsByIndex(fitted.columnTints, columns);
  return {
    headerRow: fitted.headerRow,
    headerColumn: fitted.headerColumn,
    cellTints: rowTints.map(rowTint =>
      columnTints.map(columnTint => cellTint(rowTint, columnTint))
    )
  };
}

/** Column weights for `widths` (`auto` columns get the average width). */
function columnWeightsOf(
  widths: ReadonlyArray<TableColumnWidth>
): number[] | undefined {
  const fixed = widths.filter((width): width is number => width !== null);
  if (fixed.length === 0) {
    return undefined;
  }
  const average = fixed.reduce((sum, width) => sum + width, 0) / fixed.length;
  return widths.map(width => width ?? average);
}

function tableOf(source: MarkdownSource, node: SyntaxNode): PdfBlock {
  const header = childrenNamed(node, 'TableHeader')[0];
  const delimiter = childrenNamed(node, 'TableDelimiter')[0];
  if (!header || !delimiter) {
    return literalParagraph(source.text.slice(node.from, node.to));
  }
  const cellInlines = (cell: SyntaxNode | null): PdfInline[] =>
    cell ? toInlines(collectInlines(source, cell, false)) : [];
  const headerCells = rowCells(header);
  const columns = headerCells.length;
  const alignments = splitTableRow(
    source.text.slice(delimiter.from, delimiter.to)
  ).map(parseAlignment);
  const { widths, style } = tableMetadataOf(source, node);
  const columnWeights = widths
    ? columnWeightsOf(fitTableWidths(widths, columns))
    : undefined;
  const rows = childrenNamed(node, 'TableRow').map(row =>
    fitRow(rowCells(row), columns, null).map(cellInlines)
  );
  return {
    kind: 'table',
    alignments: fitRow<TableAlignment>(alignments, columns, null),
    header: headerCells.map(cellInlines),
    rows,
    ...(columnWeights ? { columnWeights } : {}),
    ...(style
      ? { style: pdfTableStyleOf(style, rows.length + 1, columns) }
      : {})
  };
}

function listOf(source: MarkdownSource, node: SyntaxNode): PdfBlock {
  const isOrdered = node.name === 'OrderedList';
  const items: PdfListItem[] = [];
  let start = 1;
  for (const item of childrenNamed(node, 'ListItem')) {
    const blocks: PdfBlock[] = [];
    let taskState: PdfTaskState | null = null;
    for (let child = item.firstChild; child; child = child.nextSibling) {
      if (child.name === 'ListMark') {
        if (isOrdered && items.length === 0) {
          start = Number.parseInt(source.text.slice(child.from, child.to), 10);
        }
        continue;
      }
      if (child.name === 'Task') {
        const marker = childrenNamed(child, 'TaskMarker')[0];
        const isDone =
          marker !== undefined &&
          /x/i.test(source.text.slice(marker.from, marker.to));
        taskState = isDone ? PDF_TASK_STATES.done : PDF_TASK_STATES.open;
        appendParagraph(source, child, blocks);
        continue;
      }
      appendBlock(source, child, blocks);
    }
    items.push({ taskState, blocks });
  }
  return {
    kind: 'list',
    isOrdered,
    start: Number.isFinite(start) ? start : 1,
    items
  };
}

function quoteOf(source: MarkdownSource, node: SyntaxNode): PdfBlock {
  const quoted = source.text.slice(node.from, node.to);
  const newline = quoted.indexOf('\n');
  const marker = parseCalloutMarker(
    newline === -1 ? quoted : quoted.slice(0, newline)
  );
  if (marker) {
    return {
      kind: 'callout',
      color: marker.color,
      blocks: blocksOfText(calloutBodyText(quoted), false)
    };
  }
  return { kind: 'quote', blocks: blocksOf(source, node) };
}

function appendBlock(
  source: MarkdownSource,
  node: SyntaxNode,
  blocks: PdfBlock[]
) {
  const heading = HEADING_NODE.exec(node.name);
  if (heading) {
    blocks.push({
      kind: 'heading',
      level: Number(heading[2]),
      content: toInlines(collectInlines(source, node, false)),
      anchor:
        source.isMain && heading[1] === 'ATX'
          ? headingAnchor(source.offset + node.from)
          : null
    });
    return;
  }
  switch (node.name) {
    case 'Paragraph':
      appendParagraph(source, node, blocks);
      return;
    case 'BulletList':
    case 'OrderedList':
      blocks.push(listOf(source, node));
      return;
    case 'Blockquote':
      blocks.push(quoteOf(source, node));
      return;
    case 'FencedCode':
      blocks.push(fencedCodeOf(source, node));
      return;
    case 'CodeBlock':
      blocks.push({
        kind: 'code',
        language: '',
        text: codeTextOf(source, node)
      });
      return;
    case 'HorizontalRule':
      blocks.push({ kind: 'rule' });
      return;
    case 'Table':
      blocks.push(tableOf(source, node));
      return;
    case 'CommentBlock':
      // A table's metadata comments are never text: its table uses them.
      if (isTableMetadataBlock(source, node)) {
        return;
      }
      // A meeting block holds audio and a transcript: only a placeholder.
      if (isMeetingMarker(source, node)) {
        blocks.push({ kind: 'meeting' });
        return;
      }
      blocks.push(
        literalParagraph(
          source.text.slice(node.from, node.to).replace(/\n$/, '')
        )
      );
      return;
    case 'HTMLBlock':
    case 'ProcessingInstructionBlock':
      blocks.push(
        literalParagraph(
          source.text.slice(node.from, node.to).replace(/\n$/, '')
        )
      );
      return;
    default:
      // Link reference definitions and stray marks render nothing.
      return;
  }
}

function blocksOf(source: MarkdownSource, parent: SyntaxNode): PdfBlock[] {
  const blocks: PdfBlock[] = [];
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    appendBlock(source, child, blocks);
  }
  return blocks;
}

function sourceOf(text: string, isMain: boolean, offset = 0): MarkdownSource {
  return { text, links: extractLinks(text), isMain, offset };
}

function blocksOfText(text: string, isMain: boolean): PdfBlock[] {
  const source = sourceOf(text, isMain);
  return blocksOf(source, markdownParser.parse(text).topNode);
}

/** ATX headings of the note in order (code and HTML blocks skipped). */
function tocHeadings(source: MarkdownSource, tree: Tree): TocHeading[] {
  const headings: TocHeading[] = [];
  tree.iterate({
    enter: ref => {
      if (LITERAL_BLOCKS.has(ref.name)) {
        return false;
      }
      const level = /^ATXHeading([1-6])$/.exec(ref.name);
      if (!level) {
        return undefined;
      }
      const text = inlineText(
        toInlines(collectInlines(source, ref.node, false))
      );
      if (text) {
        headings.push({
          level: Number(level[1]),
          text,
          from: source.offset + ref.from
        });
      }
      return false;
    }
  });
  return headings;
}

function collectAnchors(blocks: ReadonlyArray<PdfBlock>, into: Set<string>) {
  for (const block of blocks) {
    switch (block.kind) {
      case 'heading':
        if (block.anchor) {
          into.add(block.anchor);
        }
        break;
      case 'quote':
      case 'callout':
        collectAnchors(block.blocks, into);
        break;
      case 'list':
        for (const item of block.items) {
          collectAnchors(item.blocks, into);
        }
        break;
      case 'columns':
        for (const column of block.columns) {
          collectAnchors(column.blocks, into);
        }
        break;
      default:
        break;
    }
  }
}

function withTocEntries(
  blocks: ReadonlyArray<PdfBlock>,
  entries: PdfTocEntry[]
): PdfBlock[] {
  return blocks.map(block => {
    switch (block.kind) {
      case 'toc':
        return { kind: 'toc', entries };
      case 'quote':
      case 'callout':
        return { ...block, blocks: withTocEntries(block.blocks, entries) };
      case 'list':
        return {
          ...block,
          items: block.items.map(item => ({
            ...item,
            blocks: withTocEntries(item.blocks, entries)
          }))
        };
      case 'columns':
        return {
          ...block,
          columns: block.columns.map(column => ({
            ...column,
            blocks: withTocEntries(column.blocks, entries)
          }))
        };
      default:
        return block;
    }
  });
}

/** Blocks and table-of-contents headings of one part of the note. */
interface NotePart {
  blocks: PdfBlock[];
  headings: TocHeading[];
}

function partOf(text: string, from: number, to: number): NotePart {
  const source = sourceOf(text.slice(from, to), true, from);
  const tree = markdownParser.parse(source.text);
  return {
    blocks: blocksOf(source, tree.topNode),
    headings: tocHeadings(source, tree)
  };
}

/**
 * The note in parts: the text around column layouts, and each layout as a
 * `columns` block whose columns are read on their own (as the editor reads
 * them; the text after a layout starts a new part).
 */
function noteParts(text: string): NotePart {
  const blocks: PdfBlock[] = [];
  const headings: TocHeading[] = [];
  let cursor = 0;
  for (const layout of columnLayoutsOf(text)) {
    const before = partOf(text, cursor, layout.from);
    blocks.push(...before.blocks);
    headings.push(...before.headings);
    const weights = columnWeights(layout.columns.map(column => column.width));
    blocks.push({
      kind: 'columns',
      columns: layout.columns.map((column, index) => {
        const part = partOf(text, column.from, column.to);
        headings.push(...part.headings);
        return { weight: weights[index], blocks: part.blocks };
      })
    });
    cursor = layout.to;
  }
  const after = partOf(text, cursor, text.length);
  blocks.push(...after.blocks);
  headings.push(...after.headings);
  return { blocks, headings };
}

/** Builds the PDF document model of a note's Markdown. */
export function buildPdfDocument(markdown: string): PdfBlock[] {
  const text = markdown.replace(/\r\n?/g, '\n');
  const { blocks, headings } = noteParts(text);
  const anchors = new Set<string>();
  collectAnchors(blocks, anchors);
  const entries = tocEntriesOf(headings).map((entry, index) => {
    const anchor = headingAnchor(headings[index].from);
    return {
      depth: entry.depth,
      number: entry.number,
      text: entry.text,
      anchor: anchors.has(anchor) ? anchor : null
    };
  });
  return withTocEntries(blocks, entries);
}

function collectImages(blocks: ReadonlyArray<PdfBlock>, into: PdfImageRef[]) {
  for (const block of blocks) {
    switch (block.kind) {
      case 'images':
        into.push(...block.images);
        break;
      case 'quote':
      case 'callout':
        collectImages(block.blocks, into);
        break;
      case 'list':
        for (const item of block.items) {
          collectImages(item.blocks, into);
        }
        break;
      case 'columns':
        for (const column of block.columns) {
          collectImages(column.blocks, into);
        }
        break;
      default:
        break;
    }
  }
}

/** Every image reference of the document, in reading order. */
export function listPdfImages(blocks: ReadonlyArray<PdfBlock>): PdfImageRef[] {
  const images: PdfImageRef[] = [];
  collectImages(blocks, images);
  return images;
}

/** Stored image ids the document shows, each once, in reading order. */
export function collectPdfImageIds(blocks: ReadonlyArray<PdfBlock>): string[] {
  const ids = new Set<string>();
  for (const image of listPdfImages(blocks)) {
    if (image.imageId) {
      ids.add(image.imageId);
    }
  }
  return [...ids];
}
