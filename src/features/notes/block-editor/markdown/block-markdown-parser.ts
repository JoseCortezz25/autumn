import type { JSONContent } from '@tiptap/core';
import type { SyntaxNode } from '@lezer/common';
import {
  HIGHLIGHT_NODES,
  colorSpanStyleOf,
  highlightTagNode,
  isHighlightColor
} from '../../editor/highlight-syntax';
import { parseCalloutMarker } from '../../model/callout';
import { chipTargetOf } from '../../model/link-chip';
import { parseMarkdownTable } from '../../model/markdown-table';
import type { TableAlignment } from '../../model/markdown-table';
import { splitTableMetadata } from '../../model/table-metadata';
import {
  DEFAULT_TABLE_STYLE,
  fitTableStyle,
  tintsByIndex
} from '../../model/table-style';
import { fitTableWidths } from '../../model/table-widths';
import { extractLinks } from '../../model/wikilink';
import type { WikiLink } from '../../model/wikilink';
import {
  BLOCK_MARKS,
  BLOCK_NODES,
  DEFAULT_MARK_NESTING,
  LINK_STYLES,
  LIST_NUMBERING
} from '../extensions/block-schema';
import type { LinkStyle, ListNumbering } from '../extensions/block-schema';
import { countLineBreaks } from './line-endings';
import {
  BLOCK_FEATURES,
  BLOCK_KINDS,
  segmentMarkdown
} from './markdown-segmenter';
import type {
  BlockFeature,
  BlockKind,
  MarkdownBlock
} from './markdown-segmenter';
import { noteMarkdownParser } from './note-markdown-parser';

/**
 * Markdown block → block editor node (ProseMirror JSON), parsed with the
 * note dialect's own grammar (`note-markdown-parser.ts`, the same lezer
 * grammar as the Raw/Live editor and the segmenter), so the block editor
 * never reads a note differently from the Live editor.
 *
 * Text is kept as the Live editor shows it: only the syntax Live hides
 * becomes structure (heading `#`, quote `>`, list markers, fences, emphasis
 * and code delimiters, link brackets and URLs, `==`, `++`, `~~`). Escapes,
 * entities, `~sub~`, `^sup^` and `:emoji:` stay literal text, as Live shows
 * them, so they are written back byte for byte.
 *
 * Anything else makes the whole block unsupported (`null`): the block
 * editor then keeps it as a `markdownSource` block.
 */

/** Block kinds the block editor can hold as native nodes. */
const NATIVE_KINDS: ReadonlySet<BlockKind> = new Set([
  BLOCK_KINDS.paragraph,
  BLOCK_KINDS.heading,
  BLOCK_KINDS.setextHeading,
  BLOCK_KINDS.bulletList,
  BLOCK_KINDS.orderedList,
  BLOCK_KINDS.blockquote,
  BLOCK_KINDS.callout,
  BLOCK_KINDS.fencedCode,
  BLOCK_KINDS.indentedCode,
  BLOCK_KINDS.database,
  BLOCK_KINDS.page,
  BLOCK_KINDS.meeting,
  BLOCK_KINDS.table,
  BLOCK_KINDS.horizontalRule,
  BLOCK_KINDS.tableOfContents,
  BLOCK_KINDS.image,
  BLOCK_KINDS.imageRow
]);

/**
 * Constructs that keep their whole block as Markdown source: HTML is never
 * rendered, reference links resolve against definitions elsewhere in the
 * note, and a `[TOC]` line inside a paragraph or list is rendered by Live in
 * place. Mixed bullet/task lists are split into separate runs by the segmenter
 * (and unsplit mixed or ordered task lists are still rejected in `parseList`).
 */
const FALLBACK_FEATURES: ReadonlySet<BlockFeature> = new Set([
  BLOCK_FEATURES.referenceLink,
  BLOCK_FEATURES.inlineHtml,
  BLOCK_FEATURES.tocLine
]);

/** Whether `block`'s kind and features allow a native node at all. */
export function isNativeCandidate(block: MarkdownBlock): boolean {
  return (
    NATIVE_KINDS.has(block.kind) &&
    !block.features.some(feature => FALLBACK_FEATURES.has(feature))
  );
}

class UnsupportedMarkdownError extends Error {}

function unsupported(): never {
  throw new UnsupportedMarkdownError('Unsupported Markdown');
}

interface MarkJson {
  type: string;
  attrs?: Record<string, unknown>;
}

const INLINE_NODES_NEVER_NATIVE: ReadonlySet<string> = new Set([
  'HTMLTag',
  'Comment',
  'ProcessingInstruction'
]);

function childrenNamed(node: SyntaxNode, name: string): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) {
      found.push(child);
    }
  }
  return found;
}

function lineStartOf(source: string, pos: number): number {
  return pos === 0 ? 0 : source.lastIndexOf('\n', pos - 1) + 1;
}

function lineEndOf(source: string, pos: number): number {
  const newline = source.indexOf('\n', pos);
  return newline === -1 ? source.length : newline;
}

// ---------------------------------------------------------------- inline

