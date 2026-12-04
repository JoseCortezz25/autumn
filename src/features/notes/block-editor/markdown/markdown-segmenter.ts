import type { SyntaxNode } from '@lezer/common';
import { parseDatabaseFence } from '@/features/databases';
import { parseCalloutMarker } from '../../model/callout';
import { parseMeetingMarkerLine } from '@/features/meetings';
import { parsePageMarkerLine } from '../../model/page-marker';
import { tableMetadataKind } from '../../model/table-metadata';
import type { TableMetadataKind } from '../../model/table-metadata';
import { extractLinks } from '../../model/wikilink';
import { isColumnsOpenerLine, parseColumnsAt } from './column-layout';
import type { ParsedColumn, ParsedColumns } from './column-layout';
import { detectLineEnding } from './line-endings';
import type { LineEnding } from './line-endings';
import { noteMarkdownParser } from './note-markdown-parser';

/**
 * Splits a note into its top-level Markdown blocks without losing a byte.
 *
 * A block is a run of whole lines holding one top-level node of the note
 * dialect (`note-markdown-parser.ts`): a paragraph, a heading, a whole list,
 * a quote/callout, a code fence, a table... Everything between blocks is
 * blank: the separators keep those line breaks and blank lines exactly, and
 * `leading` / `trailing` keep what comes before the first block and after the
 * last one. `joinSegments(segmentMarkdown(source)) === source` for every
 * string.
 *
 * A column layout (`:::: columns`, `column-layout.ts`) is one top-level
 * block; each of its columns holds the segmentation of its own lines. A
 * table's metadata comments (`<!-- table-widths: … -->` and
 * `<!-- table-style: … -->` on the lines right above it, in either order,
 * `model/table-metadata.ts`) are part of the table's block. A page marker
 * line (`<!-- page: <id> -->`, `model/page-marker.ts`) on its own is a
 * `page` block, and a meeting marker line (`<!-- meeting: <id> -->`) a
 * `meeting` block.
 */

export const BLOCK_KINDS = {
  paragraph: 'paragraph',
  heading: 'heading',
  setextHeading: 'setext-heading',
  bulletList: 'bullet-list',
  orderedList: 'ordered-list',
  blockquote: 'blockquote',
  callout: 'callout',
  fencedCode: 'fenced-code',
  indentedCode: 'indented-code',
  database: 'database',
  /** A page marker line: a child page shown as a block. */
  page: 'page',
  /** A meeting marker line: a meeting shown as a block. */
  meeting: 'meeting',
  table: 'table',
  horizontalRule: 'horizontal-rule',
  tableOfContents: 'table-of-contents',
  image: 'image',
  imageRow: 'image-row',
  html: 'html',
  linkReference: 'link-reference',
  /** A column layout (Pandoc fenced divs). */
  columns: 'columns',
  unknown: 'unknown'
} as const;

export type BlockKind = (typeof BLOCK_KINDS)[keyof typeof BLOCK_KINDS];

/**
 * Constructs found inside a block. They tell the block editor which blocks
 * it can edit natively and which must stay Markdown source (see
 * `docs/block-editor/parity.md`, syntax inventory).
 */
export const BLOCK_FEATURES = {
  emphasis: 'emphasis',
  strong: 'strong',
  strikethrough: 'strikethrough',
  highlight: 'highlight',
  underline: 'underline',
  inlineCode: 'inline-code',
  link: 'link',
  referenceLink: 'reference-link',
  autolink: 'autolink',
  bareUrl: 'bare-url',
  image: 'image',
  wikilink: 'wikilink',
  hardBreak: 'hard-break',
  escape: 'escape',
  entity: 'entity',
  inlineHtml: 'inline-html',
  subscript: 'subscript',
  superscript: 'superscript',
  emojiShortcode: 'emoji-shortcode',
  task: 'task',
  mixedTaskList: 'mixed-task-list',
  nestedList: 'nested-list',
  tocLine: 'toc-line'
} as const;

export type BlockFeature = (typeof BLOCK_FEATURES)[keyof typeof BLOCK_FEATURES];

const FEATURE_ORDER: ReadonlyArray<BlockFeature> =
  Object.values(BLOCK_FEATURES);

