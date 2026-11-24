import type { JSONContent } from '@tiptap/core';
import type { SyntaxNode } from '@lezer/common';
import { isHighlightColor } from '../../editor/highlight-syntax';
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
  BLOCK_KINDS.bulletList,
  BLOCK_KINDS.orderedList,
  BLOCK_KINDS.blockquote,
  BLOCK_KINDS.fencedCode,
  BLOCK_KINDS.horizontalRule
]);

/** Constructs that keep their whole block as Markdown source (for now). */
const FALLBACK_FEATURES: ReadonlySet<BlockFeature> = new Set([
  BLOCK_FEATURES.referenceLink,
  BLOCK_FEATURES.image,
  BLOCK_FEATURES.wikilink,
  BLOCK_FEATURES.inlineHtml,
  BLOCK_FEATURES.mixedTaskList,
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
  'Image',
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
}

/** Inline content of `parent` between `from` and `to`. */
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
  let cursor = from;
  for (let child = parent.firstChild; child; child = child.nextSibling) {
    if (child.to <= from || child.from >= to) {
      continue;
    }
    if (child.from < cursor || child.to > to) {
      unsupported();
    }
    pushText(out, source.slice(cursor, child.from), marks);
    parseInlineNode(context, child, marks);
    cursor = child.to;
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
    pushText(context.out, source.slice(node.from, node.to), marks);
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
      const tag =
        open.nextSibling?.name === 'HighlightColor' ? open.nextSibling : null;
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
    case 'Autolink': {
      const url = node.getChild('URL');
      const href = url ? source.slice(url.from, url.to) : '';
      if (!url || `<${href}>` !== source.slice(node.from, node.to)) {
        unsupported();
      }
      out.push(
        textNode(href, [...marks, linkMark(href, null, LINK_STYLES.autolink)])
      );
      return;
    }
    case 'URL': {
      const href = source.slice(node.from, node.to);
      out.push(
        textNode(href, [...marks, linkMark(href, null, LINK_STYLES.bare)])
      );
      return;
    }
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
      pushText(out, source.slice(node.from, node.to), marks);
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
  from: number
): InlineContent {
  const context: InlineContext = { source, out: [], nesting: new Set() };
  parseInlineRange(context, parent, from, source.length, []);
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

function parseHeading(source: string): JSONContent {
  const node = onlyNode(source);
  const level = ATX_HEADING.exec(node.name);
  const marks = childrenNamed(node, 'HeaderMark');
  if (!level || marks.length !== 1 || marks[0].from !== 0) {
    unsupported();
  }
  const after = marks[0].to;
  let inline: InlineContent = { content: [], markOrder: null };
  if (after < source.length) {
    if (source[after] !== ' ') {
      unsupported();
    }
    inline = inlineContent(source, node, after + 1);
  }
  return {
    type: BLOCK_NODES.heading,
    attrs: { level: Number(level[1]), markOrder: inline.markOrder },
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
  const segmented = segmentMarkdown(text);
  if (segmented.leading !== '' || segmented.trailing !== '') {
    unsupported();
  }
  return {
    content: segmented.blocks.map(parseBlockOrThrow),
    isLoose: segmented.separators.some(
      separator => countLineBreaks(separator) > 1
    )
  };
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

interface ParsedListItem {
  marker: string;
  /** Spaces before the marker. */
  indent: number;
  /** `null` for a plain item. */
  checked: boolean | null;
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
  const task = item.getChild('Task');
  if (task) {
    const box = task.getChild('TaskMarker');
    if (!box || box.from !== contentStart) {
      unsupported();
    }
    const boxText = source.slice(box.from, box.to);
    if (boxText !== '[ ]' && boxText !== '[x]') {
      unsupported();
    }
    checked = boxText === '[x]';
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
  return { marker, indent, checked, content, isLoose, isLazy };
}

function orderedNumbering(numbers: ReadonlyArray<number>): ListNumbering {
  if (numbers.every((value, index) => value === numbers[0] + index)) {
    return LIST_NUMBERING.increment;
  }
  if (numbers.every(value => value === numbers[0])) {
    return LIST_NUMBERING.repeat;
  }
  return unsupported();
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
    const numbers = items.map(item => Number(item.marker.slice(0, -1)));
    return {
      type: BLOCK_NODES.orderedList,
      attrs: {
        start: numbers[0],
        delimiter: items[0].marker.slice(-1),
        numbering: orderedNumbering(numbers),
        indent,
        tight: !isLoose
      },
      content: items.map((item, index) => ({
        type: BLOCK_NODES.listItem,
        attrs: itemAttrs(item, index),
        content: item.content
      }))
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
            attrs: { checked: item.checked, ...itemAttrs(item, index) },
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
    case BLOCK_KINDS.heading:
      return parseHeading(block.source);
    case BLOCK_KINDS.horizontalRule:
      return parseRule(block.source);
    case BLOCK_KINDS.fencedCode:
      return parseFence(block.source);
    case BLOCK_KINDS.blockquote:
      return parseQuote(block.source);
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