function textNode(text: string, marks: ReadonlyArray<MarkJson>): JSONContent {
  return marks.length > 0
    ? { type: BLOCK_NODES.text, text, marks: [...marks] }
    : { type: BLOCK_NODES.text, text };
}

function breakNode(
  marker: string,
  marks: ReadonlyArray<MarkJson>
): JSONContent {
  const node: JSONContent = {
    type: BLOCK_NODES.hardBreak,
    attrs: { marker }
  };
  if (marks.length > 0) {
    node.marks = [...marks];
  }
  return node;
}

/** Literal text; its line breaks are soft breaks (Live shows them as lines). */
function pushText(
  out: JSONContent[],
  text: string,
  marks: ReadonlyArray<MarkJson>
): void {
  text.split('\n').forEach((line, index) => {
    if (index > 0) {
      out.push(breakNode('', marks));
    }
    if (line !== '') {
      out.push(textNode(line, marks));
    }
  });
}

interface InlineContext {
  source: string;
  out: JSONContent[];
  /** `outer>inner` mark name pairs, as nested in the source. */
  nesting: Set<string>;
  /** Every wiki-link of `source` (the app's grammar, `model/wikilink.ts`). */
  links: ReadonlyArray<WikiLink>;
}

function contains(
  outer: { from: number; to: number },
  inner: { from: number; to: number }
): boolean {
  return outer.from <= inner.from && inner.to <= outer.to;
}

function overlaps(
  left: { from: number; to: number },
  right: { from: number; to: number }
): boolean {
  return left.from < right.to && right.from < left.to;
}

/** The wiki-link chip for `link`, written as it is in the source. */
function wikilinkNode(
  context: InlineContext,
  link: WikiLink,
  marks: ReadonlyArray<MarkJson>
): JSONContent {
  const { source } = context;
  const hasAlias = source[link.targetTo] === '|';
  const node: JSONContent = {
    type: BLOCK_NODES.wikilink,
    attrs: {
      target: source.slice(link.targetFrom, link.targetTo),
      alias: hasAlias ? source.slice(link.targetTo + 1, link.to - 2) : null
    }
  };
  if (marks.length > 0) {
    node.marks = [...marks];
  }
  return node;
}

/**
 * Literal source between `from` and `to` (shown as typed in Live), with the
 * wiki-links inside it as chips.
 */
function pushLiteral(
  context: InlineContext,
  from: number,
  to: number,
  marks: ReadonlyArray<MarkJson>
): void {
  let cursor = from;
  for (const link of context.links) {
    if (link.from < from || link.to > to) {
      continue;
    }
    pushText(context.out, context.source.slice(cursor, link.from), marks);
    context.out.push(wikilinkNode(context, link, marks));
    cursor = link.to;
  }
  pushText(context.out, context.source.slice(cursor, to), marks);
}

interface InlineItem {
  from: number;
  to: number;
  child: SyntaxNode | null;
  link: WikiLink | null;
}

/**
 * Inline content of `parent` between `from` and `to`. Wiki-links (not in the
 * Markdown grammar) take precedence over what lezer parsed inside them
 * (`[[x]]` holds a `[x]` link node); one crossing a syntax node's edge makes
 * the block unsupported.
 */
function parseInlineRange(
  context: InlineContext,
  parent: SyntaxNode,
  from: number,
  to: number,
  marks: ReadonlyArray<MarkJson>
): void {
  const { source, out } = context;
  marks.forEach((outer, index) => {
    for (const inner of marks.slice(index + 1)) {
      context.nesting.add(`${outer.type}>${inner.type}`);
    }
  });
  const range = { from, to };
  const links = context.links.filter(link => overlaps(link, range));
  if (links.some(link => !contains(range, link))) {
    unsupported();
  }
  const items: InlineItem[] = [];
  const children: SyntaxNode[] = [];
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    if (child.to <= from || child.from >= to) {
      continue;
    }
    if (child.from < from || child.to > to) {
      unsupported();
    }
    children.push(child);
    if (links.some(link => contains(link, child))) {
      // Inside a wiki-link: the chip stands for it.
      continue;
    }
    if (links.some(link => overlaps(link, child) && !contains(child, link))) {
      unsupported();
    }
    items.push({ from: child.from, to: child.to, child, link: null });
  }
  for (const link of links) {
    const isNested = children.some(
      child => contains(child, link) && !contains(link, child)
    );
    if (!isNested) {
      items.push({ from: link.from, to: link.to, child: null, link });
    }
  }
  items.sort((left, right) => left.from - right.from);
  let cursor = from;
  for (const item of items) {
    if (item.from < cursor) {
      unsupported();
    }
    pushText(out, source.slice(cursor, item.from), marks);
    if (item.link) {
      out.push(wikilinkNode(context, item.link, marks));
    } else if (item.child) {
      parseInlineNode(context, item.child, marks);
    }
    cursor = item.to;
  }
  pushText(out, source.slice(cursor, to), marks);
}