export interface MarkdownBlock {
  kind: BlockKind;
  /**
   * The block's lines, from the start of its first line to the end of its
   * last non-blank line. The line break after it is not part of it (for a
   * CRLF line, the `\r` stays in the separator).
   */
  source: string;
  /** Offset of `source` in the note. */
  from: number;
  /** Offset just after `source` in the note. */
  to: number;
  /** Constructs inside the block, in `BLOCK_FEATURES` order. */
  features: ReadonlyArray<BlockFeature>;
  /** The layout's parts, for a `columns` block. */
  columns?: MarkdownColumns;
}

/** One column of a layout: its fences as written and its blocks. */
export interface MarkdownColumn extends ParsedColumn {
  /** The column's lines as a note of their own (`body`). */
  segmented: SegmentedMarkdown;
}

/** A column layout's parts, as written (`column-layout.ts`). */
export interface MarkdownColumns extends Omit<ParsedColumns, 'columns'> {
  columns: MarkdownColumn[];
}

export interface SegmentedMarkdown {
  /** Blank lines before the first block (empty when the note has no blocks). */
  leading: string;
  blocks: MarkdownBlock[];
  /**
   * `separators[i]` joins `blocks[i]` and `blocks[i + 1]`: the line break that
   * ends `blocks[i]` plus any blank lines. Always holds at least one line
   * break and nothing but spaces, tabs and line breaks.
   */
  separators: string[];
  /** Everything after the last block (the whole note when it has no blocks). */
  trailing: string;
  /** Dominant line ending, used for text the block editor writes again. */
  lineEnding: LineEnding;
}

const HEADING_NODES: ReadonlySet<string> = new Set([
  'ATXHeading1',
  'ATXHeading2',
  'ATXHeading3',
  'ATXHeading4',
  'ATXHeading5',
  'ATXHeading6'
]);

const SETEXT_HEADING_NODES: ReadonlySet<string> = new Set([
  'SetextHeading1',
  'SetextHeading2'
]);

const HTML_BLOCK_NODES: ReadonlySet<string> = new Set([
  'HTMLBlock',
  'CommentBlock',
  'ProcessingInstructionBlock'
]);

/** Kinds whose text is literal: a `[TOC]` line inside them stays text. */
const LITERAL_KINDS: ReadonlySet<BlockKind> = new Set([
  BLOCK_KINDS.fencedCode,
  BLOCK_KINDS.indentedCode,
  BLOCK_KINDS.database,
  BLOCK_KINDS.page,
  BLOCK_KINDS.meeting,
  BLOCK_KINDS.html
]);

/** Inline nodes that map one-to-one onto a feature. */
const INLINE_FEATURES: Readonly<Record<string, BlockFeature>> = {
  Emphasis: BLOCK_FEATURES.emphasis,
  StrongEmphasis: BLOCK_FEATURES.strong,
  Strikethrough: BLOCK_FEATURES.strikethrough,
  Highlight: BLOCK_FEATURES.highlight,
  Underline: BLOCK_FEATURES.underline,
  InlineCode: BLOCK_FEATURES.inlineCode,
  Autolink: BLOCK_FEATURES.autolink,
  HardBreak: BLOCK_FEATURES.hardBreak,
  Escape: BLOCK_FEATURES.escape,
  Entity: BLOCK_FEATURES.entity,
  HTMLTag: BLOCK_FEATURES.inlineHtml,
  Comment: BLOCK_FEATURES.inlineHtml,
  ProcessingInstruction: BLOCK_FEATURES.inlineHtml,
  Subscript: BLOCK_FEATURES.subscript,
  Superscript: BLOCK_FEATURES.superscript,
  Emoji: BLOCK_FEATURES.emojiShortcode,
  Task: BLOCK_FEATURES.task
};

const LIST_NODES: ReadonlySet<string> = new Set(['BulletList', 'OrderedList']);

/** A `URL` under any other node is a bare (GFM extended) autolink. */
const URL_OWNER_NODES: ReadonlySet<string> = new Set([
  'Link',
  'Image',
  'Autolink',
  'LinkReference'
]);

/** Same rule as the live preview: a line holding only `[TOC]` (any case). */
const TOC_LINE = /^[ \t]*\[toc\][ \t]*$/i;

const BLANK_LINE = /^[ \t\r]*$/;

/** A line range of the note that holds one block. */
interface BlockRange {
  from: number;
  to: number;
  node: SyntaxNode | null;
}