/** Content between the first and last child (the delimiters) of `node`. */
function parseDelimited(
  context: InlineContext,
  node: SyntaxNode,
  marks: ReadonlyArray<MarkJson>,
  mark: (open: string) => MarkJson
): void {
  const open = node.firstChild;
  const close = node.lastChild;
  if (!open || !close || open === close) {
    unsupported();
  }
  const delimiter = context.source.slice(open.from, open.to);
  parseInlineRange(context, node, open.to, close.from, [
    ...marks,
    mark(delimiter)
  ]);
}

function linkMark(
  href: string,
  title: string | null,
  style: LinkStyle
): MarkJson {
  return {
    type: BLOCK_MARKS.link,
    attrs: { href, title, markdownStyle: style }
  };
}

/** `[text](url)` or `[text](url "title")`; anything else is unsupported. */
function parseLink(
  context: InlineContext,
  node: SyntaxNode,
  marks: ReadonlyArray<MarkJson>
): void {
  const { source } = context;
  const url = node.getChild('URL');
  if (!url) {
    // `[text]` without a definition (references are fallback blocks).
    pushLiteral(context, node.from, node.to, marks);
    return;
  }
  const brackets = childrenNamed(node, 'LinkMark');
  if (brackets.length !== 4) {
    unsupported();
  }
  const [open, close] = brackets;
  const href = source.slice(url.from, url.to);
  const titleNode = node.getChild('LinkTitle');
  const rawTitle = titleNode ? source.slice(titleNode.from, titleNode.to) : '';
  if (href.startsWith('<') || (titleNode && !/^"[^"]*"$/.test(rawTitle))) {
    unsupported();
  }
  const title = titleNode ? rawTitle.slice(1, -1) : null;
  const expected = `[${source.slice(open.to, close.from)}](${href}${
    title === null ? '' : ` "${title}"`
  })`;
  if (expected !== source.slice(node.from, node.to)) {
    unsupported();
  }
  parseInlineRange(context, node, open.to, close.from, [
    ...marks,
    linkMark(href, title, LINK_STYLES.inline)
  ]);
}

/** `![alt](src)` or `![alt](src "title")` (alt kept with its `|N` size). */
function parseImage(
  context: InlineContext,
  node: SyntaxNode,
  marks: ReadonlyArray<MarkJson>
): void {
  const { source } = context;
  const url = node.getChild('URL');
  if (!url) {
    // `![alt]()` and `![[link]]`: literal text, as in Live.
    pushLiteral(context, node.from, node.to, marks);
    return;
  }
  const brackets = childrenNamed(node, 'LinkMark');
  if (brackets.length !== 4) {
    unsupported();
  }
  const [open, close] = brackets;
  const alt = source.slice(open.to, close.from);
  const src = source.slice(url.from, url.to);
  const titleNode = node.getChild('LinkTitle');
  const rawTitle = titleNode ? source.slice(titleNode.from, titleNode.to) : '';
  if (src.startsWith('<') || (titleNode && !/^"[^"]*"$/.test(rawTitle))) {
    unsupported();
  }
  const title = titleNode ? rawTitle.slice(1, -1) : null;
  const expected = `![${alt}](${src}${title === null ? '' : ` "${title}"`})`;
  if (expected !== source.slice(node.from, node.to)) {
    unsupported();
  }
  const image: JSONContent = {
    type: BLOCK_NODES.image,
    attrs: { alt, src, title }
  };
  if (marks.length > 0) {
    image.marks = [...marks];
  }
  context.out.push(image);
}

/**
 * A bare URL or `<autolink>`: a link chip when it is an `http(s)://` or
 * `www.` URL outside a `[text](url)` link; otherwise (an email, `mailto:`,
 * other schemes) the URL as text with a link mark, as before.
 */
function urlNode(
  href: string,
  marks: ReadonlyArray<MarkJson>,
  style: LinkStyle
): JSONContent {
  const isInLink = marks.some(mark => mark.type === BLOCK_MARKS.link);
  if (isInLink || chipTargetOf(href) === null) {
    return textNode(href, [...marks, linkMark(href, null, style)]);
  }
  const chip: JSONContent = {
    type: BLOCK_NODES.linkChip,
    attrs: { href, markdownStyle: style }
  };
  if (marks.length > 0) {
    chip.marks = [...marks];
  }
  return chip;
}

function parseInlineNode(
  context: InlineContext,
  node: SyntaxNode,
  marks: ReadonlyArray<MarkJson>
): void {
  const { source, out } = context;
  switch (node.name) {
    case 'StrongEmphasis':
      parseDelimited(context, node, marks, delimiter => ({
        type: BLOCK_MARKS.bold,
        attrs: { delimiter }
      }));
      return;
    case 'Emphasis':
      parseDelimited(context, node, marks, delimiter => ({
        type: BLOCK_MARKS.italic,
        attrs: { delimiter }
      }));
      return;
    case 'Strikethrough':
      parseDelimited(context, node, marks, () => ({
        type: BLOCK_MARKS.strike
      }));
      return;
    case 'Underline':
      parseDelimited(context, node, marks, () => ({
        type: BLOCK_MARKS.underline
      }));
      return;
    case 'Highlight': {
      const open = node.firstChild;
      const close = node.lastChild;
      if (!open || !close || open === close) {
        unsupported();
      }
      const tag = highlightTagNode(node);
      if (tag?.name === HIGHLIGHT_NODES.textColor) {
        const style = colorSpanStyleOf(node, (from, to) =>
          source.slice(from, to)
        );
        if (style.color === null) {
          unsupported();
        }
        parseInlineRange(context, node, tag.to, close.from, [
          ...marks,
          { type: BLOCK_MARKS.textColor, attrs: { color: style.color } }
        ]);
        return;
      }
      const name = tag ? source.slice(tag.from + 1, tag.to - 1) : null;
      const color = name !== null && isHighlightColor(name) ? name : null;
      if (tag && color === null) {
        unsupported();
      }
      parseInlineRange(context, node, tag ? tag.to : open.to, close.from, [
        ...marks,
        { type: BLOCK_MARKS.highlight, attrs: { color } }
      ]);
      return;
    }
    case 'InlineCode': {
      const open = node.firstChild;
      const close = node.lastChild;
      if (!open || !close || open === close) {
        unsupported();
      }
      const text = source.slice(open.to, close.from);
      if (text === '' || text.includes('\n')) {
        unsupported();
      }
      out.push(
        textNode(text, [
          ...marks,
          {
            type: BLOCK_MARKS.code,
            attrs: { delimiter: source.slice(open.from, open.to) }
          }
        ])
      );
      return;
    }
    case 'Link':
      parseLink(context, node, marks);
      return;
    case 'Image':
      parseImage(context, node, marks);
      return;
    case 'Autolink': {
      const url = node.getChild('URL');
      const href = url ? source.slice(url.from, url.to) : '';
      if (!url || `<${href}>` !== source.slice(node.from, node.to)) {
        unsupported();
      }
      out.push(urlNode(href, marks, LINK_STYLES.autolink));
      return;
    }
    case 'URL':
      out.push(
        urlNode(source.slice(node.from, node.to), marks, LINK_STYLES.bare)
      );
      return;
    case 'HardBreak': {
      const text = source.slice(node.from, node.to);
      if (!text.endsWith('\n')) {
        unsupported();
      }
      out.push(breakNode(text.slice(0, -1), marks));
      return;
    }
    default:
      if (INLINE_NODES_NEVER_NATIVE.has(node.name)) {
        unsupported();
      }
      // Escapes, entities, `~sub~`, `^sup^`, `:emoji:`: literal, as in Live.
      pushLiteral(context, node.from, node.to, marks);
  }
}

/**
 * The mark order (outermost first) that satisfies every `outer>inner` pair
 * of `nesting`, or `null` when the default order already does (or when the
 * pairs contradict each other: the block then fails the exact check).
 */
function markOrderOf(nesting: ReadonlySet<string>): string | null {
  const defaultOrder: ReadonlyArray<string> = DEFAULT_MARK_NESTING;
  const pairs = [...nesting].map(pair => pair.split('>'));
  if (
    pairs.every(
      ([outer, inner]) =>
        defaultOrder.indexOf(outer) < defaultOrder.indexOf(inner)
    )
  ) {
    return null;
  }
  const remaining = [...defaultOrder];
  const order: string[] = [];
  while (remaining.length > 0) {
    const next = remaining.find(name =>
      pairs.every(([outer, inner]) => inner !== name || order.includes(outer))
    );
    if (next === undefined) {
      return null;
    }
    order.push(next);
    remaining.splice(remaining.indexOf(next), 1);
  }
  return order.join(',');
}

interface InlineContent {
  content: JSONContent[];
  markOrder: string | null;
}

function inlineContent(
  source: string,
  parent: SyntaxNode,
  from: number,
  to: number = source.length
): InlineContent {
  const context: InlineContext = {
    source,
    out: [],
    nesting: new Set(),
    links: extractLinks(source)
  };
  parseInlineRange(context, parent, from, to, []);
  return { content: context.out, markOrder: markOrderOf(context.nesting) };
}

// ----------------------------------------------------------------- blocks

/** The single top-level syntax node of a block's source. */
function onlyNode(source: string): SyntaxNode {
  const node = noteMarkdownParser.parse(source).topNode.firstChild;
  if (!node || node.nextSibling) {
    unsupported();
  }
  return node;
}

function parseParagraph(source: string): JSONContent {
  const node = onlyNode(source);
  if (node.name !== 'Paragraph') {
    unsupported();
  }
  const { content, markOrder } = inlineContent(source, node, 0);
  return { type: BLOCK_NODES.paragraph, attrs: { markOrder }, content };
}

const ATX_HEADING = /^ATXHeading([1-6])$/;
const SETEXT_HEADING = /^SetextHeading([12])$/;
const MARKER_INDENT = /^ {0,3}$/;

/**
 * `## Title`, with up to 3 spaces before it (`indent`) and whatever follows
 * the text kept as written (`closing`: trailing spaces, closing `#`s).
 */