/** A block range of the note and the parse it comes from. */
interface ScannedRange extends BlockRange {
  /** The text `node` was parsed from; `shift` is its offset in the note. */
  base: string;
  shift: number;
  /** A column layout, with each column's lines scanned on their own. */
  layout?: ScannedLayout;
}

interface ScannedColumn extends ParsedColumn {
  scan: Scan;
}

interface ScannedLayout extends Omit<ParsedColumns, 'columns'> {
  columns: ScannedColumn[];
}

/** The parsed text of a top-level parse (for the link labels it defines). */
interface ParsedText {
  top: SyntaxNode;
  base: string;
}

interface Scan {
  ranges: ScannedRange[];
  /** Every parse made, nested columns included. */
  parses: ParsedText[];
}

function lineStartOf(source: string, pos: number): number {
  return pos === 0 ? 0 : source.lastIndexOf('\n', pos - 1) + 1;
}

function lineEndOf(source: string, pos: number): number {
  const newline = source.indexOf('\n', pos);
  return newline === -1 ? source.length : newline;
}

function isBlank(text: string): boolean {
  return BLANK_LINE.test(text);
}

/**
 * End of the last non-blank line of the range `[from, pos's line end)`,
 * without the `\r` of a CRLF break.
 */
function contentEndOf(source: string, from: number, pos: number): number {
  let end = lineEndOf(source, pos);
  for (;;) {
    const start = lineStartOf(source, end);
    if (start <= from || !isBlank(source.slice(start, end))) {
      break;
    }
    end = start - 1;
  }
  if (end > from && source[end - 1] === '\r' && source[end] === '\n') {
    end -= 1;
  }
  return end;
}

/** Ranges of the non-blank lines in `[from, to)` (both at line starts). */
function strayRanges(source: string, from: number, to: number): BlockRange[] {
  const ranges: BlockRange[] = [];
  let runStart = -1;
  let runEnd = -1;
  for (let start = from; start < to;) {
    const end = Math.min(lineEndOf(source, start), to);
    if (!isBlank(source.slice(start, end))) {
      if (runStart === -1) {
        runStart = start;
      }
      runEnd = end;
    } else if (runStart !== -1) {
      ranges.push({
        from: runStart,
        to: contentEndOf(source, runStart, runEnd),
        node: null
      });
      runStart = -1;
    }
    start = end + 1;
  }
  if (runStart !== -1) {
    ranges.push({
      from: runStart,
      to: contentEndOf(source, runStart, runEnd),
      node: null
    });
  }
  return ranges;
}

/**
 * Line ranges of the top-level nodes. Nodes sharing a line merge into one
 * range (with no node, so it becomes an `unknown` block); non-blank text
 * outside every node becomes its own `unknown` range. Neither happens with
 * the current grammar; both keep the segmentation lossless if it changes.
 */
function blockRanges(source: string, top: SyntaxNode): BlockRange[] {
  const merged: BlockRange[] = [];
  for (let node = top.firstChild; node; node = node.nextSibling) {
    const from = lineStartOf(source, node.from);
    // An unclosed fence runs to the end of the note, line break included.
    const last =
      node.to > from && source[node.to - 1] === '\n' ? node.to - 1 : node.to;
    const range: BlockRange = {
      from,
      to: contentEndOf(source, from, Math.max(last, from)),
      node
    };
    const previous = merged[merged.length - 1];
    if (previous && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
      previous.node = null;
    } else {
      merged.push(range);
    }
  }
  const ranges: BlockRange[] = [];
  let cursor = 0;
  for (const range of merged) {
    ranges.push(...strayRanges(source, cursor, range.from), range);
    cursor = lineEndOf(source, range.to) + 1;
  }
  ranges.push(...strayRanges(source, cursor, source.length));
  return ranges;
}