function parseHeading(source: string): JSONContent {
  const node = onlyNode(source);
  const level = ATX_HEADING.exec(node.name);
  const marks = childrenNamed(node, 'HeaderMark');
  if (!level || marks.length < 1 || marks.length > 2) {
    unsupported();
  }
  const indent = source.slice(0, marks[0].from);
  if (!MARKER_INDENT.test(indent)) {
    unsupported();
  }
  const after = marks[0].to;
  if (after < source.length && source[after] !== ' ') {
    unsupported();
  }
  const contentFrom = Math.min(after + 1, source.length);
  let contentTo = marks.length === 2 ? marks[1].from : source.length;
  while (contentTo > contentFrom && /[ \t]/.test(source[contentTo - 1])) {
    contentTo -= 1;
  }
  const isEmpty = contentTo <= contentFrom;
  const inline: InlineContent = isEmpty
    ? { content: [], markOrder: null }
    : inlineContent(source, node, contentFrom, contentTo);
  return {
    type: BLOCK_NODES.heading,
    attrs: {
      level: Number(level[1]),
      markOrder: inline.markOrder,
      indent,
      closing: source.slice(isEmpty ? after : contentTo)
    },
    content: inline.content
  };
}

/** `Title` over a `===` (h1) or `---` (h2) line, kept as written (`setext`). */
function parseSetextHeading(source: string): JSONContent {
  const node = onlyNode(source);
  const level = SETEXT_HEADING.exec(node.name);
  const mark = node.getChild('HeaderMark');
  if (!level || !mark) {
    unsupported();
  }
  const underlineStart = lineStartOf(source, mark.from);
  if (underlineStart === 0) {
    unsupported();
  }
  const inline = inlineContent(source, node, 0, underlineStart - 1);
  if (inline.content.length === 0) {
    unsupported();
  }
  return {
    type: BLOCK_NODES.heading,
    attrs: {
      level: Number(level[1]),
      markOrder: inline.markOrder,
      setext: source.slice(underlineStart)
    },
    content: inline.content
  };
}

function parseRule(source: string): JSONContent {
  if (onlyNode(source).name !== 'HorizontalRule') {
    unsupported();
  }
  return { type: BLOCK_NODES.horizontalRule, attrs: { marker: source } };
}

const FENCE_LINE = /^(`{3,}|~{3,})(.*)$/;

function parseFence(source: string): JSONContent {
  if (onlyNode(source).name !== 'FencedCode') {
    unsupported();
  }
  const lines = source.split('\n');
  const opening = FENCE_LINE.exec(lines[0]);
  // Closed by the same fence (an unclosed fence would gain one).
  if (!opening || lines.length < 2 || lines[lines.length - 1] !== opening[1]) {
    unsupported();
  }
  const [, fence, info] = opening;
  const text = lines.slice(1, -1).join('\n');
  return {
    type: BLOCK_NODES.codeBlock,
    attrs: {
      language: info.trim().split(/\s+/)[0] || null,
      fence,
      info
    },
    content: text === '' ? [] : [{ type: BLOCK_NODES.text, text }]
  };
}

const INDENTED_CODE_PREFIX = '    ';

/** Code indented by exactly 4 spaces on every non-blank line. */
function parseIndentedCode(source: string): JSONContent {
  if (onlyNode(source).name !== 'CodeBlock') {
    unsupported();
  }
  const lines = source.split('\n').map(line => {
    if (line === '') {
      return '';
    }
    if (!line.startsWith(INDENTED_CODE_PREFIX)) {
      unsupported();
    }
    return line.slice(INDENTED_CODE_PREFIX.length);
  });
  const text = lines.join('\n');
  return {
    type: BLOCK_NODES.codeBlock,
    attrs: { language: null, fence: '', info: '', indented: true },
    content: [{ type: BLOCK_NODES.text, text }]
  };
}

/** Inline nodes a table cell can hold (one line: no breaks, no images). */
const TABLE_CELL_INLINE: ReadonlySet<string> = new Set([
  BLOCK_NODES.text,
  BLOCK_NODES.wikilink,
  BLOCK_NODES.linkChip
]);

/**
 * The inline content of a table cell whose text (its `\|` escapes already
 * removed, as GFM does before reading the cell) is `text`: read like a
 * paragraph, so marks, links and wiki-links are structure. Text that a
 * cell cannot hold that way (block syntax such as `# x` or `- x`, images,
 * HTML...) stays literal.
 */
function tableCellInline(text: string): InlineContent {
  if (text === '') {
    return { content: [], markOrder: null };
  }
  try {
    const node = onlyNode(text);
    if (node.name !== 'Paragraph') {
      unsupported();
    }
    const inline = inlineContent(text, node, 0);
    if (
      inline.content.some(child => !TABLE_CELL_INLINE.has(child.type ?? ''))
    ) {
      unsupported();
    }
    return inline;
  } catch {
    return { content: [textNode(text, [])], markOrder: null };
  }
}

/** Inline nodes (ProseMirror JSON) for one line of text put into a table cell. */
export function parseTableCellContent(text: string): JSONContent[] {
  return tableCellInline(text).content;
}

function tableCellNode(
  type: string,
  text: string,
  alignment: TableAlignment
): JSONContent {
  const { content, markOrder } = tableCellInline(text);
  return { type, attrs: { align: alignment, markOrder }, content };
}

/**
 * A GFM table: a header row and body rows of cells, every row as wide as
 * the header (GFM pads short rows and drops extra cells), each cell's
 * alignment from the delimiter row, and the table as written (`markdown`,
 * written back while no cell changes). Its metadata comments on its first
 * lines (`model/table-metadata.ts`) give the column widths (`columnWidths`,
 * one per column) and the style (`headerRow`, `headerColumn`,
 * `columnTints`, each row's `tint`), and are kept as written
 * (`widthsComment`, `styleComment`, `isStyleFirst`).
 */
function parseTable(block: string): JSONContent {
  const metadata = splitTableMetadata(block);
  const source = metadata.table;
  if (onlyNode(source).name !== 'Table') {
    unsupported();
  }
  const table = parseMarkdownTable(source);
  if (!table) {
    return unsupported();
  }
  const columns = table.header.length;
  const rows = table.rows.length + 1;
  const style = fitTableStyle(
    metadata.style ?? DEFAULT_TABLE_STYLE,
    rows,
    columns
  );
  const rowTints = tintsByIndex(style.rowTints, rows);
  const row = (
    cells: ReadonlyArray<string>,
    type: string,
    index: number
  ): JSONContent => ({
    type: BLOCK_NODES.tableRow,
    attrs: { tint: rowTints[index] ?? null },
    content: Array.from({ length: columns }, (_, column) =>
      tableCellNode(type, cells[column] ?? '', table.alignments[column] ?? null)
    )
  });
  return {
    type: BLOCK_NODES.table,
    attrs: {
      markdown: source,
      columnWidths: metadata.widths
        ? fitTableWidths(metadata.widths, columns)
        : null,
      widthsComment: metadata.widthsComment,
      headerRow: style.headerRow,
      headerColumn: style.headerColumn,
      columnTints:
        style.columnTints.length > 0
          ? tintsByIndex(style.columnTints, columns)
          : null,
      styleComment: metadata.styleComment,
      isStyleFirst: metadata.isStyleFirst
    },
    content: [
      row(table.header, BLOCK_NODES.tableHeader, 0),
      ...table.rows.map((cells, index) =>
        row(cells, BLOCK_NODES.tableCell, index + 1)
      )
    ]
  };
}

/** A `[TOC]` line alone, kept as written. */
function parseTableOfContents(source: string): JSONContent {
  if (source.includes('\n')) {
    unsupported();
  }
  return { type: BLOCK_NODES.tableOfContents, attrs: { marker: source } };
}

/** A `autumn-database` fence (the segmenter checked it), kept as written. */
function parseDatabase(source: string): JSONContent {
  if (onlyNode(source).name !== 'FencedCode') {
    unsupported();
  }
  return { type: BLOCK_NODES.databaseEmbed, attrs: { markdown: source } };
}

/** A page marker line (the segmenter checked it), kept as written. */
function parsePage(source: string): JSONContent {
  if (source.includes('\n')) {
    unsupported();
  }
  return { type: BLOCK_NODES.pageLink, attrs: { markdown: source } };
}

/** A meeting marker line (the segmenter checked it), kept as written. */
function parseMeeting(source: string): JSONContent {
  if (source.includes('\n')) {
    unsupported();
  }
  return { type: BLOCK_NODES.meetingEmbed, attrs: { markdown: source } };
}

interface NestedBlocks {
  content: JSONContent[];
  /** Some blocks are separated by a blank line. */
  isLoose: boolean;
}

/** The blocks inside a list item or quote (its prefixes already removed). */
function parseNestedBlocks(text: string): NestedBlocks {
  if (text.trim() === '') {
    return { content: [], isLoose: false };
  }
  // Layouts and meeting markers are top-level only: inside a quote or an
  // item they are text.
  const segmented = segmentMarkdown(text, {
    allowColumns: false,
    allowMeetings: false
  });
  if (segmented.leading !== '' || segmented.trailing !== '') {
    unsupported();
  }
  const gaps = segmented.blocks.map((_, index) =>
    index === 0 ? 0 : countLineBreaks(segmented.separators[index - 1]) - 1
  );
  const isLoose = gaps.slice(1).some(gap => gap > 0);
  const defaultGap = isLoose ? 1 : 0;
  const content = segmented.blocks.map((block, index) => {
    const node = parseBlockOrThrow(block);
    if (index > 0 && gaps[index] !== defaultGap) {
      return {
        ...node,
        attrs: { ...node.attrs, blankLinesBefore: gaps[index] }
      };
    }
    return node;
  });
  return { content, isLoose };
}