/** CommonMark link label matching: case-insensitive, inner blanks collapsed. */
function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Labels of every link reference definition in the note. */
function definedLabels(source: string, top: SyntaxNode): ReadonlySet<string> {
  const labels = new Set<string>();
  const cursor = top.cursor();
  do {
    if (cursor.name === 'LinkReference') {
      const label = cursor.node.getChild('LinkLabel');
      if (label) {
        labels.add(normalizeLabel(source.slice(label.from + 1, label.to - 1)));
      }
    }
  } while (cursor.next());
  return labels;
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

/**
 * Whether a link or image without a URL uses a defined reference
 * (`[text][label]`, `[label][]`, `[label]`). Without a definition the
 * brackets are literal text.
 */
function isReferenceLink(
  node: SyntaxNode,
  source: string,
  labels: ReadonlySet<string>
): boolean {
  if (labels.size === 0 || node.getChild('URL')) {
    return false;
  }
  const marks = childrenNamed(node, 'LinkMark');
  const label = node.getChild('LinkLabel');
  const text =
    marks.length >= 2 ? source.slice(marks[0].to, marks[1].from) : '';
  const labelText =
    label && label.to - label.from > 2
      ? source.slice(label.from + 1, label.to - 1)
      : text;
  return labels.has(normalizeLabel(labelText));
}

/** Adds the list features of a `BulletList` / `OrderedList` node. */
function addListFeatures(list: SyntaxNode, into: Set<BlockFeature>): void {
  const items = childrenNamed(list, 'ListItem');
  let tasks = 0;
  for (const item of items) {
    if (item.getChild('Task')) {
      tasks += 1;
    }
    if (item.getChild('BulletList') || item.getChild('OrderedList')) {
      into.add(BLOCK_FEATURES.nestedList);
    }
  }
  if (tasks > 0 && tasks < items.length) {
    into.add(BLOCK_FEATURES.mixedTaskList);
  }
}

function collectNodeFeatures(
  node: SyntaxNode,
  source: string,
  labels: ReadonlySet<string>,
  into: Set<BlockFeature>
): void {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    const feature = INLINE_FEATURES[child.name];
    if (feature) {
      into.add(feature);
    }
    if (child.name === 'Link' || child.name === 'Image') {
      if (child.getChild('URL')) {
        into.add(
          child.name === 'Image' ? BLOCK_FEATURES.image : BLOCK_FEATURES.link
        );
      } else if (isReferenceLink(child, source, labels)) {
        into.add(BLOCK_FEATURES.referenceLink);
      }
    }
    if (child.name === 'URL' && !URL_OWNER_NODES.has(node.name)) {
      into.add(BLOCK_FEATURES.bareUrl);
    }
    if (LIST_NODES.has(child.name)) {
      addListFeatures(child, into);
    }
    collectNodeFeatures(child, source, labels, into);
  }
}

function blockFeatures(
  range: BlockRange,
  kind: BlockKind,
  text: string,
  source: string,
  labels: ReadonlySet<string>
): BlockFeature[] {
  if (kind === BLOCK_KINDS.page) {
    // The marker is the whole block: nothing inside it is Markdown.
    return [];
  }
  const found = new Set<BlockFeature>();
  if (range.node) {
    if (LIST_NODES.has(range.node.name)) {
      addListFeatures(range.node, found);
    }
    collectNodeFeatures(range.node, source, labels, found);
  }
  if (extractLinks(text).length > 0) {
    found.add(BLOCK_FEATURES.wikilink);
  }
  if (
    kind !== BLOCK_KINDS.tableOfContents &&
    !LITERAL_KINDS.has(kind) &&
    text.split('\n').some(line => TOC_LINE.test(line.replace(/\r$/, '')))
  ) {
    found.add(BLOCK_FEATURES.tocLine);
  }
  return FEATURE_ORDER.filter(feature => found.has(feature));
}

/**
 * Number of images when a one-line paragraph holds only images (with URLs)
 * separated by blanks, otherwise 0. One image is an image block; two or more
 * are an image row, as the live preview renders them.
 */
function imageOnlyCount(
  node: SyntaxNode,
  source: string,
  text: string
): number {
  if (text.includes('\n')) {
    return 0;
  }
  let count = 0;
  let cursor = node.from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (
      child.name !== 'Image' ||
      !child.getChild('URL') ||
      source.slice(cursor, child.from).trim() !== ''
    ) {
      return 0;
    }
    count += 1;
    cursor = child.to;
  }
  return source.slice(cursor, node.to).trim() === '' ? count : 0;
}

function paragraphKind(node: SyntaxNode, source: string, text: string) {
  if (!text.includes('\n') && TOC_LINE.test(text.replace(/\r$/, ''))) {
    return BLOCK_KINDS.tableOfContents;
  }
  const images = imageOnlyCount(node, source, text);
  if (images === 1) {
    return BLOCK_KINDS.image;
  }
  return images > 1 ? BLOCK_KINDS.imageRow : BLOCK_KINDS.paragraph;
}