function parseQuote(source: string): JSONContent {
  if (onlyNode(source).name !== 'Blockquote') {
    unsupported();
  }
  const inner = source
    .split('\n')
    .map(line => {
      if (line === '>') {
        return '';
      }
      if (!line.startsWith('> ')) {
        unsupported();
      }
      return line.slice(2);
    })
    .join('\n');
  const { content, isLoose } = parseNestedBlocks(inner);
  return {
    type: BLOCK_NODES.blockquote,
    // One block: loose, so a new paragraph gets its own `>` line.
    attrs: { tight: content.length > 1 && !isLoose },
    content: content.length > 0 ? content : [{ type: BLOCK_NODES.paragraph }]
  };
}

/**
 * `> [!callout …]` and its body lines (all `> ` or all `>`), optionally a
 * blank `>` line first. The marker line is kept as written.
 */
function parseCallout(source: string): JSONContent {
  if (onlyNode(source).name !== 'Blockquote') {
    unsupported();
  }
  const [marker, ...body] = source.split('\n');
  if (!parseCalloutMarker(marker)) {
    unsupported();
  }
  const written = body.filter(line => line !== '>');
  const bodyPrefix =
    written.length > 0 &&
    written.every(line => line.startsWith('>') && !line.startsWith('> '))
      ? '>'
      : '> ';
  const inner = body
    .map(line => {
      if (line === '>') {
        return '';
      }
      if (!line.startsWith(bodyPrefix)) {
        unsupported();
      }
      return line.slice(bodyPrefix.length);
    })
    .join('\n');
  const isSpaced = body.length > 1 && body[0] === '>';
  const { content, isLoose } = parseNestedBlocks(
    isSpaced ? inner.slice(1) : inner
  );
  return {
    type: BLOCK_NODES.callout,
    attrs: {
      marker,
      bodyPrefix,
      isSpaced,
      tight: content.length > 1 && !isLoose
    },
    content: content.length > 0 ? content : [{ type: BLOCK_NODES.paragraph }]
  };
}

interface ParsedListItem {
  marker: string;
  /** Spaces before the marker. */
  indent: number;
  /** `null` for a plain item. */
  checked: boolean | null;
  /** How a checked box is written: `x` or `X`. */
  checkMark: string;
  content: JSONContent[];
  isLoose: boolean;
  /** The item's paragraph continues on unindented (lazy) lines. */
  isLazy: boolean;
}

/** Up to 3 spaces may precede a list marker. */
const MAX_MARKER_INDENT = 3;

/** Text after `- ` / `- [ ] ` on the item's first line, or `null` if none. */
function itemContentStart(
  source: string,
  after: number,
  lineEnd: number
): number {
  if (after === lineEnd) {
    return lineEnd;
  }
  if (source[after] !== ' ' || after + 1 === lineEnd) {
    unsupported();
  }
  return after + 1;
}

function parseListItem(source: string, item: SyntaxNode): ParsedListItem {
  const mark = item.getChild('ListMark');
  const lineStart = mark ? lineStartOf(source, mark.from) : 0;
  if (
    !mark ||
    mark.from - lineStart > MAX_MARKER_INDENT ||
    source.slice(lineStart, mark.from).trim() !== ''
  ) {
    unsupported();
  }
  const indent = mark.from - lineStart;
  const marker = source.slice(mark.from, mark.to);
  const lineEnd = lineEndOf(source, mark.to);
  let contentStart = itemContentStart(source, mark.to, lineEnd);
  let checked: boolean | null = null;
  let checkMark = 'x';
  const task = item.getChild('Task');
  if (task) {
    const box = task.getChild('TaskMarker');
    if (!box || box.from !== contentStart) {
      unsupported();
    }
    const boxText = source.slice(box.from, box.to);
    if (boxText !== '[ ]' && boxText !== '[x]' && boxText !== '[X]') {
      unsupported();
    }
    checked = boxText !== '[ ]';
    if (boxText === '[X]') {
      checkMark = 'X';
    }
    contentStart = itemContentStart(source, box.to, lineEnd);
  }
  const itemEnd = lineEndOf(
    source,
    item.to > mark.to && source[item.to - 1] === '\n' ? item.to - 1 : item.to
  );
  const contentIndent = ' '.repeat(indent + marker.length + 1);
  const [first, ...rest] = source.slice(contentStart, itemEnd).split('\n');
  // Lazy: a one-paragraph item whose continuation lines are not indented.
  const isLazy =
    rest.length > 0 &&
    rest.every(line => line.trim() !== '' && !line.startsWith(contentIndent));
  const text = isLazy
    ? [first, ...rest].join('\n')
    : [
        first,
        ...rest.map(line => {
          if (line.trim() === '') {
            return '';
          }
          if (!line.startsWith(contentIndent)) {
            unsupported();
          }
          return line.slice(contentIndent.length);
        })
      ].join('\n');
  const { content, isLoose } = parseNestedBlocks(text);
  if (content.length === 0) {
    content.push({ type: BLOCK_NODES.paragraph });
  } else if (content[0].type !== BLOCK_NODES.paragraph) {
    unsupported();
  }
  if (isLazy && content.length !== 1) {
    unsupported();
  }
  return { marker, indent, checked, checkMark, content, isLoose, isLazy };
}

function orderedNumbering(numbers: ReadonlyArray<number>): ListNumbering {
  if (numbers.length > 1 && numbers.every(value => value === numbers[0])) {
    return LIST_NUMBERING.repeat;
  }
  return LIST_NUMBERING.increment;
}

function parseList(source: string): JSONContent {
  const list = onlyNode(source);
  const isOrdered = list.name === 'OrderedList';
  if (!isOrdered && list.name !== 'BulletList') {
    unsupported();
  }
  const nodes = childrenNamed(list, 'ListItem');
  const items = nodes.map(item => parseListItem(source, item));
  // Blank lines before each item (blank lines inside an item are kept by
  // the item itself). The list is loose when most gaps have one.
  const gaps = nodes.map((item, index) =>
    index === 0
      ? 0
      : countLineBreaks(source.slice(nodes[index - 1].to, item.from)) - 1
  );
  const looseGaps = gaps.slice(1).filter(gap => gap > 0).length;
  const isLoose = looseGaps > 0 && looseGaps * 2 >= gaps.length - 1;
  const listGap = isLoose ? 1 : 0;
  const tasks = items.filter(item => item.checked !== null).length;
  if (
    items.length === 0 ||
    items.some(item => item.indent !== items[0].indent) ||
    (tasks > 0 && (isOrdered || tasks < items.length))
  ) {
    unsupported();
  }
  const indent = items[0].indent;
  const itemAttrs = (item: ParsedListItem, index: number) => ({
    tight: !item.isLoose,
    lazy: item.isLazy,
    blankLinesBefore: index > 0 && gaps[index] !== listGap ? gaps[index] : null
  });
  if (isOrdered) {
    const rawDigits = items.map(item => item.marker.slice(0, -1));
    const numbers = rawDigits.map(Number);
    // Keep leading-zero markers (e.g. `01.`) lossless by leaving them raw.
    if (numbers.some((value, index) => String(value) !== rawDigits[index])) {
      unsupported();
    }
    const start = numbers[0];
    const numbering = orderedNumbering(numbers);
    const isRepeat = numbering === LIST_NUMBERING.repeat;
    return {
      type: BLOCK_NODES.orderedList,
      attrs: {
        start,
        delimiter: items[0].marker.slice(-1),
        numbering,
        indent,
        tight: !isLoose
      },
      content: items.map((item, index) => {
        const expected = isRepeat ? start : start + index;
        return {
          type: BLOCK_NODES.listItem,
          attrs: {
            ...itemAttrs(item, index),
            orderNumber: numbers[index] !== expected ? numbers[index] : null
          },
          content: item.content
        };
      })
    };
  }
  const isTaskList = tasks > 0;
  return {
    type: isTaskList ? BLOCK_NODES.taskList : BLOCK_NODES.bulletList,
    attrs: { marker: items[0].marker, indent, tight: !isLoose },
    content: items.map((item, index) =>
      isTaskList
        ? {
            type: BLOCK_NODES.taskItem,
            attrs: {
              checked: item.checked,
              checkMark: item.checkMark,
              ...itemAttrs(item, index)
            },
            content: item.content
          }
        : {
            type: BLOCK_NODES.listItem,
            attrs: itemAttrs(item, index),
            content: item.content
          }
    )
  };
}

function parseBlockOrThrow(block: MarkdownBlock): JSONContent {
  if (!isNativeCandidate(block)) {
    unsupported();
  }
  switch (block.kind) {
    case BLOCK_KINDS.paragraph:
      return parseParagraph(block.source);
    case BLOCK_KINDS.image:
    case BLOCK_KINDS.imageRow:
      return parseParagraph(block.source);
    case BLOCK_KINDS.heading:
      return parseHeading(block.source);
    case BLOCK_KINDS.setextHeading:
      return parseSetextHeading(block.source);
    case BLOCK_KINDS.horizontalRule:
      return parseRule(block.source);
    case BLOCK_KINDS.fencedCode:
      return parseFence(block.source);
    case BLOCK_KINDS.indentedCode:
      return parseIndentedCode(block.source);
    case BLOCK_KINDS.database:
      return parseDatabase(block.source);
    case BLOCK_KINDS.page:
      return parsePage(block.source);
    case BLOCK_KINDS.meeting:
      return parseMeeting(block.source);
    case BLOCK_KINDS.table:
      return parseTable(block.source);
    case BLOCK_KINDS.tableOfContents:
      return parseTableOfContents(block.source);
    case BLOCK_KINDS.blockquote:
      return parseQuote(block.source);
    case BLOCK_KINDS.callout:
      return parseCallout(block.source);
    case BLOCK_KINDS.bulletList:
    case BLOCK_KINDS.orderedList:
      return parseList(block.source);
    default:
      return unsupported();
  }
}

/**
 * The native node for a block whose `source` uses LF line breaks, or `null`
 * when the block must stay Markdown source. The caller still checks that
 * the node renders back to exactly `source` (`block-document.ts`).
 */
export function parseNativeBlock(block: MarkdownBlock): JSONContent | null {
  try {
    return parseBlockOrThrow(block);
  } catch {
    // Unsupported Markdown, or a parser bug: either way the block is safe
    // as source.
    return null;
  }
}