function firstLineOf(text: string): string {
  const newline = text.indexOf('\n');
  return (newline === -1 ? text : text.slice(0, newline)).replace(/\r$/, '');
}

function blockKind(
  node: SyntaxNode | null,
  source: string,
  text: string,
  allowMeetings: boolean
): BlockKind {
  if (!node) {
    return BLOCK_KINDS.unknown;
  }
  const { name } = node;
  if (HEADING_NODES.has(name)) {
    return BLOCK_KINDS.heading;
  }
  if (SETEXT_HEADING_NODES.has(name)) {
    return BLOCK_KINDS.setextHeading;
  }
  if (HTML_BLOCK_NODES.has(name)) {
    if (text.includes('\n')) {
      return BLOCK_KINDS.html;
    }
    if (parsePageMarkerLine(text) !== null) {
      return BLOCK_KINDS.page;
    }
    return allowMeetings && parseMeetingMarkerLine(text) !== null
      ? BLOCK_KINDS.meeting
      : BLOCK_KINDS.html;
  }
  switch (name) {
    case 'Paragraph':
      return paragraphKind(node, source, text);
    case 'BulletList':
      return BLOCK_KINDS.bulletList;
    case 'OrderedList':
      return BLOCK_KINDS.orderedList;
    case 'Blockquote':
      return parseCalloutMarker(firstLineOf(text))
        ? BLOCK_KINDS.callout
        : BLOCK_KINDS.blockquote;
    case 'FencedCode':
      return parseDatabaseFence(text)
        ? BLOCK_KINDS.database
        : BLOCK_KINDS.fencedCode;
    case 'CodeBlock':
      return BLOCK_KINDS.indentedCode;
    case 'Table':
      return BLOCK_KINDS.table;
    case 'HorizontalRule':
      return BLOCK_KINDS.horizontalRule;
    case 'LinkReference':
      return BLOCK_KINDS.linkReference;
    default:
      return BLOCK_KINDS.unknown;
  }
}

/**
 * The block ranges of `source`. With `allowColumns`, a paragraph that opens
 * a valid column layout becomes one layout range (its columns scanned on
 * their own) and the text after the layout is parsed again from its next
 * line, as a note of its own.
 */
function scan(source: string, allowColumns: boolean): Scan {
  const ranges: ScannedRange[] = [];
  const parses: ParsedText[] = [];
  let shift = 0;
  for (;;) {
    const base = source.slice(shift);
    const top = noteMarkdownParser.parse(base).topNode;
    parses.push({ top, base });
    let resumeAt: number | null = null;
    for (const range of blockRanges(base, top)) {
      const from = range.from + shift;
      const layout =
        allowColumns &&
        range.node?.name === 'Paragraph' &&
        isColumnsOpenerLine(source.slice(from, lineEndOf(source, from)))
          ? parseColumnsAt(source, from)
          : null;
      if (layout) {
        const columns = layout.layout.columns.map((column): ScannedColumn => {
          const nested = scan(column.body, false);
          parses.push(...nested.parses);
          return { ...column, scan: nested };
        });
        ranges.push({
          from,
          to: layout.to,
          node: null,
          base: source,
          shift: 0,
          layout: { ...layout.layout, columns }
        });
        resumeAt = lineEndOf(source, layout.to) + 1;
        break;
      }
      ranges.push({ ...range, from, to: range.to + shift, base, shift });
    }
    if (resumeAt === null || resumeAt >= source.length) {
      return { ranges, parses };
    }
    shift = resumeAt;
  }
}

/** Labels of every link reference definition in any of `parses`. */
function labelsOf(parses: ReadonlyArray<ParsedText>): ReadonlySet<string> {
  const labels = new Set<string>();
  for (const { top, base } of parses) {
    for (const label of definedLabels(base, top)) {
      labels.add(label);
    }
  }
  return labels;
}

function plainBlock(
  source: string,
  range: ScannedRange,
  labels: ReadonlySet<string>,
  allowMeetings: boolean
): MarkdownBlock {
  const text = source.slice(range.from, range.to);
  // Node offsets are offsets in the parsed text, not in the note.
  const local: BlockRange = {
    from: range.from - range.shift,
    to: range.to - range.shift,
    node: range.node
  };
  const kind = blockKind(range.node, range.base, text, allowMeetings);
  return {
    kind,
    source: text,
    from: range.from,
    to: range.to,
    features: blockFeatures(local, kind, text, range.base, labels)
  };
}

function layoutBlock(
  source: string,
  range: ScannedRange,
  layout: ScannedLayout,
  labels: ReadonlySet<string>,
  lineEnding: LineEnding
): MarkdownBlock {
  const columns = layout.columns.map(
    ({ scan: scanned, ...column }): MarkdownColumn => ({
      ...column,
      segmented: build(column.body, scanned, labels, lineEnding, true)
    })
  );
  const found = new Set<BlockFeature>();
  for (const column of columns) {
    for (const block of column.segmented.blocks) {
      for (const feature of block.features) {
        found.add(feature);
      }
    }
  }
  return {
    kind: BLOCK_KINDS.columns,
    source: source.slice(range.from, range.to),
    from: range.from,
    to: range.to,
    features: FEATURE_ORDER.filter(feature => found.has(feature)),
    columns: { ...layout, columns }
  };
}

/** Which table metadata comment `range` is (a valid widths or style comment line), if any. */
function tableMetadataKindOf(
  source: string,
  range: ScannedRange
): TableMetadataKind | null {
  return range.node?.name === 'CommentBlock'
    ? tableMetadataKind(source.slice(range.from, range.to))
    : null;
}

/** Whether `next` sits right below `range` (one line break), in the same container. */
function isRightBelow(
  source: string,
  range: ScannedRange,
  next: ScannedRange | undefined
): next is ScannedRange {
  if (!next || next.layout || next.base !== range.base) {
    return false;
  }
  const gap = source.slice(range.to, next.from);
  return gap === '\n' || gap === '\r\n';
}

/**
 * `ranges` with the metadata comments of each table joined to the table's
 * range: a valid widths or style comment right above a table (a single
 * line break between them), and one of the other kind right above that
 * one (`model/table-metadata.ts`). The metadata is the table's, so the
 * comments go wherever the table goes. Any other comment stays a block of
 * its own.
 */
function withTableMetadata(
  source: string,
  ranges: ReadonlyArray<ScannedRange>
): ScannedRange[] {
  const isTable = (range: ScannedRange | undefined) =>
    range?.node?.name === 'Table' && !range.layout;
  const joined: ScannedRange[] = [];
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index];
    const kind = tableMetadataKindOf(source, range);
    const next = ranges[index + 1];
    const afterNext = ranges[index + 2];
    if (kind !== null && isRightBelow(source, range, next)) {
      if (isTable(next)) {
        joined.push({ ...next, from: range.from });
        index += 1;
        continue;
      }
      const nextKind = tableMetadataKindOf(source, next);
      if (
        nextKind !== null &&
        nextKind !== kind &&
        isTable(afterNext) &&
        isRightBelow(source, next, afterNext)
      ) {
        joined.push({ ...afterNext, from: range.from });
        index += 2;
        continue;
      }
    }
    joined.push(range);
  }
  return joined;
}

/**
 * Splits a `BulletList` mixing task items and plain items into maximal
 * contiguous runs of each kind, preserving exact source offsets and
 * separators. If any run fails validation or does not re-parse cleanly as
 * a single `BulletList`, falls back to `[range]`.
 */
function splitMixedBulletList(
  source: string,
  range: ScannedRange
): ScannedRange[] {
  if (range.layout || range.node?.name !== 'BulletList') {
    return [range];
  }
  const items = childrenNamed(range.node, 'ListItem');
  const runs: SyntaxNode[][] = [];
  let currentRun: SyntaxNode[] = [];
  let currentIsTask: boolean | null = null;
  for (const item of items) {
    const isTask = item.getChild('Task') !== null;
    if (currentIsTask === isTask) {
      currentRun.push(item);
    } else {
      currentRun = [item];
      runs.push(currentRun);
      currentIsTask = isTask;
    }
  }
  if (runs.length < 2) {
    return [range];
  }
  const split: ScannedRange[] = [];
  for (const run of runs) {
    const firstItem = run[0];
    const lastItem = run[run.length - 1];
    const localFrom = lineStartOf(range.base, firstItem.from);
    const last =
      lastItem.to > localFrom && range.base[lastItem.to - 1] === '\n'
        ? lastItem.to - 1
        : lastItem.to;
    const localTo = contentEndOf(
      range.base,
      localFrom,
      Math.max(last, localFrom)
    );
    const from = localFrom + range.shift;
    const to = localTo + range.shift;
    if (from >= to) {
      return [range];
    }
    const previous = split[split.length - 1];
    if (previous) {
      if (from <= previous.to) {
        return [range];
      }
      const separator = source.slice(previous.to, from);
      if (!separator.includes('\n') || !separator.split('\n').every(isBlank)) {
        return [range];
      }
    }
    const runSource = source.slice(from, to);
    const parsed = noteMarkdownParser.parse(runSource).topNode.firstChild;
    if (!parsed || parsed.nextSibling || parsed.name !== 'BulletList') {
      return [range];
    }
    split.push({ from, to, node: parsed, base: runSource, shift: from });
  }
  if (split[0].from !== range.from || split[split.length - 1].to !== range.to) {
    return [range];
  }
  return split;
}

function build(
  source: string,
  scanned: Scan,
  labels: ReadonlySet<string>,
  lineEnding: LineEnding,
  allowMeetings: boolean
): SegmentedMarkdown {
  const ranges = withTableMetadata(source, scanned.ranges).flatMap(range =>
    splitMixedBulletList(source, range)
  );
  if (ranges.length === 0) {
    return {
      leading: '',
      blocks: [],
      separators: [],
      trailing: source,
      lineEnding
    };
  }
  const blocks = ranges.map(range =>
    range.layout
      ? layoutBlock(source, range, range.layout, labels, lineEnding)
      : plainBlock(source, range, labels, allowMeetings)
  );
  const separators = blocks
    .slice(1)
    .map((block, index) => source.slice(blocks[index].to, block.from));
  return {
    leading: source.slice(0, blocks[0].from),
    blocks,
    separators,
    trailing: source.slice(blocks[blocks.length - 1].to),
    lineEnding
  };
}

export interface SegmentOptions {
  /**
   * Whether column layouts are read (the default). Off for text inside
   * another block (a quote's or list item's lines): layouts are top-level
   * only, so there they stay text.
   */
  allowColumns?: boolean;
  /**
   * Whether meeting marker lines are meeting blocks (the default). Off for
   * text inside another block: a marker is a top-level line (contract
   * §14.1), so in a quote or a list item it stays an HTML comment.
   */
  allowMeetings?: boolean;
}

/**
 * Splits `source` into blocks, separators, leading and trailing text. A
 * column's lines are segmented the same way (written in the note's line
 * ending when edited); columns never nest.
 */
export function segmentMarkdown(
  source: string,
  options: SegmentOptions = {}
): SegmentedMarkdown {
  const scanned = scan(source, options.allowColumns ?? true);
  return build(
    source,
    scanned,
    labelsOf(scanned.parses),
    detectLineEnding(source),
    options.allowMeetings ?? true
  );
}

/** Rebuilds the note text from its segments (the inverse of `segmentMarkdown`). */
export function joinSegments(segmented: SegmentedMarkdown): string {
  const parts: string[] = [segmented.leading];
  segmented.blocks.forEach((block, index) => {
    parts.push(block.source, segmented.separators[index] ?? '');
  });
  parts.push(segmented.trailing);
  return parts.join('');
}

/** Where a column layout and its columns are in a note (`columnLayoutsOf`). */
export interface ColumnLayoutRange {
  /** Offsets of the layout, from its opening fence to its closing fence. */
  from: number;
  to: number;
  /** Each column's lines (without its fences) and `width` as written. */
  columns: Array<{ from: number; to: number; width: string | null }>;
}

/**
 * The column layouts of a note, in order, for code that reads note
 * Markdown on its own (the PDF export): the same layouts the editor shows.
 */
export function columnLayoutsOf(markdown: string): ColumnLayoutRange[] {
  return segmentMarkdown(markdown).blocks.flatMap(block =>
    block.columns
      ? [
          {
            from: block.from,
            to: block.to,
            columns: block.columns.columns.map(column => ({
              from: column.bodyFrom,
              to: column.bodyFrom + column.body.length,
              width: column.width
            }))
          }
        ]
      : []
  );
}
